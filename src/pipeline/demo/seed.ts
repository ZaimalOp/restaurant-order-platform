import 'server-only';
import { createHash } from 'node:crypto';
import QRCode from 'qrcode';

import { authProvider } from '@/core/auth/provider';
import type { RoleKey } from '@/core/auth/permissions';
import { rawSql, withTx } from '@/core/db';
import { env } from '@/core/env';
import { hmac } from '@/core/ids';
import { requireBranch, type BranchContext, type TenantContext } from '@/core/tenant';
import { saveFaqTx } from '@/modules/ai';
import { createTableTx, ensureTakeawayPoint, saveAreaTx } from '@/modules/floor';
import { memberWithRole, provisionStaff, seedRoles } from '@/modules/identity';
import {
  saveCategoryTx,
  saveDealTx,
  saveGroupTx,
  saveItemTx,
  saveOverrideTx,
  saveStationTx,
  setPairingsTx,
  setRouteTx,
} from '@/modules/menu';
import { savePaymentMethod, saveTaxProfile } from '@/modules/config';
import { setPresence } from '@/modules/service';
import { findOrg, findOrgBySlug, insertBranch, insertOrg, toBranchRef, toOrgRef, updateBranding } from '@/modules/platform';
import { createDefaultConfig, DEFAULT_BRANCH_CONFIG, applyPatch } from '@/modules/config';
import { platformContext } from '../context';
import { patchBranchConfig, publishMenu } from '../setup';
import { writeArt, writeDemoPaymentQr, writeLogo } from './art';
import { DEALS, FAQ, GROUPS, MENU, PAIRS, RECIPES, STOCK } from './data';
import { seedHistory } from './history';
import { seedBackOffice, seedSafety, seedTeam } from './office';

export const DEMO_SLUG = 'demo-cafe';
export const DEMO_BRANCHES = ['gulberg', 'dha'] as const;
const FOUNDER = { userId: '00000000-0000-4000-8000-00000000d300', name: 'Demo' };

/** Same ids and QR codes after every reset, so a printed demo QR keeps working. */
export function demoId(key: string): string {
  const h = createHash('sha256').update(`demo:${key}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
export const demoQrToken = (branch: string, table: string): string =>
  `demo${hmac(env().GUEST_COOKIE_SECRET, `demo-qr:${branch}:${table}`).slice(0, 24)}`;
export const demoPassword = (): string =>
  `demo-${hmac(env().GUEST_COOKIE_SECRET, 'demo-password')
    .replace(/[^a-z0-9]/gi, '')
    .slice(0, 8)
    .toLowerCase()}`;

const ORG_ID = demoId('org');

export interface DemoPerson {
  key: string;
  name: string;
  role: RoleKey;
  branch: string | null;
  username: string;
}
export const DEMO_STAFF: DemoPerson[] = [
  { key: 'owner', name: 'Ayesha (Owner)', role: 'org_owner', branch: null, username: 'owner' },
  ...DEMO_BRANCHES.flatMap((b): DemoPerson[] => {
    const n = b === 'gulberg' ? ['Bilal', 'Hina', 'Usman', 'Sana'] : ['Farhan', 'Maryam', 'Ali', 'Zara'];
    return [
      { key: `${b}-manager`, name: `${n[0]} (Manager)`, role: 'branch_manager', branch: b, username: `${b}.manager` },
      { key: `${b}-cashier`, name: `${n[1]} (Cashier)`, role: 'cashier', branch: b, username: `${b}.cashier` },
      { key: `${b}-waiter1`, name: `${n[2]} (Waiter)`, role: 'waiter', branch: b, username: `${b}.waiter1` },
      { key: `${b}-waiter2`, name: `${n[3]} (Waiter)`, role: 'waiter', branch: b, username: `${b}.waiter2` },
      { key: `${b}-kitchen`, name: 'Kitchen screen', role: 'kitchen_device', branch: b, username: `${b}.kitchen` },
    ];
  }),
];
const emailOf = (p: DemoPerson) => `demo-${p.key}@${env().STAFF_EMAIL_DOMAIN}`;

async function ensureLogins(): Promise<void> {
  const auth = authProvider();
  for (const p of DEMO_STAFF) {
    const id = await auth.findUserByEmail(emailOf(p));
    if (id) {
      await auth.setPassword(id, demoPassword());
      await auth.enable(id);
    } else await auth.createUser({ email: emailOf(p), password: demoPassword() });
  }
}

/** Refuses anything that is not the demo restaurant: here, in SQL (`app.wipe_demo_org`) and in the caller. */
export async function wipeDemo(): Promise<boolean> {
  const org = await findOrgBySlug(DEMO_SLUG);
  if (!org) return false;
  if (!org.isDemo || org.id !== ORG_ID) throw new Error('REFUSED: the demo slug does not belong to a demo restaurant');
  await rawSql()`select app.wipe_demo_org(${org.id})`;
  return true;
}

export async function seedDemo(opts: { history?: boolean; historyDays?: number } = {}): Promise<{ orgId: string }> {
  await wipeDemo();
  await ensureLogins();
  const art = new Map<string, string>();
  const dishes = MENU.flatMap((c) => c.items);
  const own = dishes.filter((it) => !it.photo);
  // A few pictures at a time: one by one they took a quarter of the reset, all at once is heavy on a small server.
  for (let n = 0; n < own.length; n += 4)
    await Promise.all(own.slice(n, n + 4).map(async (it) => art.set(it.key, await writeArt(ORG_ID, it.key, ...it.art))));
  for (const it of dishes) if (it.photo) art.set(it.key, art.get(it.photo) ?? (await writeArt(ORG_ID, it.key, ...it.art)));
  const logo = await writeLogo(ORG_ID);
  const payQr = await writeDemoPaymentQr(
    ORG_ID,
    await QRCode.toDataURL('DEMO - DO NOT PAY', { width: 640, margin: 1 }),
  );

  const items = new Map<string, string>();
  await withTx(async (tx) => {
    const org = await insertOrg(tx, {
      id: ORG_ID,
      slug: DEMO_SLUG,
      name: 'Demo Café',
      planCode: 'demo',
      isDemo: true,
      status: 'active',
      // Royal blue, matching the product's own colours on the website (D-86).
      brandColor: '#1766d6',
    });
    await seedRoles(tx, org.id);
    const ctx: TenantContext = {
      orgId: org.id,
      org: toOrgRef(org),
      branchId: null,
      branch: null,
      actor: { type: 'platform', ...FOUNDER },
      permissions: new Set(),
      requestId: 'seed',
      cache: new Map(),
    };
    await updateBranding(tx, ctx, { logoPath: logo });

    const categories = new Map<string, string>();
    for (const [n, c] of MENU.entries())
      categories.set(
        c.key,
        (await saveCategoryTx(tx, ctx, { nameEn: c.en, nameUr: c.ur, sortOrder: n, schedule: c.schedule ?? null })).id,
      );
    const groups = new Map<string, string>();
    for (const g of GROUPS) {
      const row = await saveGroupTx(
        tx,
        ctx,
        {
          nameEn: g.en,
          nameUr: g.ur,
          minSelect: g.min,
          maxSelect: g.max,
          required: g.required,
          options: g.options.map(([en, ur, price, isDefault]) => ({
            nameEn: en,
            nameUr: ur,
            priceDeltaPaisa: price * 100,
            isDefault,
          })),
        },
        new Date(),
      );
      groups.set(g.key, row.id);
    }
    let sort = 0;
    for (const c of MENU) {
      for (const it of c.items) {
        const row = await saveItemTx(
          tx,
          ctx,
          {
            categoryId: categories.get(c.key)!,
            nameEn: it.en,
            nameUr: it.ur,
            descriptionEn: it.desc,
            descriptionUr: it.descUr,
            basePricePaisa: it.price * 100,
            compareAtPaisa: it.compareAt ? it.compareAt * 100 : null,
            imagePath: art.get(it.key),
            spiceLevel: it.spice ?? null,
            isVegetarian: it.veg ?? null,
            containsEn: it.contains ?? null,
            containsUr: it.containsUr ?? null,
            tags: it.tags ?? [],
            aliases: it.aliases ?? [],
            prepMinutesEstimate: it.prep ?? null,
            sortOrder: sort++,
            variants: (it.sizes ?? []).map(([en, ur, price], n) => ({
              nameEn: en,
              nameUr: ur,
              pricePaisa: price * 100,
              isDefault: n === 0,
            })),
            modifierGroupIds: (it.groups ?? []).map((g) => groups.get(g)!),
          },
          new Date(),
        );
        items.set(it.key, row.id);
      }
    }
    for (const [key, pairs] of Object.entries(PAIRS))
      await setPairingsTx(
        tx,
        ctx,
        items.get(key)!,
        pairs.map((p) => items.get(p)!),
      );
    for (const x of DEALS) {
      await saveDealTx(tx, ctx, {
        nameEn: x.en,
        nameUr: x.ur,
        rateBps: x.rateBps,
        days: x.days,
        fromTime: x.from,
        toTime: x.to,
        active: true,
        itemIds: x.items.map((k) => items.get(k)!),
        categoryIds: x.categories.map((k) => categories.get(k)!),
      });
    }

    for (const b of DEMO_BRANCHES) {
      const config = applyPatch(DEFAULT_BRANCH_CONFIG, {
        hours: Object.fromEntries(
          ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'].map((d) => [d, [{ open: '08:00', close: '01:00' }]]),
        ) as never,
        billing: { serviceCharge: { enabled: true, rateBps: 500, labelEn: 'Service charge', labelUr: 'سروس چارج' } },
        service: { assignmentMode: 'broadcast' },
        // A real restaurant pastes its own Google review link; the demo points at Google's help pages instead (D-57).
        feedback: { reviewUrl: 'https://support.google.com/business/', alertAtOrBelow: 2 },
        // Gulberg keeps a stamp card and DHA gives points, to show both (D-79).
        loyalty:
          b === 'gulberg'
            ? { enabled: true, mode: 'stamps', stampsForReward: 8, minBillPaisa: 50_000, rewardPaisa: 30_000 }
            : { enabled: true, mode: 'points', rupeesPerPoint: 100, pointsForReward: 300, minBillPaisa: 0, rewardPaisa: 30_000 },
        wifi: { enabled: true, network: b === 'gulberg' ? 'Demo-Gulberg-Guest' : 'Demo-DHA-Guest', password: 'chai2026' },
        welcomeOffer: { enabled: true, rewardPaisa: 60_000, minBillPaisa: 0, validDays: 30 },
        foodSafety: { enabled: true },
        takeaway: { enabled: true, orderAhead: true, leadMinutes: 20, aheadHours: 8 },
        inventory: { enabled: true, autoSoldOut: true },
      });
      const branch = await insertBranch(tx, {
        id: demoId(`branch:${b}`),
        orgId: org.id,
        slug: b,
        name: b === 'gulberg' ? 'Gulberg' : 'DHA',
        address: b === 'gulberg' ? 'Main Boulevard, Gulberg III, Lahore' : 'Phase 6, DHA, Lahore',
      });
      const bctx: BranchContext = requireBranch({
        ...ctx,
        branchId: branch.id,
        branch: toBranchRef(branch),
        cache: new Map(),
      });
      await createDefaultConfig(tx, bctx, config);
      const kitchen = await saveStationTx(tx, bctx, { name: 'Kitchen', isDefault: true, sortOrder: 0 });
      const bar = await saveStationTx(tx, bctx, { name: 'Beverages', sortOrder: 1 });
      for (const c of MENU)
        await setRouteTx(tx, bctx, {
          categoryId: categories.get(c.key)!,
          stationId: c.station === 'Kitchen' ? kitchen.id : bar.id,
        });
      const areas =
        b === 'gulberg'
          ? [
              { en: 'Ground floor', ur: 'گراؤنڈ فلور', prefix: '', count: 8 },
              { en: 'Rooftop', ur: 'چھت', prefix: 'R', count: 6 },
            ]
          : [{ en: 'Main hall', ur: 'مین ہال', prefix: '', count: 10 }];
      let k = 0;
      for (const [n, a] of areas.entries()) {
        const area = await saveAreaTx(tx, bctx, { nameEn: a.en, nameUr: a.ur, sortOrder: n });
        for (let x = 1; x <= a.count; x++) {
          const label = `${a.prefix}${x}`;
          await createTableTx(tx, bctx, {
            id: demoId(`table:${b}:${label}`),
            areaId: area.id,
            label,
            seats: a.prefix ? 4 : x % 3 === 0 ? 6 : 4,
            sortOrder: k++,
            token: demoQrToken(b, label),
          });
        }
      }
    }
    for (const p of DEMO_STAFF)
      await provisionStaff(
        tx,
        org.id,
        {
          displayName: p.name,
          roleKey: p.role,
          branchId: p.branch ? demoId(`branch:${p.branch}`) : null,
          email: emailOf(p),
          username: p.username,
          password: demoPassword(),
          pin: p.role === 'cashier' || p.role === 'branch_manager' ? '1234' : null,
        },
        null,
      );
    for (const f of FAQ)
      await saveFaqTx(tx, ctx, { questionEn: f.q, answerEn: f.a, questionUr: f.qUr, answerUr: f.aUr, tags: f.tags });
  });

  const stockIds = new Map<string, string>();
  for (const b of DEMO_BRANCHES) {
    const ctx = requireBranch(await platformContext(FOUNDER, ORG_ID, demoId(`branch:${b}`), { requestId: 'seed' }));
    const { qr, provider, tax } = await withTx(async (tx) => ({
      qr: await savePaymentMethod(tx, ctx, {
        methodType: 'static_qr',
        labelEn: 'Our payment QR',
        labelUr: 'ہمارا ادائیگی QR',
        enabled: true,
        details: { accountTitle: 'DEMO CAFÉ — DO NOT PAY', displayId: 'DEMO', qrImagePath: payQr },
        sortOrder: 2,
      }),
      provider: await savePaymentMethod(tx, ctx, {
        methodType: 'provider',
        labelEn: 'Pay online (demo)',
        labelUr: 'آن لائن ادائیگی (ڈیمو)',
        providerKey: 'mock',
        enabled: true,
        sortOrder: 3,
      }),
      tax: await saveTaxProfile(tx, ctx, {
        name: 'Sales tax (demo rates)',
        rules: {
          ratesBps: { default: 1600, card_counter: 800, static_qr: 800, provider: 800 },
          inclusive: false,
          baseIncludesServiceCharge: false,
        },
      }),
    }));
    // Stock (D-62): ingredients and recipes once for the restaurant, a count in every branch.
    const inv = await import('@/modules/inventory');
    if (!stockIds.size) {
      for (const x of STOCK)
        stockIds.set(
          x.key,
          (
            await inv.saveStockItem(ctx, {
              nameEn: x.en,
              nameUr: x.ur,
              unit: x.unit,
              costPer1000Paisa: x.cost * 100,
              lowAt: x.lowAt,
            })
          ).id,
        );
      for (const [dish, lines] of Object.entries(RECIPES))
        await inv.saveRecipe(
          ctx,
          items.get(dish)!,
          lines.map(([k, q]) => ({ variantId: null, stockItemId: stockIds.get(k)!, quantity: q })),
        );
    }
    for (const x of STOCK) {
      await inv.saveStockItem(ctx, {
        id: stockIds.get(x.key)!,
        nameEn: x.en,
        nameUr: x.ur,
        unit: x.unit,
        costPer1000Paisa: x.cost * 100,
        lowAt: x.lowAt,
      });
      await inv.moveStock(ctx, {
        stockItemId: stockIds.get(x.key)!,
        kind: 'count',
        quantity: x.onHand,
        note: 'Opening count',
      });
    }
    // A takeaway counter with a fixed link, so the pitch can show it (D-60).
    await ensureTakeawayPoint(ctx, { tableId: demoId(`table:${b}:takeaway`), token: demoQrToken(b, 'takeaway') });
    await patchBranchConfig(ctx, {
      payments: {
        methods: [
          { type: 'cash' },
          { type: 'card_counter' },
          { type: 'static_qr', configId: qr.id },
          ...(b === 'gulberg' ? [{ type: 'provider' as const, configId: provider.id }] : []),
        ],
      },
      billing: { taxProfileId: tax.id },
    });
    // DHA shows that a branch can differ: one price and one hidden item.
    if (b === 'dha') {
      await withTx(async (tx) => {
        await saveOverrideTx(tx, ctx, { itemId: items.get('doodh-patti')!, pricePaisa: 32_000, hidden: false });
        await saveOverrideTx(tx, ctx, { itemId: items.get('nihari')!, pricePaisa: null, hidden: true });
      });
    }
    await publishMenu(
      requireBranch(await platformContext(FOUNDER, ORG_ID, demoId(`branch:${b}`), { requestId: 'seed' })),
    );
    if (opts.history !== false) {
      await seedHistory(ctx, opts.historyDays ?? 30);
      // The back office (D-68): suppliers, deliveries, waste, counts and expenses that match this history.
      await seedBackOffice(ctx);
      await seedTeam(ctx);
      await seedSafety(ctx);
    }
    // The demo team is at work, so tasks reach them at once.
    for (const role of ['branch_manager', 'cashier', 'waiter'] as const) {
      for (let n = 0; n < (role === 'waiter' ? 2 : 1); n++) {
        const m = await memberWithRole(ORG_ID, ctx.branchId, role, n);
        if (m)
          await setPresence(
            {
              ...ctx,
              actor: { type: 'staff', userId: m.userId, name: role, roleKey: role, membershipId: m.membershipId },
            },
            'on_shift',
          );
      }
    }
  }
  return { orgId: ORG_ID };
}

export async function demoOrg() {
  const org = await findOrg(ORG_ID);
  return org?.isDemo ? org : null;
}
