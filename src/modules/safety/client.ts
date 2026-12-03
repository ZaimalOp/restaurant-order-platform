/** Food safety (D-78). Safe in the browser. */
export const UNIT_KINDS = ['fridge', 'freezer', 'hot'] as const;
export type UnitKind = (typeof UNIT_KINDS)[number];

/** Safe readings in tenths of a degree: fridges 0–5 °C, freezers −18 °C or colder, hot holding 63 °C or hotter. */
export function tempOk(kind: UnitKind, tenths: number): boolean {
  if (kind === 'fridge') return tenths >= 0 && tenths <= 50;
  if (kind === 'freezer') return tenths <= -180;
  return tenths >= 630;
}

export const CHECK_SLOTS = ['opening', 'closing'] as const;
export type CheckSlot = (typeof CHECK_SLOTS)[number];

export interface CheckItem {
  key: string;
  en: string;
  ur: string;
}

/** The starting checklists, from Punjab Food Authority basics. The restaurant can change every line. */
export const DEFAULT_CHECKLISTS: Record<CheckSlot, { en: string; ur: string; items: CheckItem[] }> = {
  opening: {
    en: 'Opening checks',
    ur: 'کھلنے کی جانچ',
    items: [
      { key: 'handwash', en: 'Hand-wash station has soap, water and paper towels', ur: 'ہاتھ دھونے کی جگہ پر صابن، پانی اور ٹشو موجود ہیں' },
      { key: 'uniform', en: 'Staff in clean uniform, hair covered, nails short', ur: 'عملہ صاف وردی میں، بال ڈھکے، ناخن کٹے ہوئے' },
      { key: 'health', en: 'Nobody working with food is ill (fever, vomiting, diarrhoea, open wounds)', ur: 'کھانے پر کام کرنے والا کوئی بیمار نہیں (بخار، الٹی، اسہال، کھلے زخم)' },
      { key: 'surfaces', en: 'Counters, cutting boards and knives cleaned and sanitised', ur: 'کاؤنٹر، کٹنگ بورڈ اور چھریاں صاف اور جراثیم سے پاک' },
      { key: 'pests', en: 'No signs of pests (rats, cockroaches, flies); fly screens closed', ur: 'کیڑوں کا کوئی نشان نہیں (چوہے، لال بیگ، مکھیاں)؛ جالیاں بند' },
      { key: 'storage', en: 'Raw meat stored below cooked and ready food; everything covered', ur: 'کچا گوشت پکے کھانے کے نیچے رکھا؛ سب ڈھکا ہوا' },
      { key: 'water', en: 'Drinking water is filtered or boiled', ur: 'پینے کا پانی فلٹر شدہ یا ابلا ہوا ہے' },
      { key: 'dates', en: 'Nothing past its use-by date', ur: 'کوئی چیز میعاد سے باہر نہیں' },
    ],
  },
  closing: {
    en: 'Closing checks',
    ur: 'بند کرنے کی جانچ',
    items: [
      { key: 'leftovers', en: 'Leftover food covered, labelled with the date and refrigerated', ur: 'بچا کھانا ڈھک کر، تاریخ لکھ کر فریج میں رکھا' },
      { key: 'oil', en: 'Frying oil checked; dark or smoking oil thrown away, not reused', ur: 'تلنے کا تیل دیکھا؛ کالا یا دھواں دینے والا تیل پھینک دیا، دوبارہ استعمال نہیں' },
      { key: 'floors', en: 'Floors, drains and grease trap cleaned', ur: 'فرش، نالیاں اور گریس ٹریپ صاف' },
      { key: 'boards', en: 'Cutting boards, knives and utensils washed and sanitised', ur: 'کٹنگ بورڈ، چھریاں اور برتن دھو کر جراثیم سے پاک' },
      { key: 'waste', en: 'Bins emptied and garbage taken out', ur: 'کوڑے دان خالی اور کچرا باہر' },
      { key: 'gas', en: 'Gas burners and cylinders switched off', ur: 'گیس کے چولہے اور سلنڈر بند' },
    ],
  },
};

export const DEFAULT_UNITS: { name: string; kind: UnitKind }[] = [
  { name: 'Main fridge', kind: 'fridge' },
  { name: 'Freezer', kind: 'freezer' },
];

/** "4.5" or "-18" → tenths of a degree, or null. */
export function parseTemp(text: string): number | null {
  const t = text.trim().replace(',', '.').replace('−', '-');
  if (!/^-?\d{1,3}(\.\d)?$/.test(t)) return null;
  return Math.round(Number(t) * 10);
}
