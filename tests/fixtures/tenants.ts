import { createLocalSession } from '@/core/auth/provider';
import type { RoleKey } from '@/core/auth/permissions';
import { rawSql, withTx } from '@/core/db';
import { sizedFor } from '@/core/money';
import { dispatchOutbox } from '@/core/outbox';
import type { CountryCode } from '@/core/region';
import { requireBranch, type BranchContext, type TenantContext } from '@/core/tenant';
import { listTables } from '@/modules/floor';
import { createStaff, memberWithRole, type NewStaff } from '@/modules/identity';
import { currentMenu, listStations, saveCategory, saveGroup, saveItem, saveStation, setRoute, type MenuSnapshot } from '@/modules/menu';
import type { CartLine } from '@/modules/ordering';
import { staffContext } from '@/pipeline/context';
import { createBranch, createRestaurant, patchBranchConfig, publishMenu } from '@/pipeline/setup';
import type { ConfigPatch } from '@/modules/config';
import { seedPlans } from '../../scripts/lib-plans';

export const META = { requestId: 'test', ipHash: 'ip' };
const FOUNDER = { userId: '00000000-0000-4000-8000-0000000000f0', name: 'Founder' };
let seq = 0;

export interface TestBranch {
  slug: string;
  id: string;
  tables: string[];
  tokens: string[];
  menu: MenuSnapshot;
  item: Record<'chai' | 'burger' | 'shake' | 'fries', string>;
  ctx(role?: RoleKey): Promise<BranchContext>;
  user(role: RoleKey): Promise<string>;
}
export interface TestOrg {
  slug: string;
  id: string;
  one: TestBranch;
  two: TestBranch;
  orgCtx(role?: RoleKey): Promise<TenantContext>;
}

/** Prices are written in rupees; a restaurant abroad gets them at the same weight in its own money. */
async function buildMenu(ctx: BranchContext): Promise<TestBranch['item']> {
  const price = (rupeePaisa: number) => sizedFor(rupeePaisa, ctx.org.currency);
  const drinks = await saveCategory(ctx, { nameEn: 'Drinks', nameUr: 'مشروبات', sortOrder: 1 });
  const food = await saveCategory(ctx, { nameEn: 'Burgers', sortOrder: 2 });
  const sugar = await saveGroup(ctx, { nameEn: 'Sugar', minSelect: 0, maxSelect: 1, required: false, options: [{ nameEn: 'No sugar', priceDeltaPaisa: 0 }, { nameEn: 'Extra sugar', priceDeltaPaisa: 0 }] });
  const extra = await saveGroup(ctx, { nameEn: 'Extras', minSelect: 0, maxSelect: 2, required: false, options: [{ nameEn: 'Cheese', priceDeltaPaisa: price(10_000) }, { nameEn: 'Egg', priceDeltaPaisa: price(8_000) }] });
  const chai = await saveItem(ctx, { categoryId: drinks.id, nameEn: 'Doodh Patti', nameUr: 'دودھ پتی', basePricePaisa: price(25_000), aliases: ['chai', 'tea'], modifierGroupIds: [sugar.id], variants: [], isVegetarian: true });
  const shake = await saveItem(ctx, {
    categoryId: drinks.id,
    nameEn: 'Mango Shake',
    basePricePaisa: price(55_000),
    variants: [
      { nameEn: 'Regular', pricePaisa: price(55_000), isDefault: true },
      { nameEn: 'Large', pricePaisa: price(70_000) },
    ],
    modifierGroupIds: [],
  });
  const burger = await saveItem(ctx, { categoryId: food.id, nameEn: 'Zinger Burger', basePricePaisa: price(89_000), spiceLevel: 2, modifierGroupIds: [extra.id], variants: [] });
  const fries = await saveItem(ctx, { categoryId: food.id, nameEn: 'Fries', basePricePaisa: price(35_000), variants: [], modifierGroupIds: [] });
  return { chai: chai.id, shake: shake.id, burger: burger.id, fries: fries.id };
}

const ROLES: RoleKey[] = ['branch_manager', 'cashier', 'waiter', 'kitchen', 'kitchen_device'];

/** Two branches, a published menu with two stations, tables, and one person per role in each branch. */
export async function makeOrg(opts: { isDemo?: boolean; plan?: string; config?: ConfigPatch; oneBranch?: boolean; country?: CountryCode; timeZone?: string } = {}): Promise<TestOrg> {
  await seedPlans();
  const n = ++seq;
  const slug = `org-${process.pid.toString(36)}-${Date.now().toString(36)}-${n}`.slice(0, 38).replace(/-$/, '0');
  const { org } = await createRestaurant(FOUNDER, META, {
    org: { slug, name: `Test ${n}`, planCode: opts.plan ?? 'demo', isDemo: opts.isDemo ?? false, status: 'active', country: opts.country },
    branch: { slug: 'one', name: 'One', timeZone: opts.timeZone, configPatch: opts.config },
    owner: { displayName: 'Owner', email: `owner-${slug}@test.local`, password: 'password-1' },
    areas: [{ nameEn: 'Ground', prefix: '', from: 1, count: 4, seats: 4 }],
  });
  const owner = (await memberWithRole(org.id, '00000000-0000-4000-8000-000000000000', 'org_owner'))!;
  const ownerCtx = async (branch: string) => requireBranch(await staffContext({ userId: owner.userId }, slug, branch, META));
  const orgLevel = await staffContext({ userId: owner.userId }, slug, null, META);
  if (!opts.oneBranch) await createBranch(orgLevel, { slug: 'two', name: 'Two', configPatch: opts.config });

  let items: TestBranch['item'] | undefined;
  const branches: TestBranch[] = [];
  for (const b of opts.oneBranch ? ['one'] : ['one', 'two']) {
    const ctx = await ownerCtx(b);
    items ??= await buildMenu(ctx);
    if (b === 'two') {
      const { createTables, saveArea } = await import('@/modules/floor');
      const area = await saveArea(ctx, { nameEn: 'Roof' });
      await createTables(ctx, { areaId: area.id, prefix: 'R', from: 1, count: 3, seats: 2 });
    }
    const bar = await saveStation(ctx, { name: 'Beverages' });
    const cats = await import('@/modules/menu').then((m) => m.loadCatalogue(ctx));
    const drinks = cats.categories.find((c) => c.nameEn === 'Drinks')!;
    await setRoute(ctx, { categoryId: drinks.id, stationId: bar.id });
    await publishMenu(ctx);
    for (const role of ROLES) {
      const staff: NewStaff = { displayName: `${role} ${b}`, roleKey: role, branchId: ctx.branchId, username: `${role}.${b}`, password: 'password-1' };
      await createStaff(ctx, staff);
    }
    const tables = await listTables(ctx);
    const tokens = await rawSql()<{ table_id: string; token: string }[]>`select table_id, token from table_qr_tokens where branch_id = ${ctx.branchId} and status = 'active'`;
    branches.push({
      slug: b,
      id: ctx.branchId,
      tables: tables.map((t) => t.id),
      tokens: tables.map((t) => tokens.find((x) => x.table_id === t.id)!.token),
      menu: (await currentMenu(ctx))!.snapshot,
      item: items,
      async user(role) {
        return role === 'org_owner' ? owner.userId : (await memberWithRole(org.id, ctx.branchId, role))!.userId;
      },
      async ctx(role = 'org_owner') {
        return requireBranch(await staffContext({ userId: await this.user(role) }, slug, b, META));
      },
    });
  }
  return {
    slug,
    id: org.id,
    one: branches[0],
    two: branches[1] ?? branches[0],
    orgCtx: async (role = 'org_owner') => staffContext({ userId: role === 'org_owner' ? owner.userId : await branches[0].user(role) }, slug, null, META),
  };
}

/** A cart line with the price the menu shows now. */
export function line(b: TestBranch, itemId: string, quantity = 1, o: { variant?: string; options?: string[]; note?: string; seen?: number } = {}): CartLine {
  const item = b.menu.items.find((i) => i.id === itemId)!;
  const variant = o.variant ? item.variants.find((v) => v.nameEn === o.variant)! : (item.variants.find((v) => v.isDefault) ?? null);
  const options = item.groups.flatMap((g) => g.options).filter((x) => o.options?.includes(x.nameEn));
  const unit = (variant?.pricePaisa ?? item.pricePaisa) + options.reduce((s, x) => s + x.deltaPaisa, 0);
  return { itemId, variantId: variant?.id ?? null, optionIds: options.map((x) => x.id), quantity, note: o.note ?? null, seenUnitPaisa: o.seen ?? unit };
}

export const newKey = () => `key-${Math.random().toString(36).slice(2)}-${Date.now()}`;

export async function drain(): Promise<void> {
  for (let i = 0; i < 20; i++) {
    const r = await dispatchOutbox(50);
    if (r.done + r.failed + r.dead === 0) return;
  }
}

export async function setConfig(b: TestBranch, patch: ConfigPatch): Promise<void> {
  await patchBranchConfig(await b.ctx(), patch);
}

export async function stationsOf(b: TestBranch) {
  return listStations(await b.ctx());
}

/** Logs a user in for route-handler tests (local session cookie). */
export async function signInAs(userId: string): Promise<void> {
  await rawSql()`insert into auth.users (id, email) values (${userId}, ${`${userId}@x.local`}) on conflict do nothing`;
  const { token } = await createLocalSession(userId);
  (globalThis as unknown as { __cookies: Map<string, string> }).__cookies.set('staff_session', token);
}

export async function inTx<T>(fn: Parameters<typeof withTx<T>>[0]): Promise<T> {
  return withTx(fn);
}
