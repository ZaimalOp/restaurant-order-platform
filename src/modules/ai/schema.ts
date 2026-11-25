import { bigint, boolean, date, index, integer, jsonb, pgTable, primaryKey, text, uuid } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

import { branchId, branchIdNull, createdAt, oneOf, orgId, pk, tenantKey, ts, updatedAt, version } from '@/core/db/columns';

export const aiFaqEntries = pgTable(
  'ai_faq_entries',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchIdNull(),
    questionEn: text('question_en').notNull(),
    answerEn: text('answer_en').notNull(),
    questionUr: text('question_ur'),
    answerUr: text('answer_ur'),
    tags: text('tags').array().notNull().default(sql`'{}'::text[]`),
    active: boolean('active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [tenantKey('ai_faq_entries', t), index('ai_faq_org_idx').on(t.orgId, t.branchId)],
);

export const aiConversations = pgTable(
  'ai_conversations',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    sessionId: uuid('session_id'),
    guestId: uuid('guest_id'),
    deviceHash: text('device_hash').notNull(),
    locale: text('locale').notNull(),
    createdAt: createdAt(),
    expiresAt: ts('expires_at').notNull(),
  },
  (t) => [tenantKey('ai_conversations', t), index('ai_conversations_device_idx').on(t.orgId, t.branchId, t.deviceHash), index('ai_conversations_expiry_idx').on(t.expiresAt)],
);

export const aiMessages = pgTable(
  'ai_messages',
  {
    id: pk(),
    orgId: orgId(),
    conversationId: uuid('conversation_id').notNull(),
    role: text('role').$type<'user' | 'assistant'>().notNull(),
    content: text('content').notNull(),
    toolCalls: jsonb('tool_calls').$type<unknown>(),
    tokensIn: integer('tokens_in').notNull().default(0),
    tokensOut: integer('tokens_out').notNull().default(0),
    tier: text('tier').$type<'chip' | 'cache' | 'llm' | 'fallback'>(),
    createdAt: createdAt(),
  },
  (t) => [tenantKey('ai_messages', t), index('ai_messages_conversation_idx').on(t.orgId, t.conversationId, t.createdAt), oneOf('ai_messages_role_check', t.role, ['user', 'assistant'])],
);

export const aiAnswerCache = pgTable(
  'ai_answer_cache',
  {
    orgId: orgId(),
    branchId: branchId(),
    menuVersionId: uuid('menu_version_id').notNull(),
    locale: text('locale').notNull(),
    questionHash: text('question_hash').notNull(),
    answer: jsonb('answer').$type<unknown>().notNull(),
    hits: integer('hits').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.branchId, t.menuVersionId, t.locale, t.questionHash] })],
);

export const aiUsageDaily = pgTable(
  'ai_usage_daily',
  {
    orgId: orgId(),
    date: date('date', { mode: 'string' }).notNull(),
    messages: integer('messages').notNull().default(0),
    tokensIn: integer('tokens_in').notNull().default(0),
    tokensOut: integer('tokens_out').notNull().default(0),
    costEstimateMicros: bigint('cost_estimate_micros', { mode: 'number' }).notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.orgId, t.date] })],
);

export const aiFeedback = pgTable(
  'ai_feedback',
  {
    id: pk(),
    orgId: orgId(),
    messageId: uuid('message_id').notNull(),
    rating: text('rating').$type<'up' | 'down'>().notNull(),
    reason: text('reason'),
    createdAt: createdAt(),
  },
  (t) => [tenantKey('ai_feedback', t), index('ai_feedback_message_idx').on(t.orgId, t.messageId)],
);

export const menuImportJobs = pgTable(
  'menu_import_jobs',
  {
    id: pk(),
    orgId: orgId(),
    branchId: branchId(),
    status: text('status').$type<'uploaded' | 'extracting' | 'review' | 'applied' | 'failed'>().notNull().default('uploaded'),
    sourcePaths: text('source_paths').array().notNull().default(sql`'{}'::text[]`),
    extracted: jsonb('extracted').$type<unknown>(),
    error: text('error'),
    appliedAt: ts('applied_at'),
    createdBy: uuid('created_by'),
    version: version(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    tenantKey('menu_import_jobs', t),
    index('menu_import_jobs_branch_idx').on(t.orgId, t.branchId, t.createdAt),
    oneOf('menu_import_jobs_status_check', t.status, ['uploaded', 'extracting', 'review', 'applied', 'failed']),
  ],
);
