import 'server-only';
import { z } from 'zod';

const bool = z
  .string()
  .optional()
  .transform((v) => v === 'true' || v === '1');
const optional = z
  .string()
  .optional()
  .transform((v) => (v ? v : undefined));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  NEXT_PUBLIC_APP_URL: z.url().default('http://localhost:3000'),
  NEXT_PUBLIC_PRODUCT_NAME: z.string().min(1).default('QRServing'),
  NEXT_PUBLIC_CONTACT_WHATSAPP: optional,
  NEXT_PUBLIC_SUPABASE_URL: optional,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: optional,
  SUPABASE_SECRET_KEY: optional,
  DATABASE_URL: z.string().min(1),
  DIRECT_DATABASE_URL: optional,
  // At least 256 bits of randomness as base64 (security audit 2026-12-03); cloud:setup makes 43 characters.
  GUEST_COOKIE_SECRET: z.string().min(32),
  CRON_SECRET: z.string().min(32),
  PLATFORM_ADMIN_EMAILS: z
    .string()
    .default('')
    .transform((v) =>
      v
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    ),
  DEMO_ACCESS_CODE: optional,
  /** Email (D-70): password resets and owner summaries. Without a key, emails are only written to the log. */
  RESEND_API_KEY: optional,
  /** WhatsApp Business Cloud API (D-76): the owner's morning summary on WhatsApp. */
  WHATSAPP_TOKEN: optional,
  WHATSAPP_PHONE_ID: optional,
  WHATSAPP_SUMMARY_TEMPLATE: optional,
  EMAIL_FROM: optional,
  AI_PROVIDER: z.string().default('mock'),
  AI_API_KEY: optional,
  AI_MODEL_CHAT: optional,
  AI_MODEL_VISION: optional,
  AI_MODEL_SPEECH: optional,
  AI_DEFAULT_MONTHLY_MESSAGE_CAP: z.coerce.number().int().nonnegative().default(1000),
  VAPID_PUBLIC_KEY: optional,
  VAPID_PRIVATE_KEY: optional,
  SENTRY_DSN: optional,
  PAYMENT_MOCK_SECRET: optional,
  STAFF_EMAIL_DOMAIN: z.string().default('staff.invalid'),
  LOCAL_STORAGE_DIR: z.string().default('.data/storage'),
  ALLOW_LOCAL_PROVIDERS: bool,
});

export type Env = z.infer<typeof schema> & { usesSupabase: boolean };
let cached: Env | undefined;

/** Validated environment. Throws one readable error that lists every problem. */
export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment:\n${lines.join('\n')}\nSee .env.example.`);
  }
  const e = parsed.data;
  const usesSupabase = Boolean(
    e.NEXT_PUBLIC_SUPABASE_URL && e.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY && e.SUPABASE_SECRET_KEY,
  );
  // Local login and local file storage are for development and rehearsals, never silently for production.
  if (e.NODE_ENV === 'production' && !usesSupabase && !e.ALLOW_LOCAL_PROVIDERS) {
    throw new Error('Production needs Supabase settings. For a local rehearsal set ALLOW_LOCAL_PROVIDERS=true.');
  }
  cached = { ...e, usesSupabase };
  return cached;
}

export function resetEnvForTests(): void {
  cached = undefined;
}
