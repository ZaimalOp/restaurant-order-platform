'use client';

import { Layers, Pencil, Plus, Rocket, Save, Tag, Trash2, UtensilsCrossed, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';

import { Button, Card, cn, ConfirmDialog, EmptyState, ErrorNote, Field, IconButton, Modal, MoneyField, PageHeader, Pill, Segmented, Select, SkeletonList, Textarea, TextField, Toggle } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, useStaffCommand, useStaffQuery, type Json } from '@/core/client/api';
import type { StaffOutput } from '@/core/client/types';
import { pick } from '@/core/i18n';
import { useCurrencyLabel, useMoney, useRegion } from '@/core/region/client';
import { ITEM_TAGS } from '@/modules/menu/client';
import { MenuBrowser, type MenuView } from '../menu/browser';
import { UploadButton } from './upload';

type Catalogue = Json<StaffOutput<'menu.catalogue'>>;
type Item = Catalogue['items'][number];
type Category = Catalogue['categories'][number];
type Group = Catalogue['groups'][number];
const CHANGED = ['menu.catalogue' as const, 'menu.preview' as const];

export function MenuAdmin() {
  const t = useTranslations('admin.menu');
  const locale = useLocale();
  const errText = useErrorText();
  const q = useStaffQuery('menu.catalogue');
  const me = useStaffQuery('me.branch', undefined, { staleTime: 60_000 });
  const [cat, setCat] = useState<Partial<Category> | null>(null);
  const [item, setItem] = useState<Partial<Item> | null>(null);
  const [groups, setGroups] = useState(false);
  const [publish, setPublish] = useState(false);
  const [prices, setPrices] = useState<Record<string, number> | null>(null);
  const bulk = useStaffCommand('menu.bulkPrices', { invalidate: CHANGED });
  if (q.isPending) return <SkeletonList />;
  if (!q.data) return <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />;
  const c = q.data;
  const canPublish = me.data?.permissions.includes('menu.publish');

  return (
    <>
      <PageHeader title={t('title')} hint={t('hint')}>
        <Button variant="secondary" icon={Layers} onClick={() => setGroups(true)}>
          {t('groups')}
        </Button>
        {prices ? (
          <Button
            icon={Save}
            busy={bulk.isPending}
            onClick={() => {
              const changes = Object.entries(prices).filter(([id, p]) => c.items.find((i) => i.id === id)?.basePricePaisa !== p);
              if (!changes.length) return setPrices(null);
              bulk.mutate(
                { changes: changes.map(([itemId, basePricePaisa]) => ({ itemId, basePricePaisa })) },
                {
                  onSuccess: () => {
                    toast(t('pricesSaved', { n: changes.length }));
                    setPrices(null);
                  },
                  onError: (e) => toast(errText(e), 'error'),
                },
              );
            }}
          >
            {t('savePrices')}
          </Button>
        ) : (
          <Button variant="secondary" icon={Tag} onClick={() => setPrices({})}>
            {t('prices')}
          </Button>
        )}
        <Button variant="secondary" icon={Plus} onClick={() => setCat({})}>
          {t('addCategory')}
        </Button>
        {canPublish ? (
          <Button icon={Rocket} onClick={() => setPublish(true)}>
            {t('publish')}
          </Button>
        ) : null}
      </PageHeader>

      {c.categories.length === 0 ? <EmptyState icon={UtensilsCrossed} title={t('empty')} hint={t('emptyHint')} /> : null}
      <div className="space-y-5">
        {c.categories.map((k) => (
          <section key={k.id} aria-label={pick(locale, k.nameEn, k.nameUr)}>
            <div className="mb-2 flex items-center gap-2">
              <h2 className="text-lg font-bold">{pick(locale, k.nameEn, k.nameUr)}</h2>
              {k.schedule ? (
                <span className="text-sm text-muted tnum">
                  {k.schedule.from}–{k.schedule.to}
                </span>
              ) : null}
              <IconButton label={t('category.edit')} icon={Pencil} className="size-9" onClick={() => setCat(k)} />
              <Button size="sm" variant="ghost" icon={Plus} className="ms-auto" onClick={() => setItem({ categoryId: k.id })}>
                {t('addItem')}
              </Button>
            </div>
            <Card className="divide-y divide-line">
              {c.items.filter((i) => i.categoryId === k.id).length === 0 ? <p className="p-4 text-muted">{t('emptyCategory')}</p> : null}
              {c.items
                .filter((i) => i.categoryId === k.id)
                .map((i) => (
                  <Row key={i.id} item={i} c={c} price={prices ? (prices[i.id] ?? i.basePricePaisa) : null} onPrice={(p) => setPrices({ ...prices, [i.id]: p })} onEdit={() => setItem(i)} />
                ))}
            </Card>
          </section>
        ))}
      </div>

      {cat ? <CategoryDialog category={cat} onClose={() => setCat(null)} /> : null}
      {item ? <ItemDialog item={item} c={c} onClose={() => setItem(null)} /> : null}
      {groups ? <GroupsDialog c={c} onClose={() => setGroups(false)} /> : null}
      {publish ? <PublishDialog onClose={() => setPublish(false)} /> : null}
    </>
  );
}

function Row({ item, c, price, onPrice, onEdit }: { item: Item; c: Catalogue; price: number | null; onPrice: (p: number) => void; onEdit: () => void }) {
  const money = useMoney();
  const currency = useCurrencyLabel();
  const t = useTranslations('admin.menu');
  const tc = useTranslations('common');
  const locale = useLocale();
  const variants = c.variants.filter((v) => v.itemId === item.id);
  const o = c.overrides.find((x) => x.itemId === item.id);
  const name = pick(locale, item.nameEn, item.nameUr);
  const shown = variants.length ? t('from', { amount: money(Math.min(...variants.map((v) => v.pricePaisa))) }) : money(item.basePricePaisa);
  return (
    <div className="flex items-center gap-3 p-2.5 ps-3">
      {item.images ? <img src={item.images.s} alt="" loading="lazy" className="size-14 shrink-0 rounded-xl bg-sunk object-cover" /> : <span className="grid size-14 shrink-0 place-items-center rounded-xl bg-sunk text-muted"><UtensilsCrossed className="size-5" aria-hidden /></span>}
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{name}</p>
        <p className="flex flex-wrap gap-x-2.5 gap-y-1 text-sm text-muted">
          {item.branchId ? <span>{t('branchOnly')}</span> : null}
          {o?.hidden ? <span className="font-semibold text-s-alert">{t('hiddenHere')}</span> : null}
          {o?.pricePaisa != null ? <span>{t('branchPrice')}: {money(o.pricePaisa)}</span> : null}
          {c.soldOut.includes(item.id) ? <span className="font-semibold text-s-alert">{tc('soldOut')}</span> : null}
          {!item.nameUr ? <span className="text-s-prep">{t('urduMissing')}</span> : item.urduIsDraft ? <span className="text-s-prep">{t('urduDraft')}</span> : null}
        </p>
      </div>
      {price !== null && variants.length === 0 ? (
        <MoneyField label={`${t('item.price', { currency })}: ${name}`} value={price} onValue={(p) => p !== null && onPrice(p)} className="w-28 [&>label]:sr-only" />
      ) : (
        <span className="font-semibold whitespace-nowrap tnum">{shown}</span>
      )}
      <IconButton label={`${tc('edit')}: ${name}`} icon={Pencil} onClick={onEdit} />
    </div>
  );
}

function CategoryDialog({ category, onClose }: { category: Partial<Category>; onClose: () => void }) {
  const t = useTranslations('admin.menu.category');
  const tm = useTranslations('admin.menu');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const [f, setF] = useState({ nameEn: category.nameEn ?? '', nameUr: category.nameUr ?? '', sortOrder: String(category.sortOrder ?? ''), timed: Boolean(category.schedule), from: category.schedule?.from ?? '08:00', to: category.schedule?.to ?? '12:00', branchOnly: Boolean(category.branchId) });
  const save = useStaffCommand('menu.saveCategory', { invalidate: CHANGED });
  const archive = useStaffCommand('menu.archiveCategory', { invalidate: CHANGED });
  const [ask, setAsk] = useState(false);
  const fail = (e: unknown) => toast(errText(e), 'error');
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={category.id ? t('edit') : t('new')}
      footer={
        <>
          {category.id ? (
            <Button variant="quietDanger" icon={Trash2} className="me-auto" onClick={() => setAsk(true)}>
              {t('archive')}
            </Button>
          ) : null}
          <Button
            busy={save.isPending}
            disabled={!f.nameEn.trim()}
            onClick={() =>
              save.mutate(
                { id: category.id, branchOnly: f.branchOnly, nameEn: f.nameEn.trim(), nameUr: f.nameUr.trim() || null, sortOrder: f.sortOrder === '' ? undefined : Number(f.sortOrder), schedule: f.timed ? { from: f.from, to: f.to } : null },
                { onSuccess: onClose, onError: fail },
              )
            }
          >
            {tc('save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <TextField label={t('nameEn')} value={f.nameEn} maxLength={120} onChange={(e) => setF({ ...f, nameEn: e.target.value })} />
        <TextField label={t('nameUr')} dir="rtl" lang="ur" value={f.nameUr} maxLength={120} onChange={(e) => setF({ ...f, nameUr: e.target.value })} />
        <TextField label={t('order')} inputMode="numeric" value={f.sortOrder} onChange={(e) => setF({ ...f, sortOrder: e.target.value.replace(/\D/g, '') })} />
        <Toggle label={t('timed')} hint={t('timedHint')} checked={f.timed} onChange={(v) => setF({ ...f, timed: v })} />
        {f.timed ? (
          <div className="grid grid-cols-2 gap-3">
            <TextField label={t('from')} type="time" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
            <TextField label={t('to')} type="time" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
          </div>
        ) : null}
        {category.id ? null : <Toggle label={tm('branchOnly')} hint={tm('branchOnlyHint')} checked={f.branchOnly} onChange={(v) => setF({ ...f, branchOnly: v })} />}
      </div>
      <ConfirmDialog open={ask} onOpenChange={setAsk} title={t('archive')} body={t('archiveBody')} confirmLabel={t('archive')} danger busy={archive.isPending} onConfirm={() => archive.mutateAsync({ id: category.id! }).then(onClose, (e) => { setAsk(false); fail(e); })} />
    </Modal>
  );
}

interface Size {
  id?: string;
  nameEn: string;
  nameUr: string;
  pricePaisa: number | null;
  isDefault: boolean;
}

function ItemDialog({ item, c, onClose }: { item: Partial<Item>; c: Catalogue; onClose: () => void }) {
  const currency = useCurrencyLabel();
  const t = useTranslations('admin.menu.item');
  const tm = useTranslations('admin.menu');
  const tc = useTranslations('common');
  const locale = useLocale();
  const errText = useErrorText();
  const o = c.overrides.find((x) => x.itemId === item.id);
  const [f, setF] = useState({
    categoryId: item.categoryId ?? c.categories[0]?.id ?? '',
    nameEn: item.nameEn ?? '',
    nameUr: item.nameUr ?? '',
    descriptionEn: item.descriptionEn ?? '',
    descriptionUr: item.descriptionUr ?? '',
    price: (item.basePricePaisa ?? null) as number | null,
    spice: item.spiceLevel == null ? '' : String(item.spiceLevel),
    veg: item.isVegetarian == null ? '' : item.isVegetarian ? 'yes' : 'no',
    containsEn: item.containsEn ?? '',
    containsUr: item.containsUr ?? '',
    tags: (item.tags ?? []) as string[],
    aliases: (item.aliases ?? []).join(', '),
    prep: item.prepMinutesEstimate == null ? '' : String(item.prepMinutesEstimate),
    branchOnly: Boolean(item.branchId),
    hidden: o?.hidden ?? false,
    herePrice: (o?.pricePaisa ?? null) as number | null,
    compareAt: (item.compareAtPaisa ?? null) as number | null,
  });
  const [pairs, setPairs] = useState<string[]>(
    (c.pairings ?? [])
      .filter((p) => p.itemId === item.id)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((p) => p.pairedItemId),
  );
  const [sizes, setSizes] = useState<Size[]>(c.variants.filter((v) => v.itemId === item.id).sort((a, b) => a.sortOrder - b.sortOrder).map((v) => ({ id: v.id, nameEn: v.nameEn, nameUr: v.nameUr ?? '', pricePaisa: v.pricePaisa, isDefault: v.isDefault })));
  const [groupIds, setGroupIds] = useState<string[]>(c.itemGroups.filter((g) => g.itemId === item.id).sort((a, b) => a.sortOrder - b.sortOrder).map((g) => g.groupId));
  const [raw, setRaw] = useState<string | null | undefined>(undefined);
  const save = useStaffCommand('menu.saveItem', { invalidate: CHANGED });
  const image = useStaffCommand('menu.itemImage', { invalidate: CHANGED });
  const override = useStaffCommand('menu.override', { invalidate: CHANGED });
  const archive = useStaffCommand('menu.archiveItem', { invalidate: CHANGED });
  const [ask, setAsk] = useState(false);
  const [busy, setBusy] = useState(false);
  const fail = (e: unknown) => toast(errText(e), 'error');
  const valid = f.nameEn.trim() && f.categoryId && (sizes.length ? sizes.every((s) => s.nameEn.trim() && s.pricePaisa !== null) : f.price !== null);

  async function submit() {
    setBusy(true);
    try {
      const { id } = await save.mutateAsync({
        id: item.id,
        branchOnly: f.branchOnly,
        categoryId: f.categoryId,
        nameEn: f.nameEn.trim(),
        nameUr: f.nameUr.trim() || null,
        descriptionEn: f.descriptionEn.trim() || null,
        descriptionUr: f.descriptionUr.trim() || null,
        basePricePaisa: f.price ?? Math.min(...sizes.map((s) => s.pricePaisa ?? 0)),
        spiceLevel: f.spice === '' ? null : Number(f.spice),
        isVegetarian: f.veg === '' ? null : f.veg === 'yes',
        containsEn: f.containsEn.trim() || null,
        containsUr: f.containsUr.trim() || null,
        tags: f.tags as never,
        aliases: f.aliases.split(/[,،]/).map((x) => x.trim()).filter(Boolean).slice(0, 20),
        prepMinutesEstimate: f.prep === '' ? null : Number(f.prep),
        sortOrder: item.sortOrder,
        variants: sizes.map((s) => ({ id: s.id, nameEn: s.nameEn.trim(), nameUr: s.nameUr.trim() || null, pricePaisa: s.pricePaisa!, isDefault: s.isDefault })),
        modifierGroupIds: groupIds,
        compareAtPaisa: sizes.length || !f.compareAt || f.compareAt <= (f.price ?? 0) ? null : f.compareAt,
        pairedItemIds: pairs,
      });
      if (raw !== undefined) await image.mutateAsync({ itemId: id, rawPath: raw });
      if (f.hidden !== (o?.hidden ?? false) || f.herePrice !== (o?.pricePaisa ?? null)) await override.mutateAsync({ itemId: id, pricePaisa: f.herePrice, variantPrices: o?.variantPrices ?? null, hidden: f.hidden });
      toast(tc('saved'));
      onClose();
    } catch (e) {
      fail(e);
    }
    setBusy(false);
  }

  return (
    <Modal
      open
      onOpenChange={(x) => !x && onClose()}
      title={item.id ? t('edit') : t('new')}
      className="max-w-3xl"
      footer={
        <>
          {item.id ? (
            <Button variant="quietDanger" icon={Trash2} className="me-auto" onClick={() => setAsk(true)}>
              {t('archive')}
            </Button>
          ) : null}
          <Button busy={busy} disabled={!valid} onClick={submit}>
            {tc('save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={tm('category.nameEn')} value={f.nameEn} maxLength={120} onChange={(e) => setF({ ...f, nameEn: e.target.value })} />
        <TextField label={tm('category.nameUr')} dir="rtl" lang="ur" value={f.nameUr} maxLength={120} onChange={(e) => setF({ ...f, nameUr: e.target.value })} />
        <Field label={t('category')}>
          {(p) => (
            <Select {...p} value={f.categoryId} onChange={(e) => setF({ ...f, categoryId: e.target.value })}>
              {c.categories.map((k) => (
                <option key={k.id} value={k.id}>
                  {pick(locale, k.nameEn, k.nameUr)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <MoneyField label={t('price', { currency })} hint={sizes.length ? t('priceFromSizes') : undefined} value={f.price} onValue={(price) => setF({ ...f, price })} />
        {sizes.length ? null : <MoneyField label={t('compareAt')} hint={t('compareAtHint')} value={f.compareAt} onValue={(compareAt) => setF({ ...f, compareAt })} />}
        <Field label={t('descriptionEn')}>{(p) => <Textarea {...p} value={f.descriptionEn} maxLength={500} onChange={(e) => setF({ ...f, descriptionEn: e.target.value })} />}</Field>
        <Field label={t('descriptionUr')}>{(p) => <Textarea {...p} dir="rtl" lang="ur" value={f.descriptionUr} maxLength={500} onChange={(e) => setF({ ...f, descriptionUr: e.target.value })} />}</Field>

        <div className="sm:col-span-2">
          <p className="mb-1 font-semibold">{t('photo')}</p>
          <div className="flex flex-wrap items-center gap-3">
            {item.images && raw !== null ? <img src={item.images.s} alt="" className="size-20 rounded-xl object-cover" /> : null}
            <UploadButton purpose="menu" label={raw ? tc('done') : tc('upload')} onUploaded={([p]) => setRaw(p)} />
            {item.images && raw !== null ? (
              <Button variant="ghost" onClick={() => setRaw(null)}>
                {t('removePhoto')}
              </Button>
            ) : null}
          </div>
          <p className="mt-1 text-sm text-muted">{t('photoHint')}</p>
        </div>

        <fieldset className="sm:col-span-2">
          <legend className="mb-1 font-semibold">{t('sizes')}</legend>
          <div className="space-y-2">
            {sizes.map((s, n) => (
              <div key={n} className="flex flex-wrap items-end gap-2 rounded-xl bg-sunk p-3">
                <TextField className="min-w-28 flex-1" label={tm('category.nameEn')} value={s.nameEn} onChange={(e) => setSizes(sizes.map((x, i) => (i === n ? { ...x, nameEn: e.target.value } : x)))} />
                <TextField className="min-w-28 flex-1" label={tm('category.nameUr')} dir="rtl" lang="ur" value={s.nameUr} onChange={(e) => setSizes(sizes.map((x, i) => (i === n ? { ...x, nameUr: e.target.value } : x)))} />
                <MoneyField className="w-28" label={t('price', { currency })} value={s.pricePaisa} onValue={(p) => setSizes(sizes.map((x, i) => (i === n ? { ...x, pricePaisa: p } : x)))} />
                <label className="flex min-h-11 items-center gap-2 text-sm font-semibold">
                  <input type="radio" name="default-size" className="size-5 accent-[var(--brand)]" checked={s.isDefault} onChange={() => setSizes(sizes.map((x, i) => ({ ...x, isDefault: i === n })))} />
                  {t('default')}
                </label>
                <IconButton label={`${tc('remove')}: ${s.nameEn}`} icon={X} onClick={() => setSizes(sizes.filter((_, i) => i !== n))} />
              </div>
            ))}
            <Button size="sm" variant="secondary" icon={Plus} className="min-h-11" onClick={() => setSizes([...sizes, { nameEn: '', nameUr: '', pricePaisa: null, isDefault: sizes.length === 0 }])}>
              {t('addSize')}
            </Button>
          </div>
        </fieldset>

        <fieldset className="sm:col-span-2">
          <legend className="mb-1 font-semibold">{t('optionGroups')}</legend>
          {c.groups.length === 0 ? <p className="text-sm text-muted">{t('noGroups')}</p> : null}
          <div className="flex flex-wrap gap-2">
            {c.groups.map((g) => {
              const on = groupIds.includes(g.id);
              return (
                <button key={g.id} type="button" aria-pressed={on} onClick={() => setGroupIds(on ? groupIds.filter((x) => x !== g.id) : [...groupIds, g.id])} className={cn('press min-h-11 rounded-full border px-4 font-medium', on ? 'border-brand bg-brand-soft' : 'border-line-strong')}>
                  {pick(locale, g.nameEn, g.nameUr)}
                </button>
              );
            })}
          </div>
        </fieldset>

        <fieldset className="sm:col-span-2">
          <legend className="mb-1 font-semibold">{t('pairs')}</legend>
          <p className="mb-2 text-sm text-muted">{t('pairsHint')}</p>
          <div className="flex flex-wrap items-center gap-2">
            {pairs.map((id) => {
              const x = c.items.find((i) => i.id === id);
              return (
                <span key={id} className="inline-flex min-h-11 items-center gap-1 rounded-full border border-brand bg-brand-soft ps-4 pe-1 font-medium">
                  {x ? pick(locale, x.nameEn, x.nameUr) : '…'}
                  <IconButton label={`${tc('remove')}: ${x?.nameEn ?? ''}`} icon={X} className="size-9" onClick={() => setPairs(pairs.filter((p) => p !== id))} />
                </span>
              );
            })}
            {pairs.length < 3 ? (
              <Select aria-label={t('pairsAdd')} className="max-w-64" value="" onChange={(e) => e.target.value && setPairs([...pairs, e.target.value])}>
                <option value="">{t('pairsAdd')}</option>
                {c.items
                  .filter((i) => i.id !== item.id && !pairs.includes(i.id))
                  .map((i) => (
                    <option key={i.id} value={i.id}>
                      {pick(locale, i.nameEn, i.nameUr)}
                    </option>
                  ))}
              </Select>
            ) : null}
          </div>
        </fieldset>

        <Field label={t('spice')}>
          {(p) => (
            <Select {...p} value={f.spice} onChange={(e) => setF({ ...f, spice: e.target.value })}>
              <option value="">{t('spiceUnknown')}</option>
              {['0', '1', '2', '3'].map((n) => (
                <option key={n} value={n}>
                  {tc('spice', { n })}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t('veg')}>
          {(p) => (
            <Select {...p} value={f.veg} onChange={(e) => setF({ ...f, veg: e.target.value })}>
              <option value="">{t('vegUnknown')}</option>
              <option value="yes">{tc('yes')}</option>
              <option value="no">{tc('no')}</option>
            </Select>
          )}
        </Field>
        <TextField label={t('contains')} hint={t('containsHint')} value={f.containsEn} maxLength={200} onChange={(e) => setF({ ...f, containsEn: e.target.value })} />
        <TextField label={t('containsUr')} dir="rtl" lang="ur" value={f.containsUr} maxLength={200} onChange={(e) => setF({ ...f, containsUr: e.target.value })} />
        <TextField label={t('aliases')} hint={t('aliasesHint')} value={f.aliases} onChange={(e) => setF({ ...f, aliases: e.target.value })} />
        <TextField label={t('prep')} inputMode="numeric" value={f.prep} onChange={(e) => setF({ ...f, prep: e.target.value.replace(/\D/g, '').slice(0, 3) })} />
        <fieldset className="sm:col-span-2">
          <legend className="mb-1 font-semibold">{t('tags')}</legend>
          <div className="flex flex-wrap gap-2">
            {ITEM_TAGS.map((x) => {
              const on = f.tags.includes(x);
              return (
                <button key={x} type="button" aria-pressed={on} onClick={() => setF({ ...f, tags: on ? f.tags.filter((y) => y !== x) : [...f.tags, x] })} className={cn('press min-h-11 rounded-full border px-4 font-medium', on ? 'border-brand bg-brand-soft' : 'border-line-strong')}>
                  {tc(`tag.${x}`)}
                </button>
              );
            })}
          </div>
        </fieldset>
        <div className="rounded-xl bg-sunk p-4 sm:col-span-2">
          <p className="font-semibold">{t('here')}</p>
          <Toggle label={t('hide')} checked={f.hidden} onChange={(v) => setF({ ...f, hidden: v })} />
          {sizes.length ? null : <MoneyField label={t('herePrice', { currency })} hint={t('herePriceHint')} value={f.herePrice} onValue={(herePrice) => setF({ ...f, herePrice })} className="max-w-xs" />}
          {item.id ? null : <Toggle label={tm('branchOnly')} hint={tm('branchOnlyHint')} checked={f.branchOnly} onChange={(v) => setF({ ...f, branchOnly: v })} />}
        </div>
      </div>
      <ConfirmDialog open={ask} onOpenChange={setAsk} title={t('archive')} body={t('archiveBody')} confirmLabel={t('archive')} danger busy={archive.isPending} onConfirm={() => archive.mutateAsync({ id: item.id! }).then(onClose, fail)} />
    </Modal>
  );
}

function GroupsDialog({ c, onClose }: { c: Catalogue; onClose: () => void }) {
  const t = useTranslations('admin.menu.group');
  const tc = useTranslations('common');
  const locale = useLocale();
  const [edit, setEdit] = useState<Partial<Group> | null>(null);
  if (edit) return <GroupEditor group={edit} c={c} onClose={() => setEdit(null)} />;
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('title')}
      footer={
        <Button icon={Plus} onClick={() => setEdit({})}>
          {t('new')}
        </Button>
      }
    >
      <ul className="divide-y divide-line">
        {c.groups.map((g) => (
          <li key={g.id} className="flex items-center gap-3 py-2">
            <span className="min-w-0 flex-1">
              <span className="font-semibold">{pick(locale, g.nameEn, g.nameUr)}</span>
              <span className="block text-sm text-muted">
                {t('summary', { n: c.options.filter((x) => x.groupId === g.id).length })}
                {g.required ? ` · ${t('required')}` : ''}
              </span>
            </span>
            <IconButton label={`${tc('edit')}: ${g.nameEn}`} icon={Pencil} onClick={() => setEdit(g)} />
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function GroupEditor({ group, c, onClose }: { group: Partial<Group>; c: Catalogue; onClose: () => void }) {
  const currency = useCurrencyLabel();
  const t = useTranslations('admin.menu.group');
  const tm = useTranslations('admin.menu');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const [f, setF] = useState({ nameEn: group.nameEn ?? '', nameUr: group.nameUr ?? '', required: group.required ?? false, min: group.minSelect ?? 0, max: group.maxSelect ?? 1 });
  const [options, setOptions] = useState(
    c.options
      .filter((x) => x.groupId === group.id)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((x) => ({ id: x.id as string | undefined, nameEn: x.nameEn, nameUr: x.nameUr ?? '', extra: x.priceDeltaPaisa as number | null, isDefault: x.isDefault })),
  );
  const save = useStaffCommand('menu.saveGroup', { invalidate: CHANGED });
  const archive = useStaffCommand('menu.archiveGroup', { invalidate: CHANGED });
  const fail = (e: unknown) => toast(errText(e), 'error');
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={group.id ? t('edit') : t('new')}
      className="max-w-2xl"
      footer={
        <>
          {group.id ? (
            <Button variant="quietDanger" icon={Trash2} className="me-auto" busy={archive.isPending} onClick={() => archive.mutate({ id: group.id! }, { onSuccess: onClose, onError: fail })}>
              {t('archive')}
            </Button>
          ) : null}
          <Button
            busy={save.isPending}
            disabled={!f.nameEn.trim() || options.length === 0 || options.some((x) => !x.nameEn.trim())}
            onClick={() =>
              save.mutate(
                { id: group.id, nameEn: f.nameEn.trim(), nameUr: f.nameUr.trim() || null, required: f.required, minSelect: f.required ? Math.max(1, f.min) : f.min, maxSelect: Math.max(1, f.max), options: options.map((x) => ({ id: x.id, nameEn: x.nameEn.trim(), nameUr: x.nameUr.trim() || null, priceDeltaPaisa: x.extra ?? 0, isDefault: x.isDefault })) },
                { onSuccess: onClose, onError: fail },
              )
            }
          >
            {tc('save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={tm('category.nameEn')} value={f.nameEn} onChange={(e) => setF({ ...f, nameEn: e.target.value })} />
        <TextField label={tm('category.nameUr')} dir="rtl" lang="ur" value={f.nameUr} onChange={(e) => setF({ ...f, nameUr: e.target.value })} />
        <div className="sm:col-span-2">
          <Toggle label={t('required')} checked={f.required} onChange={(v) => setF({ ...f, required: v, min: v ? Math.max(1, f.min) : 0 })} />
        </div>
        <TextField label={t('min')} type="number" min={0} max={20} value={f.min} onChange={(e) => setF({ ...f, min: Number(e.target.value) })} />
        <TextField label={t('max')} type="number" min={1} max={20} value={f.max} onChange={(e) => setF({ ...f, max: Number(e.target.value) })} />
        <fieldset className="sm:col-span-2">
          <legend className="mb-1 font-semibold">{t('options')}</legend>
          <div className="space-y-2">
            {options.map((x, n) => (
              <div key={n} className="flex flex-wrap items-end gap-2 rounded-xl bg-sunk p-3">
                <TextField className="min-w-28 flex-1" label={tm('category.nameEn')} value={x.nameEn} onChange={(e) => setOptions(options.map((y, i) => (i === n ? { ...y, nameEn: e.target.value } : y)))} />
                <TextField className="min-w-28 flex-1" label={tm('category.nameUr')} dir="rtl" lang="ur" value={x.nameUr} onChange={(e) => setOptions(options.map((y, i) => (i === n ? { ...y, nameUr: e.target.value } : y)))} />
                <MoneyField className="w-28" label={t('extra', { currency })} value={x.extra} onValue={(p) => setOptions(options.map((y, i) => (i === n ? { ...y, extra: p } : y)))} />
                <IconButton label={`${tc('remove')}: ${x.nameEn}`} icon={X} onClick={() => setOptions(options.filter((_, i) => i !== n))} />
              </div>
            ))}
            <Button size="sm" variant="secondary" icon={Plus} className="min-h-11" onClick={() => setOptions([...options, { id: undefined, nameEn: '', nameUr: '', extra: 0, isDefault: false }])}>
              {t('addOption')}
            </Button>
          </div>
        </fieldset>
      </div>
    </Modal>
  );
}

/** What will change for guests, and how it will look, before anything goes live (§11.6). */
function PublishDialog({ onClose }: { onClose: () => void }) {
  const money = useMoney();
  const t = useTranslations('admin.menu');
  const errText = useErrorText();
  const q = useStaffQuery('menu.preview', undefined, { staleTime: 0 });
  const { timeZone } = useRegion();
  const publish = useStaffCommand('menu.publish', { invalidate: [...CHANGED, 'menu.availability', 'menu.current'] });
  const [tab, setTab] = useState<'changes' | 'preview'>('changes');
  const none = useMemo(() => new Set<string>(), []);
  const d = q.data?.diff;
  const total = d ? d.added.length + d.removed.length + d.priceChanged.length + d.edited.length : 0;
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('publishTitle')}
      className="max-w-2xl"
      footer={
        <Button
          icon={Rocket}
          size="lg"
          disabled={!q.data?.changed}
          busy={publish.isPending}
          onClick={() =>
            publish.mutate(undefined as never, {
              onSuccess: () => {
                toast(t('published'));
                onClose();
              },
              onError: (e) => toast(errText(e), 'error'),
            })
          }
        >
          {t('publishNow')}
        </Button>
      }
    >
      <Segmented
        label={t('publishTitle')}
        value={tab}
        onChange={setTab}
        options={[
          { value: 'changes', label: t('changes'), count: total },
          { value: 'preview', label: t('preview') },
        ]}
      />
      <div className="mt-4">
        {q.isPending ? <SkeletonList /> : null}
        {q.isError ? <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} /> : null}
        {d && q.data && tab === 'changes' ? (
          <div className="space-y-4">
            {!q.data.hasPublished ? <p className="text-muted">{t('firstPublish')}</p> : null}
            {!q.data.changed ? <EmptyState title={t('noChanges')} /> : total === 0 ? <p>{t('otherChanges')}</p> : null}
            {d.priceChanged.length ? (
              <Block title={t('priceChanged', { n: d.priceChanged.length })} tone="prep">
                {d.priceChanged.map((x) => (
                  <li key={x.id} className="flex justify-between gap-3">
                    <span>{x.name}</span>
                    <span className="tnum">
                      <s className="text-muted">{money(x.from)}</s> <b>{money(x.to)}</b>
                    </span>
                  </li>
                ))}
              </Block>
            ) : null}
            {d.added.length ? (
              <Block title={t('added', { n: d.added.length })} tone="ready">
                {d.added.map((x) => (
                  <li key={x.id}>{x.name}</li>
                ))}
              </Block>
            ) : null}
            {d.removed.length ? (
              <Block title={t('removed', { n: d.removed.length })} tone="alert">
                {d.removed.map((x) => (
                  <li key={x.id}>{x.name}</li>
                ))}
              </Block>
            ) : null}
            {d.edited.length ? (
              <Block title={t('edited', { n: d.edited.length })} tone="new">
                {d.edited.map((x) => (
                  <li key={x.id}>{x.name}</li>
                ))}
              </Block>
            ) : null}
          </div>
        ) : null}
        {q.data && tab === 'preview' ? (
          <div className="mx-auto h-[60dvh] w-full max-w-[24rem] overflow-y-auto rounded-[2rem] border-4 border-line-strong bg-paper">
            <MenuBrowser menu={q.data.draft as unknown as MenuView} soldOut={none} timeZone={timeZone} onPick={() => {}} footerSpace="pb-6" />
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

function Block({ title, tone, children }: { title: string; tone: 'prep' | 'ready' | 'alert' | 'new'; children: React.ReactNode }) {
  return (
    <div>
      <Pill tone={tone}>{title}</Pill>
      <ul className="mt-2 space-y-1 ps-1">{children}</ul>
    </div>
  );
}
