import 'server-only';
import { withTx } from '@/core/db';
import type { Surface } from '@/core/client/color';
import { sizedFor } from '@/core/money';
import { storage } from '@/core/storage';
import { publishMenuImage } from '@/core/storage/images';
import { regionOf, requireBranch, type TenantContext } from '@/core/tenant';
import { clock } from '@/core/time';
import { getConfig, getDesign, guestDesign, saveDesign, type Design } from '@/modules/config';
import { currentMenu, draftSnapshot, type MenuSnapshot } from '@/modules/menu';
import { findOrg, listBranches, toBranchRef, updateBranding } from '@/modules/platform';
import { imageUrls, type GuestMenu, type GuestState } from './guest';

/** The restaurant's look (D-92): its colours and logo live with the restaurant, the rest with its settings. */
export interface LookInput {
  name?: string;
  brandColor?: string;
  accentColor?: string;
  surface?: Surface;
  staffTheme?: boolean;
  defaultLocale?: 'en' | 'ur';
  rawLogoPath?: string | null;
  design?: Design;
  /** A cover photo that was just uploaded. */
  rawPhotoPath?: string | null;
}

/** Everything or nothing: photos are made ready first, then both parts are saved together. */
export async function saveLook(ctx: TenantContext, i: LookInput): Promise<void> {
  const { rawLogoPath, rawPhotoPath, design, ...branding } = i;
  const logoPath = rawLogoPath ? await publishMenuImage(ctx.orgId, rawLogoPath) : undefined;
  const fresh = design && rawPhotoPath ? await publishMenuImage(ctx.orgId, rawPhotoPath) : null;
  const changed = { ...branding, ...(logoPath ? { logoPath } : {}) };
  await withTx(async (tx) => {
    if (Object.values(changed).some((v) => v !== undefined)) await updateBranding(tx, ctx, changed);
    if (!design) return;
    // The browser can keep or remove the cover photo, never point at a file itself.
    const kept = design.banner.photo ? (await getDesign({ ...ctx, cache: new Map() }, tx)).banner.photo : null;
    await saveDesign(tx, ctx, { ...design, banner: { ...design.banner, photo: fresh ?? kept } });
  });
}

/** What the Design page starts from. */
export async function lookOf(ctx: TenantContext) {
  const design = await getDesign(ctx);
  const branches = (await listBranches(ctx.orgId)).map((b) => requireBranch({ ...ctx, branchId: b.id, branch: toBranchRef(b), cache: new Map() }));
  const configs = await Promise.all(branches.map((b) => getConfig(b)));
  return {
    design,
    cover: imageUrls(design.banner.photo),
    /** Urdu text is asked for only when some branch's menu offers Urdu. */
    urdu: configs.some((c) => c.config.guestApp.languages.includes('ur')),
  };
}

// ── Preview ─────────────────────────────────────────────────────────────────
type Sample = [en: string, ur: string, aboutEn: string, aboutUr: string, rupees: number, photo: string, tag?: string];
/** Example dishes, shown only in the preview of a restaurant that has no menu yet, and named as examples there. */
const SAMPLE: { en: string; ur: string; items: Sample[] }[] = [
  {
    en: 'Burgers and wraps',
    ur: 'برگر اور ریپ',
    items: [
      ['Classic beef burger', 'کلاسک بیف برگر', 'Beef patty, cheddar, tomato and house sauce', 'بیف پیٹی، چیڈر، ٹماٹر اور خاص ساس', 890, 'burger', 'signature'],
      ['Chicken wrap', 'چکن ریپ', 'Grilled chicken, lettuce and garlic mayo', 'گرلڈ چکن، سلاد اور گارلک مایو', 690, 'chicken-wrap', 'bestseller'],
      ['Golden fries', 'گولڈن فرائز', 'Crisp, with a dip of your choice', 'کرسپی، اپنی پسند کی ڈپ کے ساتھ', 350, 'fries'],
    ],
  },
  {
    en: 'Pasta',
    ur: 'پاستا',
    items: [['Penne arrabbiata', 'پینے ارابیاتا', 'Tomato, garlic and a little chilli', 'ٹماٹر، لہسن اور ہلکی مرچ', 980, 'arrabbiata', 'chef_pick']],
  },
  {
    en: 'Desserts',
    ur: 'میٹھا',
    items: [
      ['Molten lava cake', 'مولٹن لاوا کیک', 'Warm chocolate centre', 'اندر سے گرم چاکلیٹ', 620, 'molten', 'signature'],
      ['Strawberry cheesecake', 'سٹرابیری چیز کیک', 'Baked, with fresh berries', 'بیکڈ، تازہ بیریز کے ساتھ', 680, 'cheesecake'],
    ],
  },
];

function sampleMenu(ctx: TenantContext, tz: string): MenuSnapshot {
  return {
    v: 1,
    tz,
    categories: SAMPLE.map((c, n) => ({ id: `sample-${n}`, nameEn: c.en, nameUr: c.ur, schedule: null })),
    items: SAMPLE.flatMap((c, n) =>
      c.items.map(([en, ur, aboutEn, aboutUr, rupees, photo, tag]) => ({
        id: `sample-${photo}`,
        categoryId: `sample-${n}`,
        nameEn: en,
        nameUr: ur,
        descriptionEn: aboutEn,
        descriptionUr: aboutUr,
        pricePaisa: sizedFor(rupees * 100, ctx.org.currency),
        image: `/images/dishes/${photo}.webp`,
        spice: null,
        veg: null,
        containsEn: null,
        containsUr: null,
        tags: tag ? [tag] : [],
        aliases: [],
        prepMinutes: null,
        stationId: 'sample',
        variants: [],
        groups: [],
      })),
    ),
  };
}

/**
 * The guest app's own data for the preview on the Design page: this restaurant's menu (published, else its draft,
 * else the examples), at a table that does not exist. Nothing here is stored, and the preview cannot send anything.
 */
export async function lookPreview(ctx: TenantContext): Promise<{ state: GuestState; menu: GuestMenu; sample: boolean }> {
  const org = (await findOrg(ctx.orgId))!;
  const branches = await listBranches(ctx.orgId);
  const row = branches.find((b) => b.currentMenuVersionId) ?? branches[0];
  const b = requireBranch({ ...ctx, branchId: row.id, branch: toBranchRef(row), cache: new Map() });
  const [{ config }, design, published] = await Promise.all([getConfig(b), getDesign(b), currentMenu(b)]);
  const draft = published ? null : await draftSnapshot(b);
  const snapshot = published?.snapshot ?? (draft?.items.length ? draft : null);
  const sample = snapshot === null;
  const shown = snapshot ?? sampleMenu(ctx, row.timezone);
  const menu: GuestMenu = {
    versionId: 'preview',
    menu: {
      ...shown,
      items: shown.items.map((i) => ({
        ...i,
        images: sample ? { s: i.image!, m: i.image!, l: i.image! } : config.guestApp.showPhotos ? imageUrls(i.image) : null,
      })),
    },
  };
  const [one, two] = shown.items;
  const line = (i: typeof one, quantity: number) => ({ id: `line-${i.id}`, en: i.nameEn, ur: i.nameUr, variantEn: null, variantUr: null, modifiers: [], quantity, totalPaisa: i.pricePaisa * quantity, cancelled: false, menuItemId: i.id });
  const lines = one ? [line(one, 1), ...(two ? [line(two, 2)] : [])] : [];
  const state: GuestState = {
    payChoice: null,
    restaurant: {
      name: org.name,
      color: org.brandColor,
      accent: org.accentColor,
      surface: org.surface,
      logo: org.logoPath ? storage().publicUrl(`${org.logoPath}-320.webp`) : null,
      design: guestDesign(design),
      cover: imageUrls(design.banner.photo),
      branch: row.name,
      region: regionOf(b),
      timezone: row.timezone,
      poweredBy: config.guestApp.showPoweredBy,
      languages: config.guestApp.languages,
      menuVisible: true,
    },
    table: '4',
    takeaway: null,
    menuVersionId: 'preview',
    live: true,
    visit: { id: 'preview', status: 'OPEN' },
    tableCode: null,
    canJoin: false,
    ordering: { allowed: true, reason: null, notes: config.ordering.allowItemNotes ? config.ordering.noteMaxLength : 0, maxQty: config.ordering.maxQuantityPerLine, maxItems: config.ordering.maxItemsPerOrder },
    needsApproval: false,
    soldOut: [],
    orders: lines.length ? [{ id: 'preview', number: 12, status: 'PREPARING', at: clock.now(), totalPaisa: lines.reduce((s, l) => s + l.totalPaisa, 0), reason: null, canCancel: false, items: lines }] : [],
    service: { enabled: true, types: config.service.requestTypes, requests: [], billByGuest: false },
    bill: null,
    payment: null,
    ai: { enabled: config.ai.assistantEnabled, welcomeEn: config.ai.welcomeMessageEn, welcomeUr: config.ai.welcomeMessageUr, cart: false, voice: false },
    loyalty: null,
    wifi: null,
    offer: null,
    games: false,
    feedback: { ask: false, reviewUrl: null },
  };
  return { state, menu, sample };
}
