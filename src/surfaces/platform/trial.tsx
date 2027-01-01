'use client';

import { Check, ChefHat, Rocket } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { Button, Card, cn, ErrorNote, PageHeader, TextField } from '@/components/ui';
import { PlaceFields, type Place } from '@/components/region-fields';
import { toast } from '@/components/ui/toast';
import { useErrorText, type Json } from '@/core/client/api';
import type { PlatformOutput } from '@/core/client/types';
import { HOME } from '@/core/region';
import type { StyleKey } from '@/modules/config/client';
import { ImportAdmin } from '../admin/import';
import { FirstStyle } from '../admin/mini-phone';
import { guestUrl, QrImage } from '../admin/tables';
import { StaffProviders } from '../staff/providers';
import { usePlatformCommand, usePlatformQuery } from './api';

type Made = Json<PlatformOutput<'platform.quickTrial'>>;
const DAYS = 14;

/** The pitch closer: the owner leaves the meeting with their own café on their own phone (§20.3). */
export function QuickTrial() {
  const t = useTranslations('platform.trial');
  const errText = useErrorText();
  const [name, setName] = useState('');
  const [place, setPlace] = useState<Place>({ country: HOME.country, timeZone: HOME.timeZone });
  const [style, setStyle] = useState<StyleKey | null>(null);
  const [made, setMade] = useState<Made | null>(null);
  const [live, setLive] = useState(false);
  const create = usePlatformCommand('platform.quickTrial', ['platform.orgs']);
  const step = !made ? 0 : !live ? 1 : 2;
  return (
    <>
      <PageHeader title={t('title')} hint={t('hint')} />
      <ol className="mb-5 flex flex-wrap gap-2">
        {[t('step1'), t('step2'), t('step3')].map((label, n) => (
          <li key={label} aria-current={n === step ? 'step' : undefined} className={cn('flex min-h-11 items-center gap-2 rounded-full border px-4 font-semibold', n === step ? 'border-brand bg-brand-soft text-brand-strong' : n < step ? 'border-line text-s-ready' : 'border-line text-muted')}>
            {n < step ? <Check className="size-4" aria-hidden /> : <span className="tnum">{n + 1}</span>}
            {label}
          </li>
        ))}
      </ol>
      {!made ? (
        <Card className="max-w-3xl p-6">
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate({ name: name.trim(), ...place, days: DAYS, ...(style ? { style } : {}) }, { onSuccess: setMade, onError: (err) => toast(errText(err), 'error') });
            }}
          >
            <TextField label={t('name')} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
            <PlaceFields value={place} onChange={setPlace} />
            <FirstStyle name={name} place={place} value={style} onPick={setStyle} />
            <Button type="submit" size="lg" className="w-full" busy={create.isPending} disabled={!name.trim()}>
              {t('create')}
            </Button>
          </form>
        </Card>
      ) : null}
      {made && !live ? <TheirMenu made={made} onLive={() => setLive(true)} /> : null}
      {made && live ? <TheirPhone made={made} /> : null}
    </>
  );
}

function TheirMenu({ made, onLive }: { made: Made; onLive: () => void }) {
  const t = useTranslations('platform.trial');
  const tw = useTranslations('platform.wizard');
  const errText = useErrorText();
  const ids = { orgId: made.orgId, branchId: made.branchId };
  const system = usePlatformQuery('platform.system');
  const template = usePlatformCommand('platform.menuTemplate');
  const publish = usePlatformCommand('platform.publish', ['platform.branchSetup']);
  const goLive = usePlatformCommand('platform.goLive');
  const [ready, setReady] = useState(false);
  const fail = (e: unknown) => toast(errText(e), 'error');
  return (
    <div className="space-y-5">
      {system.data?.provider === 'mock' ? <ErrorNote message={t('sample')} /> : null}
      <StaffProviders org={made.orgSlug} branch={made.branchSlug} region={made.region}>
        <ImportAdmin onApplied={() => setReady(true)} />
      </StaffProviders>
      <div className="flex flex-wrap gap-3">
        <Button
          variant="secondary"
          busy={template.isPending}
          disabled={template.isSuccess}
          onClick={() =>
            template.mutate(ids, {
              onSuccess: (r) => {
                toast(tw('templateDone', { n: r.items }));
                setReady(true);
              },
              onError: fail,
            })
          }
        >
          {t('template')}
        </Button>
        <Button
          size="lg"
          variant="ready"
          icon={Rocket}
          disabled={!ready}
          busy={publish.isPending || goLive.isPending}
          onClick={async () => {
            try {
              await publish.mutateAsync(ids);
              await goLive.mutateAsync(ids);
              onLive();
            } catch (e) {
              fail(e);
            }
          }}
        >
          {t('live')}
        </Button>
      </div>
    </div>
  );
}

function TheirPhone({ made }: { made: Made }) {
  const t = useTranslations('platform.trial');
  const q = usePlatformQuery('platform.branchSetup', { orgId: made.orgId, branchId: made.branchId });
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_20rem]">
      <Card className="flex flex-col items-center gap-4 p-6 text-center">
        <h2 className="text-2xl font-bold">{t('scan')}</h2>
        {q.data?.firstToken ? <QrImage text={guestUrl(q.data.firstToken)} alt={t('scan')} className="size-[min(60vh,26rem)] rounded-2xl bg-white p-3" /> : null}
        <p className="text-muted">{t('scanHint', { days: DAYS })}</p>
      </Card>
      <div className="space-y-4">
        <Card className="p-4">
          <h3 className="font-bold">{t('owner')}</h3>
          <p className="mb-3 text-sm text-muted">{t('ownerHint')}</p>
          <dl className="space-y-1.5" dir="ltr">
            {(
              [
                [t('code'), made.orgSlug],
                [t('username'), made.owner.username],
                [t('password'), made.owner.password],
              ] as const
            ).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3">
                <dt className="text-muted">{k}</dt>
                <dd className="font-mono font-semibold">{v}</dd>
              </div>
            ))}
          </dl>
        </Card>
        <a href={`/app/${made.orgSlug}/${made.branchSlug}/kitchen`} target="_blank" rel="noopener" className="press flex min-h-14 items-center justify-center gap-2 rounded-xl bg-brand text-lg font-semibold text-on-brand">
          <ChefHat className="size-5" aria-hidden />
          {t('openKitchen')}
        </a>
      </div>
    </div>
  );
}
