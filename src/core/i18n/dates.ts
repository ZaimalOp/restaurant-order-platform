/** Dates and times as people here write them. Urdu words, Western digits, Lahore time. Safe in the browser. */
const TZ = 'Asia/Karachi';
const tag = (locale: string) => (locale === 'ur' ? 'ur-PK-u-nu-latn' : 'en-GB');

type When = string | number | Date;

export const formatDateTime = (v: When, locale: string, timeZone = TZ): string => new Intl.DateTimeFormat(tag(locale), { dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23', timeZone }).format(new Date(v));
export const formatDate = (v: When, locale: string, timeZone = TZ): string => new Intl.DateTimeFormat(tag(locale), { dateStyle: 'medium', timeZone }).format(new Date(v));
export const formatTime = (v: When, locale: string, timeZone = TZ): string => new Intl.DateTimeFormat(tag(locale), { timeStyle: 'short', hourCycle: 'h23', timeZone }).format(new Date(v));
/** A calendar day such as 2026-11-25, which has no time zone of its own. */
export const formatDay = (day: string, locale: string): string => formatDate(`${day}T00:00:00Z`, locale, 'UTC');
