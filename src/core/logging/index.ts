import { sendToSentry } from './sentry';

type Level = 'debug' | 'info' | 'warn' | 'error';
export interface LogFields {
  request_id?: string;
  org_id?: string;
  branch_id?: string;
  [key: string]: unknown;
}

const SECRET = /pass|secret|token|cookie|authorization|pin|api_?key/i;

function clean(value: unknown, key = ''): unknown {
  if (key && SECRET.test(key) && typeof value === 'string') return '[redacted]';
  if (value instanceof Error) {
    return {
      name: value.name,
      message: value.message.slice(0, 600),
      code: (value as { code?: string }).code,
      // A database error hides the useful part one level down.
      cause: value.cause instanceof Error ? { message: value.cause.message, code: (value.cause as { code?: string }).code } : undefined,
      stack: value.stack?.split('\n').slice(0, 6).join('\n'),
    };
  }
  if (typeof value === 'bigint') return value.toString();
  return value;
}

function write(level: Level, msg: string, fields: LogFields = {}): void {
  if (process.env.NODE_ENV === 'test' && level !== 'error' && !process.env.LOG_IN_TESTS) return;
  if (process.env.LOG_SILENT) return;
  const safe = Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, clean(v, k)]));
  const line = JSON.stringify({ t: new Date().toISOString(), level, msg, ...safe });
  if (level === 'error') {
    console.error(line);
    sendToSentry({ message: msg, error: safe.error as never, fields: safe });
  }
  else if (level === 'warn') console.warn(line);
  else process.stdout.write(`${line}\n`);
}

/** Structured JSON logs. Always pass request_id, org_id and branch_id when known. */
export const log = {
  debug: (msg: string, f?: LogFields) => write('debug', msg, f),
  info: (msg: string, f?: LogFields) => write('info', msg, f),
  warn: (msg: string, f?: LogFields) => write('warn', msg, f),
  error: (msg: string, f?: LogFields) => write('error', msg, f),
};
