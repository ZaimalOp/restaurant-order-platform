import { bps } from '@/core/money';
import { hhmmToMinutes, localParts, type Weekday } from '@/core/time';

/** Published menu snapshot: fully resolved for one branch. Safe in the browser. */
export interface SnapVariant {
  id: string;
  nameEn: string;
  nameUr: string | null;
  pricePaisa: number;
  isDefault: boolean;
}
export interface SnapOption {
  id: string;
  nameEn: string;
  nameUr: string | null;
  deltaPaisa: number;
  isDefault: boolean;
}
export interface SnapGroup {
  id: string;
  nameEn: string;
  nameUr: string | null;
  min: number;
  max: number;
  options: SnapOption[];
}
export interface SnapItem {
  id: string;
  categoryId: string;
  nameEn: string;
  nameUr: string | null;
  descriptionEn: string | null;
  descriptionUr: string | null;
  pricePaisa: number;
  image: string | null;
  spice: number | null;
  veg: boolean | null;
  containsEn: string | null;
  containsUr: string | null;
  tags: string[];
  aliases: string[];
  prepMinutes: number | null;
  stationId: string;
  variants: SnapVariant[];
  groups: SnapGroup[];
  /** Meal-deal "normal price" (D-58). Absent in menus published before it existed. */
  compareAtPaisa?: number | null;
  /** "Goes well with": other item ids, best first. */
  pairs?: string[];
}
/** A timed deal such as a happy hour (D-58). Days and times are in the branch's time zone. */
export interface SnapDeal {
  id: string;
  nameEn: string;
  nameUr: string | null;
  rateBps: number;
  itemIds: string[];
  categoryIds: string[];
  days: Weekday[];
  from: string | null;
  to: string | null;
}
export interface SnapCategory {
  id: string;
  nameEn: string;
  nameUr: string | null;
  schedule: { from: string; to: string } | null;
}
export interface MenuSnapshot {
  v: 1;
  categories: SnapCategory[];
  items: SnapItem[];
  deals?: SnapDeal[];
  /** The branch's time zone when published, for deal hours. */
  tz?: string;
}

// ── Resolution from draft catalogue ─────────────────────────────────────────
export interface Catalogue {
  categories: { id: string; branchId: string | null; nameEn: string; nameUr: string | null; sortOrder: number; schedule: { from: string; to: string } | null }[];
  items: {
    id: string;
    branchId: string | null;
    categoryId: string;
    nameEn: string;
    nameUr: string | null;
    descriptionEn: string | null;
    descriptionUr: string | null;
    basePricePaisa: number;
    imagePath: string | null;
    spiceLevel: number | null;
    isVegetarian: boolean | null;
    containsEn: string | null;
    containsUr: string | null;
    tags: string[];
    aliases: string[];
    prepMinutesEstimate: number | null;
    sortOrder: number;
    urduIsDraft?: boolean;
    compareAtPaisa?: number | null;
  }[];
  variants: { id: string; itemId: string; nameEn: string; nameUr: string | null; pricePaisa: number; isDefault: boolean; sortOrder: number }[];
  groups: { id: string; nameEn: string; nameUr: string | null; minSelect: number; maxSelect: number; required: boolean }[];
  options: { id: string; groupId: string; nameEn: string; nameUr: string | null; priceDeltaPaisa: number; isDefault: boolean; sortOrder: number }[];
  itemGroups: { itemId: string; groupId: string; sortOrder: number }[];
  overrides: { itemId: string; pricePaisa: number | null; variantPrices: Record<string, number> | null; hidden: boolean }[];
  stations: { id: string; name?: string; isDefault: boolean; sortOrder: number }[];
  routes: { categoryId: string | null; itemId: string | null; stationId: string }[];
  pairings?: { itemId: string; pairedItemId: string; sortOrder: number }[];
  deals?: { id: string; branchId: string | null; nameEn: string; nameUr: string | null; rateBps: number; days: string[]; fromTime: string | null; toTime: string | null; active: boolean; sortOrder: number }[];
  dealTargets?: { dealId: string; itemId: string | null; categoryId: string | null }[];
}

/** Item route → category route → branch default station (§7.2). */
export function resolveStation(c: Pick<Catalogue, 'routes' | 'stations'>, itemId: string, categoryId: string): string | null {
  const live = new Set(c.stations.map((s) => s.id));
  const byItem = c.routes.find((r) => r.itemId === itemId && live.has(r.stationId));
  if (byItem) return byItem.stationId;
  const byCategory = c.routes.find((r) => r.categoryId === categoryId && live.has(r.stationId));
  if (byCategory) return byCategory.stationId;
  const fallback = c.stations.find((s) => s.isDefault) ?? [...c.stations].sort((a, b) => a.sortOrder - b.sortOrder)[0];
  return fallback?.id ?? null;
}

export function resolveSnapshot(c: Catalogue, branchId: string, tz?: string): MenuSnapshot {
  const here = (x: { branchId: string | null }) => x.branchId === null || x.branchId === branchId;
  const bySort = <T extends { sortOrder: number }>(a: T, b: T) => a.sortOrder - b.sortOrder;
  const overrides = new Map(c.overrides.map((o) => [o.itemId, o]));
  const groups = new Map(c.groups.map((g) => [g.id, g]));

  const items: SnapItem[] = [];
  for (const i of c.items.filter(here).sort(bySort)) {
    const o = overrides.get(i.id);
    if (o?.hidden) continue;
    const stationId = resolveStation(c, i.id, i.categoryId);
    if (!stationId) continue; // A branch with no station cannot cook anything yet.
    const variants = c.variants
      .filter((v) => v.itemId === i.id)
      .sort(bySort)
      .map((v) => ({ id: v.id, nameEn: v.nameEn, nameUr: v.nameUr, pricePaisa: o?.variantPrices?.[v.id] ?? v.pricePaisa, isDefault: v.isDefault }));
    if (variants.length && !variants.some((v) => v.isDefault)) variants[0].isDefault = true;
    items.push({
      id: i.id,
      categoryId: i.categoryId,
      nameEn: i.nameEn,
      nameUr: i.nameUr,
      descriptionEn: i.descriptionEn,
      descriptionUr: i.descriptionUr,
      pricePaisa: o?.pricePaisa ?? i.basePricePaisa,
      image: i.imagePath,
      spice: i.spiceLevel,
      veg: i.isVegetarian,
      containsEn: i.containsEn,
      containsUr: i.containsUr,
      tags: i.tags,
      aliases: i.aliases,
      prepMinutes: i.prepMinutesEstimate,
      stationId,
      variants,
      compareAtPaisa: i.compareAtPaisa ?? null,
      pairs: (c.pairings ?? [])
        .filter((p) => p.itemId === i.id)
        .sort(bySort)
        .map((p) => p.pairedItemId),
      groups: c.itemGroups
        .filter((g) => g.itemId === i.id && groups.has(g.groupId))
        .sort(bySort)
        .map((link) => {
          const g = groups.get(link.groupId)!;
          const options = c.options
            .filter((x) => x.groupId === g.id)
            .sort(bySort)
            .map((x) => ({ id: x.id, nameEn: x.nameEn, nameUr: x.nameUr, deltaPaisa: x.priceDeltaPaisa, isDefault: x.isDefault }));
          return { id: g.id, nameEn: g.nameEn, nameUr: g.nameUr, min: g.required ? Math.max(1, g.minSelect) : g.minSelect, max: Math.min(g.maxSelect, options.length), options };
        })
        .filter((g) => g.options.length > 0),
    });
  }
  const used = new Set(items.map((i) => i.categoryId));
  const categories = c.categories
    .filter((x) => here(x) && used.has(x.id))
    .sort(bySort)
    .map((x) => ({ id: x.id, nameEn: x.nameEn, nameUr: x.nameUr, schedule: x.schedule }));
  const shown = new Set(categories.map((x) => x.id));
  const live = items.filter((i) => shown.has(i.categoryId));
  const liveIds = new Set(live.map((i) => i.id));
  for (const i of live) i.pairs = (i.pairs ?? []).filter((id) => liveIds.has(id)).slice(0, 3);
  const deals: SnapDeal[] = [];
  for (const d of (c.deals ?? []).filter((x) => x.active && here(x)).sort(bySort)) {
    const targets = (c.dealTargets ?? []).filter((t) => t.dealId === d.id);
    const itemIds = targets.map((t) => t.itemId).filter((x): x is string => Boolean(x && liveIds.has(x)));
    const categoryIds = targets.map((t) => t.categoryId).filter((x): x is string => Boolean(x && shown.has(x)));
    if (!itemIds.length && !categoryIds.length) continue; // nothing left on the menu for it
    deals.push({ id: d.id, nameEn: d.nameEn, nameUr: d.nameUr, rateBps: d.rateBps, itemIds, categoryIds, days: d.days as Weekday[], from: d.fromTime, to: d.toTime });
  }
  return { v: 1, categories, items: live, ...(deals.length ? { deals } : {}), ...(tz ? { tz } : {}) };
}

// ── Timed deals (D-58): the same code in the browser and on the server ─────
const PREVIOUS: Record<Weekday, Weekday> = { mon: 'sun', tue: 'mon', wed: 'tue', thu: 'wed', fri: 'thu', sat: 'fri', sun: 'sat' };

/** Is the deal on at this moment? A window past midnight belongs to the day it started. */
export function isDealOn(d: Pick<SnapDeal, 'days' | 'from' | 'to'>, at: Date, timeZone: string): boolean {
  const p = localParts(at, timeZone);
  if (!d.from || !d.to) return d.days.length === 0 || d.days.includes(p.weekday);
  const from = hhmmToMinutes(d.from);
  const to = hhmmToMinutes(d.to);
  if (from === to) return false;
  const day = (w: Weekday) => d.days.length === 0 || d.days.includes(w);
  if (to > from) return p.minutes >= from && p.minutes < to && day(p.weekday);
  if (p.minutes >= from) return day(p.weekday);
  return p.minutes < to && day(PREVIOUS[p.weekday]);
}

/** The best deal on this item right now, if any. */
export function dealFor(menu: MenuSnapshot, item: Pick<SnapItem, 'id' | 'categoryId'>, at: Date): SnapDeal | null {
  const tz = menu.tz ?? 'Asia/Karachi';
  let best: SnapDeal | null = null;
  for (const d of menu.deals ?? []) {
    if (!d.itemIds.includes(item.id) && !d.categoryIds.includes(item.categoryId)) continue;
    if (isDealOn(d, at, tz) && (!best || d.rateBps > best.rateBps)) best = d;
  }
  return best;
}

/** Deals that are on now, for the banner on the menu. */
export function dealsOn(menu: MenuSnapshot, at: Date): SnapDeal[] {
  const tz = menu.tz ?? 'Asia/Karachi';
  return (menu.deals ?? []).filter((d) => isDealOn(d, at, tz));
}

export const dealPrice = (unitPaisa: number, rateBps: number): number => unitPaisa - bps(unitPaisa, rateBps);

// ── Publish diff ────────────────────────────────────────────────────────────
export interface MenuDiff {
  added: { id: string; name: string }[];
  removed: { id: string; name: string }[];
  priceChanged: { id: string; name: string; from: number; to: number }[];
  edited: { id: string; name: string }[];
}

const displayPrice = (i: SnapItem) => (i.variants.length ? Math.min(...i.variants.map((v) => v.pricePaisa)) : i.pricePaisa);

export function diffSnapshots(before: MenuSnapshot | null, after: MenuSnapshot): MenuDiff {
  const old = new Map((before?.items ?? []).map((i) => [i.id, i]));
  const now = new Map(after.items.map((i) => [i.id, i]));
  const diff: MenuDiff = { added: [], removed: [], priceChanged: [], edited: [] };
  for (const i of after.items) {
    const prev = old.get(i.id);
    const ref = { id: i.id, name: i.nameEn };
    if (!prev) diff.added.push(ref);
    else {
      const prices = (x: SnapItem) => JSON.stringify([x.pricePaisa, x.variants.map((v) => [v.id, v.pricePaisa])]);
      if (prices(prev) !== prices(i)) diff.priceChanged.push({ ...ref, from: displayPrice(prev), to: displayPrice(i) });
      else if (JSON.stringify(prev) !== JSON.stringify(i)) diff.edited.push(ref);
    }
  }
  for (const i of before?.items ?? []) if (!now.has(i.id)) diff.removed.push({ id: i.id, name: i.nameEn });
  return diff;
}

// ── Pricing and rules for one line: the same code in the browser and on the server ──
export interface LineChoice {
  itemId: string;
  variantId?: string | null;
  optionIds: string[];
  quantity: number;
}
export type LineProblem = 'NOT_ON_MENU' | 'SOLD_OUT' | 'CATEGORY_CLOSED' | 'VARIANT_REQUIRED' | 'VARIANT_UNKNOWN' | 'OPTION_UNKNOWN' | 'TOO_FEW_OPTIONS' | 'TOO_MANY_OPTIONS';

export interface PricedLine {
  item: SnapItem;
  variant: SnapVariant | null;
  options: { group: SnapGroup; option: SnapOption }[];
  unitPaisa: number;
  /** Price before a timed deal; null when no deal applied. */
  listUnitPaisa: number | null;
  deal: SnapDeal | null;
}

export function findItem(menu: MenuSnapshot, id: string): SnapItem | undefined {
  return menu.items.find((i) => i.id === id);
}

/** Prices one line. With a moment, a timed deal that is on then lowers the whole unit price (D-58). */
export function priceLine(menu: MenuSnapshot, line: Pick<LineChoice, 'itemId' | 'variantId' | 'optionIds'>, at?: Date): { ok: true; line: PricedLine } | { ok: false; problem: LineProblem; groupId?: string } {
  const item = findItem(menu, line.itemId);
  if (!item) return { ok: false, problem: 'NOT_ON_MENU' };
  let variant: SnapVariant | null = null;
  if (item.variants.length) {
    if (!line.variantId) return { ok: false, problem: 'VARIANT_REQUIRED' };
    variant = item.variants.find((v) => v.id === line.variantId) ?? null;
    if (!variant) return { ok: false, problem: 'VARIANT_UNKNOWN' };
  } else if (line.variantId) return { ok: false, problem: 'VARIANT_UNKNOWN' };

  const wanted = new Set(line.optionIds);
  const options: PricedLine['options'] = [];
  for (const group of item.groups) {
    const chosen = group.options.filter((o) => wanted.has(o.id));
    chosen.forEach((o) => wanted.delete(o.id));
    if (chosen.length < group.min) return { ok: false, problem: 'TOO_FEW_OPTIONS', groupId: group.id };
    if (chosen.length > group.max) return { ok: false, problem: 'TOO_MANY_OPTIONS', groupId: group.id };
    options.push(...chosen.map((option) => ({ group, option })));
  }
  if (wanted.size) return { ok: false, problem: 'OPTION_UNKNOWN' };
  const list = Math.max(0, (variant?.pricePaisa ?? item.pricePaisa) + options.reduce((s, o) => s + o.option.deltaPaisa, 0));
  const deal = at ? dealFor(menu, item, at) : null;
  const unitPaisa = deal ? dealPrice(list, deal.rateBps) : list;
  return { ok: true, line: { item, variant, options, unitPaisa, listUnitPaisa: deal && unitPaisa !== list ? list : null, deal: deal && unitPaisa !== list ? deal : null } };
}

export function isCategoryOpen(c: Pick<SnapCategory, 'schedule'>, at: Date, timeZone: string): boolean {
  if (!c.schedule) return true;
  const now = localParts(at, timeZone).minutes;
  const from = hhmmToMinutes(c.schedule.from);
  const to = hhmmToMinutes(c.schedule.to);
  return to > from ? now >= from && now < to : now >= from || now < to;
}

/** Lowest price shown on an item card. */
export function fromPrice(i: SnapItem): { paisa: number; isFrom: boolean } {
  if (!i.variants.length) return { paisa: i.pricePaisa, isFrom: false };
  const prices = i.variants.map((v) => v.pricePaisa);
  const min = Math.min(...prices);
  return { paisa: min, isFrom: prices.some((p) => p !== min) };
}

/** The price a guest sees on a card now: a deal price with the old one struck through, or a meal deal's saving. */
export interface ShownPrice {
  paisa: number;
  isFrom: boolean;
  /** Struck-through price, when there is one. */
  wasPaisa: number | null;
  deal: SnapDeal | null;
}
export function shownPrice(menu: Pick<MenuSnapshot, 'deals' | 'tz'>, item: SnapItem, at: Date): ShownPrice {
  const base = fromPrice(item);
  const deal = dealFor(menu as MenuSnapshot, item, at);
  if (deal) {
    const paisa = dealPrice(base.paisa, deal.rateBps);
    if (paisa !== base.paisa) return { paisa, isFrom: base.isFrom, wasPaisa: base.paisa, deal };
  }
  const was = !item.variants.length && item.compareAtPaisa && item.compareAtPaisa > base.paisa ? item.compareAtPaisa : null;
  return { ...base, wasPaisa: was, deal: null };
}

// ── Search across English, Urdu and Roman-Urdu aliases ──────────────────────
/** Common Roman Urdu spellings collapse to one form, so "chaye", "chai" and "chaay" match. */
export function normalise(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[ً-ْٰ]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\b(chaye|chaey|chaay|chaae|chae)\b/g, 'chai')
    .replace(/\b(dudh|dhood|dood)\b/g, 'doodh')
    .replace(/\b(karrak|kadak|karhak)\b/g, 'karak')
    .replace(/\b(murgh|murghi|chiken|chikan)\b/g, 'chicken')
    .replace(/\b(kofee|coffe|cofee|kafi)\b/g, 'coffee')
    .replace(/\s+/g, ' ')
    .trim();
}

export function searchItems(menu: MenuSnapshot, query: string, limit = 50): SnapItem[] {
  const q = normalise(query);
  if (!q) return [];
  const words = q.split(' ');
  const categories = new Map(menu.categories.map((c) => [c.id, normalise(`${c.nameEn} ${c.nameUr ?? ''}`)]));
  const scored: { item: SnapItem; score: number }[] = [];
  for (const item of menu.items) {
    const name = normalise(`${item.nameEn} ${item.nameUr ?? ''}`);
    const alias = normalise(item.aliases.join(' '));
    const other = normalise(`${item.descriptionEn ?? ''} ${item.descriptionUr ?? ''} ${item.tags.join(' ')} ${categories.get(item.categoryId) ?? ''}`);
    let score = 0;
    let all = true;
    for (const w of words) {
      const s = name.startsWith(w) ? 8 : name.includes(` ${w}`) ? 6 : name.includes(w) ? 4 : alias.includes(w) ? 5 : other.includes(w) ? 1 : 0;
      if (!s) all = false;
      score += s;
    }
    if (all && score > 0) scored.push({ item, score });
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((s) => s.item);
}
