'use client';

import { Boxes, PackagePlus, Pencil, Plus, Trash2, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { Button, Card, cn, ConfirmDialog, EmptyState, ErrorNote, Field, IconButton, Modal, MoneyField, PageHeader, Pill, Segmented, Select, SkeletonList, Table, Td, TextField } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, useStaffCommand, useStaffQuery, type Json } from '@/core/client/api';
import type { StaffOutput } from '@/core/client/types';
import { pick } from '@/core/i18n';
import { useMoney } from '@/core/region/client';
import { foodCostBps, STOCK_UNIT_KEYS, type StockUnit } from '@/modules/inventory/client';

type Data = Json<StaffOutput<'stock.overview'>>;
type Item = Data['items'][number];
type Dish = Data['dishes'][number];
type Extra = Data['extras'][number];
const CHANGED = ['stock.overview' as const];

/** Stock and recipe costing (D-62): what is in the kitchen, what each dish uses, what each dish costs to make. */
export function StockAdmin() {
  const t = useTranslations('admin.stock');
  const errText = useErrorText();
  const q = useStaffQuery('stock.overview');
  const [tab, setTab] = useState<'stock' | 'recipes'>('stock');
  const [edit, setEdit] = useState<Partial<Item> | null>(null);
  const [move, setMove] = useState<Item | null>(null);
  const [recipe, setRecipe] = useState<Dish | null>(null);
  const [extra, setExtra] = useState<Extra | null>(null);
  if (q.isPending) return <SkeletonList />;
  if (!q.data) return <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />;
  const d = q.data;
  const low = d.items.filter((i) => i.low);
  return (
    <>
      <PageHeader title={t('title')} hint={t('hint')}>
        <Button icon={Plus} onClick={() => setEdit({ unit: 'g' })}>
          {t('newItem')}
        </Button>
      </PageHeader>
      {low.length ? <p className="mb-4 rounded-xl bg-s-alert-soft px-4 py-3 font-semibold text-s-alert">{t('lowNow', { names: low.map((i) => i.nameEn).join(', ') })}</p> : null}
      <Segmented
        className="mb-4"
        label={t('title')}
        value={tab}
        onChange={(v) => setTab(v as 'stock' | 'recipes')}
        options={[
          { value: 'stock', label: t('tabStock') },
          { value: 'recipes', label: t('tabRecipes') },
        ]}
      />
      {tab === 'stock' ? (
        <StockTable d={d} onEdit={setEdit} onMove={setMove} />
      ) : (
        <>
          <Recipes d={d} onOpen={setRecipe} />
          <Extras d={d} onOpen={setExtra} />
        </>
      )}
      {extra ? <ExtraDialog extra={extra} d={d} onClose={() => setExtra(null)} /> : null}
      {edit ? <ItemDialog item={edit} onClose={() => setEdit(null)} /> : null}
      {move ? <MoveDialog item={move} onClose={() => setMove(null)} /> : null}
      {recipe ? <RecipeDialog dish={recipe} d={d} onClose={() => setRecipe(null)} /> : null}
    </>
  );
}

const qty = (n: number, unit: string, t: (k: string, v?: Record<string, string | number>) => string) => t(`units.${unit}`, { n: n.toLocaleString('en-PK') });

function StockTable({ d, onEdit, onMove }: { d: Data; onEdit: (i: Item) => void; onMove: (i: Item) => void }) {
  const money = useMoney();
  const t = useTranslations('admin.stock');
  const locale = useLocale();
  if (!d.items.length) return <EmptyState icon={Boxes} title={t('empty')} hint={t('emptyHint')} />;
  return (
    <Table head={[t('name'), t('onHand'), t('lowAt'), t('cost'), '']}>
      {d.items.map((i) => (
        <tr key={i.id}>
          <Td className="font-medium">{pick(locale, i.nameEn, i.nameUr)}</Td>
          <Td className={cn('tnum', i.low && 'font-bold text-s-alert')}>
            {qty(i.onHand, i.unit, t as never)}
            {i.low ? (
              <Pill tone="alert" className="ms-2">
                {t('low')}
              </Pill>
            ) : null}
          </Td>
          <Td className="tnum">{i.lowAt ? qty(i.lowAt, i.unit, t as never) : '—'}</Td>
          <Td className="tnum">{t(`per.${i.unit}`, { price: money(i.costPer1000Paisa) })}</Td>
          <Td>
            <span className="flex justify-end gap-1">
              <Button size="sm" variant="secondary" icon={PackagePlus} onClick={() => onMove(i)}>
                {t('move')}
              </Button>
              <IconButton label={`${t('edit')}: ${i.nameEn}`} icon={Pencil} onClick={() => onEdit(i)} />
            </span>
          </Td>
        </tr>
      ))}
    </Table>
  );
}

function Recipes({ d, onOpen }: { d: Data; onOpen: (x: Dish) => void }) {
  const money = useMoney();
  const t = useTranslations('admin.stock');
  const locale = useLocale();
  if (!d.dishes.length) return <EmptyState icon={Boxes} title={t('noMenu')} />;
  return (
    <Table head={[t('dish'), t('price'), t('dishCost'), t('foodCost'), '']}>
      {d.dishes.map((x) => {
        const bps = x.costPaisa === null ? null : foodCostBps(x.costPaisa, x.pricePaisa);
        return (
          <tr key={x.id}>
            <Td className="font-medium">{pick(locale, x.nameEn, x.nameUr)}</Td>
            <Td className="tnum">{money(x.pricePaisa)}</Td>
            <Td className="tnum">{x.costPaisa === null ? <span className="text-muted">{t('noRecipe')}</span> : money(x.costPaisa)}</Td>
            <Td className={cn('tnum', bps !== null && bps > 3500 && 'font-bold text-s-alert')}>{bps === null ? '—' : `${(bps / 100).toFixed(1)}%`}</Td>
            <Td>
              <Button size="sm" variant="secondary" onClick={() => onOpen(x)}>
                {t('editRecipe')}
              </Button>
            </Td>
          </tr>
        );
      })}
    </Table>
  );
}

function ItemDialog({ item, onClose }: { item: Partial<Item>; onClose: () => void }) {
  const t = useTranslations('admin.stock');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const save = useStaffCommand('stock.saveItem', { invalidate: CHANGED });
  const archive = useStaffCommand('stock.archiveItem', { invalidate: CHANGED });
  const [ask, setAsk] = useState(false);
  const [f, setF] = useState({ nameEn: item.nameEn ?? '', nameUr: item.nameUr ?? '', unit: (item.unit ?? 'g') as StockUnit, cost: (item.costPer1000Paisa ?? null) as number | null, lowAt: item.lowAt ? String(item.lowAt) : '' });
  const fail = (e: unknown) => toast(errText(e), 'error');
  return (
    <Modal
      open
      onOpenChange={(x) => !x && onClose()}
      title={item.id ? t('edit') : t('newItem')}
      footer={
        <>
          {item.id ? (
            <Button variant="quietDanger" icon={Trash2} className="me-auto" onClick={() => setAsk(true)}>
              {t('archive')}
            </Button>
          ) : null}
          <Button
            busy={save.isPending}
            disabled={!f.nameEn.trim()}
            onClick={() => save.mutate({ id: item.id, nameEn: f.nameEn.trim(), nameUr: f.nameUr.trim() || null, unit: f.unit, costPer1000Paisa: f.cost ?? 0, lowAt: f.lowAt === '' ? 0 : Number(f.lowAt) }, { onSuccess: onClose, onError: fail })}
          >
            {tc('save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t('nameEn')} value={f.nameEn} maxLength={120} onChange={(e) => setF({ ...f, nameEn: e.target.value })} />
        <TextField label={t('nameUr')} dir="rtl" lang="ur" value={f.nameUr} maxLength={120} onChange={(e) => setF({ ...f, nameUr: e.target.value })} />
        <Field label={t('unit')}>
          {(p) => (
            <Select {...p} value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value as StockUnit })}>
              {STOCK_UNIT_KEYS.map((u) => (
                <option key={u} value={u}>
                  {t(`unitName.${u}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <MoneyField label={t(`costLabel.${f.unit}`)} hint={t('costHint')} value={f.cost} onValue={(cost) => setF({ ...f, cost })} />
        <TextField label={t('lowAtLabel')} hint={t('lowAtHint')} inputMode="numeric" value={f.lowAt} onChange={(e) => setF({ ...f, lowAt: e.target.value.replace(/\D/g, '').slice(0, 9) })} />
      </div>
      <ConfirmDialog open={ask} onOpenChange={setAsk} title={t('archive')} body={t('archiveBody')} confirmLabel={t('archive')} danger busy={archive.isPending} onConfirm={() => archive.mutateAsync({ id: item.id! }).then(onClose, fail)} />
    </Modal>
  );
}

function MoveDialog({ item, onClose }: { item: Item; onClose: () => void }) {
  const t = useTranslations('admin.stock');
  const tc = useTranslations('common');
  const locale = useLocale();
  const errText = useErrorText();
  const move = useStaffCommand('stock.move', { invalidate: CHANGED });
  const [kind, setKind] = useState<'receive' | 'waste' | 'count'>('receive');
  const [amount, setAmount] = useState('');
  const [paid, setPaid] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const n = Number(amount || 0);
  return (
    <Modal
      open
      onOpenChange={(x) => !x && onClose()}
      title={pick(locale, item.nameEn, item.nameUr)}
      hint={t('onHandNow', { qty: qty(item.onHand, item.unit, t as never) })}
      footer={
        <Button busy={move.isPending} disabled={amount === '' || (kind !== 'count' && n <= 0)} onClick={() => move.mutate({ stockItemId: item.id, kind, quantity: n, paidPaisa: kind === 'receive' ? paid : null, note: note.trim() || null }, { onSuccess: () => (toast(tc('saved')), onClose()), onError: (e) => toast(errText(e), 'error') })}>
          {tc('save')}
        </Button>
      }
    >
      <div className="space-y-4">
        <Segmented
          label={t('move')}
          value={kind}
          onChange={(v) => setKind(v as typeof kind)}
          options={[
            { value: 'receive', label: t('kind.receive') },
            { value: 'waste', label: t('kind.waste') },
            { value: 'count', label: t('kind.count') },
          ]}
        />
        <TextField label={t(`amount.${kind}`, { unit: t(`unitShort.${item.unit}`) })} inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, '').slice(0, 9))} />
        {kind === 'receive' ? <MoneyField label={t('paid')} hint={t('paidHint')} value={paid} onValue={setPaid} /> : null}
        <TextField label={t('note')} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
      </div>
    </Modal>
  );
}

function RecipeDialog({ dish, d, onClose }: { dish: Dish; d: Data; onClose: () => void }) {
  const t = useTranslations('admin.stock');
  const tc = useTranslations('common');
  const locale = useLocale();
  const errText = useErrorText();
  const save = useStaffCommand('stock.saveRecipe', { invalidate: CHANGED });
  const [lines, setLines] = useState(d.recipes.filter((r) => r.menuItemId === dish.id).map((r) => ({ variantId: r.variantId, stockItemId: r.stockItemId, quantity: String(r.quantity) })));
  const unit = (id: string) => d.items.find((i) => i.id === id)?.unit ?? 'g';
  const valid = lines.every((l) => l.stockItemId && Number(l.quantity) > 0);
  return (
    <Modal
      open
      onOpenChange={(x) => !x && onClose()}
      title={t('recipeFor', { dish: pick(locale, dish.nameEn, dish.nameUr) })}
      hint={t('recipeHint')}
      className="max-w-2xl"
      footer={
        <Button busy={save.isPending} disabled={!valid} onClick={() => save.mutate({ menuItemId: dish.id, lines: lines.map((l) => ({ variantId: l.variantId, stockItemId: l.stockItemId, quantity: Number(l.quantity) })) }, { onSuccess: onClose, onError: (e) => toast(errText(e), 'error') })}>
          {tc('save')}
        </Button>
      }
    >
      {!d.items.length ? <p className="text-muted">{t('needItems')}</p> : null}
      <div className="space-y-2">
        {lines.map((l, n) => (
          <Card key={n} className="flex flex-wrap items-end gap-2 p-3">
            <Field label={t('ingredient')} className="min-w-40 flex-1">
              {(p) => (
                <Select {...p} value={l.stockItemId} onChange={(e) => setLines(lines.map((x, i) => (i === n ? { ...x, stockItemId: e.target.value } : x)))}>
                  <option value="">—</option>
                  {d.items.map((i) => (
                    <option key={i.id} value={i.id}>
                      {pick(locale, i.nameEn, i.nameUr)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <TextField className="w-32" label={t('qtyIn', { unit: t(`unitShort.${unit(l.stockItemId)}`) })} inputMode="numeric" value={l.quantity} onChange={(e) => setLines(lines.map((x, i) => (i === n ? { ...x, quantity: e.target.value.replace(/\D/g, '').slice(0, 7) } : x)))} />
            {dish.variants.length ? (
              <Field label={t('size')} className="w-40">
                {(p) => (
                  <Select {...p} value={l.variantId ?? ''} onChange={(e) => setLines(lines.map((x, i) => (i === n ? { ...x, variantId: e.target.value || null } : x)))}>
                    <option value="">{t('allSizes')}</option>
                    {dish.variants.map((v) => (
                      <option key={v.id} value={v.id}>
                        {pick(locale, v.nameEn, v.nameUr)}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            ) : null}
            <IconButton label={tc('remove')} icon={X} onClick={() => setLines(lines.filter((_, i) => i !== n))} />
          </Card>
        ))}
        <Button size="sm" variant="secondary" icon={Plus} className="min-h-11" disabled={!d.items.length} onClick={() => setLines([...lines, { variantId: null, stockItemId: '', quantity: '' }])}>
          {t('addLine')}
        </Button>
      </div>
    </Modal>
  );
}

/** Extras that use ingredients (D-65), such as extra cheese: what one portion of the extra uses. */
function Extras({ d, onOpen }: { d: Data; onOpen: (x: Extra) => void }) {
  const t = useTranslations('admin.stock');
  const locale = useLocale();
  if (!d.extras.length) return null;
  return (
    <section className="mt-6">
      <h2 className="mb-1 text-lg font-bold">{t('extrasTitle')}</h2>
      <p className="mb-3 text-sm text-muted">{t('extrasHint')}</p>
      <div className="flex flex-wrap gap-2">
        {d.extras.map((x) => {
          const n = d.optionRecipes.filter((r) => r.modifierOptionId === x.id).length;
          return (
            <button key={x.id} type="button" onClick={() => onOpen(x)} className={cn('press min-h-11 rounded-full border px-4 text-sm font-medium', n ? 'border-brand bg-brand-soft' : 'border-line-strong')}>
              {pick(locale, x.nameEn, x.nameUr)} <span className="text-muted">· {pick(locale, x.groupEn, x.groupUr)}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

function ExtraDialog({ extra, d, onClose }: { extra: Extra; d: Data; onClose: () => void }) {
  const t = useTranslations('admin.stock');
  const tc = useTranslations('common');
  const locale = useLocale();
  const errText = useErrorText();
  const save = useStaffCommand('stock.saveOptionRecipe', { invalidate: CHANGED });
  const [lines, setLines] = useState(d.optionRecipes.filter((r) => r.modifierOptionId === extra.id).map((r) => ({ stockItemId: r.stockItemId, quantity: String(r.quantity) })));
  const unit = (id: string) => d.items.find((i) => i.id === id)?.unit ?? 'g';
  return (
    <Modal
      open
      onOpenChange={(x) => !x && onClose()}
      title={t('recipeFor', { dish: pick(locale, extra.nameEn, extra.nameUr) })}
      hint={t('extraHint')}
      footer={
        <Button busy={save.isPending} disabled={!lines.every((l) => l.stockItemId && Number(l.quantity) > 0)} onClick={() => save.mutate({ modifierOptionId: extra.id, lines: lines.map((l) => ({ stockItemId: l.stockItemId, quantity: Number(l.quantity) })) }, { onSuccess: onClose, onError: (e) => toast(errText(e), 'error') })}>
          {tc('save')}
        </Button>
      }
    >
      <div className="space-y-2">
        {lines.map((l, n) => (
          <Card key={n} className="flex flex-wrap items-end gap-2 p-3">
            <Field label={t('ingredient')} className="min-w-40 flex-1">
              {(p) => (
                <Select {...p} value={l.stockItemId} onChange={(e) => setLines(lines.map((x, i) => (i === n ? { ...x, stockItemId: e.target.value } : x)))}>
                  <option value="">—</option>
                  {d.items.map((i) => (
                    <option key={i.id} value={i.id}>
                      {pick(locale, i.nameEn, i.nameUr)}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <TextField className="w-32" label={t('qtyIn', { unit: t(`unitShort.${unit(l.stockItemId)}`) })} inputMode="numeric" value={l.quantity} onChange={(e) => setLines(lines.map((x, i) => (i === n ? { ...x, quantity: e.target.value.replace(/\D/g, '').slice(0, 7) } : x)))} />
            <IconButton label={tc('remove')} icon={X} onClick={() => setLines(lines.filter((_, i) => i !== n))} />
          </Card>
        ))}
        <Button size="sm" variant="secondary" icon={Plus} className="min-h-11" disabled={!d.items.length} onClick={() => setLines([...lines, { stockItemId: '', quantity: '' }])}>
          {t('addLine')}
        </Button>
      </div>
    </Modal>
  );
}
