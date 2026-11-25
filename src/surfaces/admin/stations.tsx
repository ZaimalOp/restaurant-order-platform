'use client';

import { ChefHat, Plus } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { Button, ConfirmDialog, EmptyState, ErrorNote, Field, Modal, PageHeader, Pill, Section, Select, SkeletonList, TextField } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, useStaffCommand, useStaffQuery } from '@/core/client/api';
import { pick } from '@/core/i18n';

const CHANGED = ['menu.catalogue' as const, 'menu.preview' as const];

export function StationsAdmin() {
  const t = useTranslations('admin.stations');
  const tc = useTranslations('common');
  const locale = useLocale();
  const errText = useErrorText();
  const q = useStaffQuery('menu.catalogue');
  const save = useStaffCommand('station.save', { invalidate: CHANGED });
  const archive = useStaffCommand('station.archive', { invalidate: CHANGED });
  const route = useStaffCommand('station.route', { invalidate: CHANGED });
  const [edit, setEdit] = useState<{ id?: string; name: string } | null>(null);
  const [remove, setRemove] = useState<{ id: string; name: string } | null>(null);
  const fail = { onError: (e: unknown) => toast(errText(e), 'error') };
  if (q.isPending) return <SkeletonList />;
  if (!q.data) return <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />;
  const c = q.data;
  const stationOf = (key: 'categoryId' | 'itemId', id: string) => c.routes.find((r) => r[key] === id)?.stationId ?? '';
  return (
    <>
      <PageHeader title={t('title')} hint={t('hint')}>
        <Button icon={Plus} onClick={() => setEdit({ name: '' })}>
          {t('add')}
        </Button>
      </PageHeader>
      {c.stations.length === 0 ? <EmptyState icon={ChefHat} title={t('add')} /> : null}
      <div className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {c.stations.map((s) => (
            <div key={s.id} className="rounded-2xl border border-line bg-card p-4">
              <p className="flex items-center justify-between gap-2 text-lg font-bold">
                {s.name}
                {s.isDefault ? <Pill tone="ready">{t('default')}</Pill> : null}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" className="min-h-11" onClick={() => setEdit({ id: s.id, name: s.name })}>
                  {tc('edit')}
                </Button>
                {s.isDefault ? null : (
                  <>
                    <Button size="sm" variant="secondary" className="min-h-11" onClick={() => save.mutate({ id: s.id, name: s.name, isDefault: true }, fail)}>
                      {t('makeDefault')}
                    </Button>
                    <Button size="sm" variant="quietDanger" className="min-h-11" onClick={() => setRemove(s)}>
                      {t('archive')}
                    </Button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
        {c.stations.length > 1 ? (
          <>
            <Section title={t('routing')}>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {c.categories.map((k) => (
                  <Field key={k.id} label={pick(locale, k.nameEn, k.nameUr)}>
                    {(p) => (
                      <Select {...p} value={stationOf('categoryId', k.id)} onChange={(e) => route.mutate({ categoryId: k.id, stationId: e.target.value || null }, fail)}>
                        <option value="">{t('useDefault')}</option>
                        {c.stations.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                ))}
              </div>
            </Section>
            <details className="rounded-2xl border border-line bg-card p-4">
              <summary className="min-h-11 cursor-pointer text-lg font-bold">{t('items')}</summary>
              <div className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {c.items.map((i) => (
                  <Field key={i.id} label={pick(locale, i.nameEn, i.nameUr)}>
                    {(p) => (
                      <Select {...p} value={stationOf('itemId', i.id)} onChange={(e) => route.mutate({ itemId: i.id, stationId: e.target.value || null }, fail)}>
                        <option value="">{t('useCategory')}</option>
                        {c.stations.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                ))}
              </div>
            </details>
          </>
        ) : null}
      </div>
      {edit ? (
        <Modal
          open
          onOpenChange={(o) => !o && setEdit(null)}
          title={edit.id ? tc('edit') : t('add')}
          footer={
            <Button busy={save.isPending} disabled={!edit.name.trim()} onClick={() => save.mutate({ id: edit.id, name: edit.name.trim() }, { onSuccess: () => setEdit(null), ...fail })}>
              {tc('save')}
            </Button>
          }
        >
          <TextField label={t('name')} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
        </Modal>
      ) : null}
      <ConfirmDialog
        open={remove !== null}
        onOpenChange={(o) => !o && setRemove(null)}
        title={`${t('archive')}: ${remove?.name ?? ''}`}
        body={t('archiveBody')}
        confirmLabel={t('archive')}
        danger
        busy={archive.isPending}
        onConfirm={async () => {
          await archive.mutateAsync({ id: remove!.id }).catch((e) => toast(errText(e), 'error'));
          setRemove(null);
        }}
      />
    </>
  );
}
