export const ERROR_STATUS = {
  VALIDATION: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  MODULE_DISABLED: 403,
  ORG_SUSPENDED: 403,
  PLAN_LIMIT: 403,
  LOCKED: 423,
  NOT_FOUND: 404,
  CONFLICT: 409,
  ILLEGAL_TRANSITION: 409,
  PRICE_CHANGED: 409,
  ITEMS_UNAVAILABLE: 409,
  ORDERING_CLOSED: 409,
  VISIT_CLOSED: 409,
  TABLE_BUSY: 409,
  WRONG_CODE: 400,
  BILL_UNPAID: 409,
  ACTIVE_ORDERS: 409,
  COOLDOWN: 409,
  DUPLICATE: 409,
  DEMO_ONLY: 403,
  INVITE_INVALID: 403,
  GUEST_BLOCKED: 403,
  QR_INACTIVE: 404,
  REASON_REQUIRED: 400,
  DISCOUNT_CAP: 403,
  RATE_LIMITED: 429,
  UPLOAD_REJECTED: 400,
  WRONG_PIN: 400,
  MFA_REQUIRED: 401,
  AI_UNAVAILABLE: 503,
  INTERNAL: 500,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;

/** Every expected failure. The browser shows `errors.<code>` from the message files. */
export class AppError extends Error {
  readonly status: number;
  constructor(
    readonly code: ErrorCode,
    message?: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message ?? code);
    this.name = 'AppError';
    this.status = ERROR_STATUS[code];
  }
}

export const notFound = (what = 'Not found') => new AppError('NOT_FOUND', what);
export const forbidden = (why?: string) => new AppError('FORBIDDEN', why);
export const conflict = (why?: string, details?: Record<string, unknown>) => new AppError('CONFLICT', why, details);
export const invalid = (why?: string, details?: Record<string, unknown>) => new AppError('VALIDATION', why, details);

export function isAppError(e: unknown): e is AppError {
  return e instanceof AppError || (typeof e === 'object' && e !== null && (e as { name?: string }).name === 'AppError');
}
