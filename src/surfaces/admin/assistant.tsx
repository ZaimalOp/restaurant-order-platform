'use client';

import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { Button, ErrorNote, Field, IconButton, Input, Modal, PageHeader, Section, Select, SkeletonList, Textarea, TextField, Toggle } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, useStaffCommand, useStaffQuery, type Json } from '@/core/client/api';
import type { StaffOutput } from '@/core/client/types';
import { pick } from '@/core/i18n';
import { useSettings } from './settings';

type Settings = Json<StaffOutput<'settings.get'>>;
type Faq = Json<StaffOutput<'ai.get'>>['faq'][number];

export function AssistantAdmin() {
  const t = useTranslations('admin.ai');
  const locale = useLocale();
  const errText = useErrorText();
  const settings = useSettings();
  const q = useStaffQuery('ai.get');
  const [edit, setEdit] = useState<Partial<Faq> | null>(null);
  if (settings.isPending || q.isPending) return <SkeletonList />;
  if (!settings.data || !q.data) return <ErrorNote message={errText(settings.error ?? q.error)} onRetry={() => void Promise.all([settings.refetch(), q.refetch()])} />;
  const days = q.data.usage.days;
  return (
    <>
      <PageHeader title={t('title')} hint={t('hint')} />
      <div className="grid items-start gap-5 xl:grid-cols-2">
        <Form key={settings.data.version} settings={settings.data} />
        <div className="space-y-5">
          <Section
            title={t('faq')}
            hint={t('faqHint')}
            action={
              <Button icon={Plus} variant="secondary" onClick={() => setEdit({})}>
                {t('addFaq')}
              </Button>
            }
          >
            <ul className="divide-y divide-line">
              {q.data.faq.map((x) => (
                <li key={x.id} className="flex items-start gap-3 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="font-semibold">{pick(locale, x.questionEn, x.questionUr)}</span>
                    <span className="block text-sm text-muted">{pick(locale, x.answerEn, x.answerUr)}</span>
                  </span>
                  <IconButton label={x.questionEn} icon={Pencil} onClick={() => setEdit(x)} />
                </li>
              ))}
            </ul>
          </Section>
          <Section title={t('usage')}>
            <p>{t('usageLine', { messages: days.reduce((s, d) => s + d.messages, 0), days: days.length, limit: q.data.usage.limits.day })}</p>
          </Section>
        </div>
      </div>
      {edit ? <FaqDialog faq={edit} onClose={() => setEdit(null)} /> : null}
    </>
  );
}

function Form({ settings }: { settings: Settings }) {
  const t = useTranslations('admin.ai');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const [f, setF] = useState(settings.config.ai);
  const save = useStaffCommand('settings.save', { invalidate: ['settings.get'] });
  return (
    <Section title={t('title')}>
      <div className="space-y-4">
        <Toggle label={t('enabled')} checked={f.assistantEnabled} onChange={(assistantEnabled) => setF({ ...f, assistantEnabled })} />
        <Toggle label={t('suggest')} hint={t('suggestHint')} checked={f.allowCartSuggestions} onChange={(allowCartSuggestions) => setF({ ...f, allowCartSuggestions })} />
        <Field label={t('tone')}>
          {(p) => (
            <Select {...p} value={f.tone} onChange={(e) => setF({ ...f, tone: e.target.value as 'friendly' | 'formal' })}>
              <option value="friendly">{t('friendly')}</option>
              <option value="formal">{t('formal')}</option>
            </Select>
          )}
        </Field>
        <TextField label={t('welcomeEn')} value={f.welcomeMessageEn} maxLength={200} onChange={(e) => setF({ ...f, welcomeMessageEn: e.target.value })} />
        <TextField label={t('welcomeUr')} dir="rtl" lang="ur" value={f.welcomeMessageUr} maxLength={200} onChange={(e) => setF({ ...f, welcomeMessageUr: e.target.value })} />
        <Field label={t('limit')}>{(p) => <Input {...p} type="number" min={0} max={500} className="max-w-32" value={f.perVisitMessageLimit} onChange={(e) => setF({ ...f, perVisitMessageLimit: Math.max(0, Math.round(Number(e.target.value))) })} />}</Field>
        <Button busy={save.isPending} onClick={() => save.mutate({ section: 'ai', value: f }, { onSuccess: () => toast(tc('saved')), onError: (e) => toast(errText(e), 'error') })}>
          {tc('save')}
        </Button>
      </div>
    </Section>
  );
}

function FaqDialog({ faq, onClose }: { faq: Partial<Faq>; onClose: () => void }) {
  const t = useTranslations('admin.ai');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const [f, setF] = useState({ questionEn: faq.questionEn ?? '', answerEn: faq.answerEn ?? '', questionUr: faq.questionUr ?? '', answerUr: faq.answerUr ?? '', tags: (faq.tags ?? []).join(', ') });
  const save = useStaffCommand('ai.saveFaq', { invalidate: ['ai.get'] });
  const del = useStaffCommand('ai.deleteFaq', { invalidate: ['ai.get'] });
  const done = { onSuccess: onClose, onError: (e: unknown) => toast(errText(e), 'error') };
  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={faq.id ? tc('edit') : t('addFaq')}
      footer={
        <>
          {faq.id ? (
            <Button variant="quietDanger" icon={Trash2} className="me-auto" busy={del.isPending} onClick={() => del.mutate({ id: faq.id! }, done)}>
              {t('deleteFaq')}
            </Button>
          ) : null}
          <Button
            busy={save.isPending}
            disabled={f.questionEn.trim().length < 3 || !f.answerEn.trim()}
            onClick={() => save.mutate({ id: faq.id, questionEn: f.questionEn.trim(), answerEn: f.answerEn.trim(), questionUr: f.questionUr.trim() || null, answerUr: f.answerUr.trim() || null, tags: f.tags.split(/[,،]/).map((x) => x.trim()).filter(Boolean).slice(0, 12) }, done)}
          >
            {tc('save')}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <TextField label={t('question')} value={f.questionEn} maxLength={200} onChange={(e) => setF({ ...f, questionEn: e.target.value })} />
        <Field label={t('answer')}>{(p) => <Textarea {...p} value={f.answerEn} maxLength={600} onChange={(e) => setF({ ...f, answerEn: e.target.value })} />}</Field>
        <TextField label={t('questionUr')} dir="rtl" lang="ur" value={f.questionUr} maxLength={200} onChange={(e) => setF({ ...f, questionUr: e.target.value })} />
        <Field label={t('answerUr')}>{(p) => <Textarea {...p} dir="rtl" lang="ur" value={f.answerUr} maxLength={600} onChange={(e) => setF({ ...f, answerUr: e.target.value })} />}</Field>
        <TextField label={t('keywords')} hint={t('keywordsHint')} value={f.tags} onChange={(e) => setF({ ...f, tags: e.target.value })} />
      </div>
    </Modal>
  );
}
