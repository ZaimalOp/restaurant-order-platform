import type { CurrencyCode } from '@/core/money';
import { normalise, searchItems, type SnapItem } from '@/modules/menu/client';
import { chipItems, type Chip } from '../domain/chips';
import {
  describePrice,
  detectScript,
  isDietaryRisk,
  looksLikeInjection,
  type Grounding,
  type Script,
} from '../domain/grounding';
import type { ChatRequest, ChatResult, LLMProvider, ToolCall } from './types';

/** Deterministic assistant: Tier 0 logic and templated phrasing. The whole demo works with it and no API key. */
const T: Record<string, Record<Script, (x?: string) => string>> = {
  refuse: {
    en: () => 'I can only help with our menu. What would you like to eat or drink?',
    ur: () => 'میں صرف مینو کے بارے میں مدد کر سکتا ہوں۔ آپ کیا کھانا یا پینا پسند کریں گے؟',
    roman: () => 'Main sirf menu ke baare mein madad kar sakta hoon. Aap kya khana ya peena pasand karenge?',
  },
  unsure: {
    en: () => "I'm not sure about that. I can call a waiter for you.",
    ur: () => 'مجھے اس کا یقین نہیں۔ میں آپ کے لیے ویٹر کو بلا سکتا ہوں۔',
    roman: () => 'Mujhe is ka yaqeen nahi. Main aap ke liye waiter ko bula sakta hoon.',
  },
  allergy: {
    en: (x) => `${x ?? ''}Please confirm with our staff before you order.`,
    ur: (x) => `${x ?? ''}آرڈر سے پہلے براہِ کرم ہمارے عملے سے تصدیق کر لیں۔`,
    roman: (x) => `${x ?? ''}Order se pehle please hamare staff se confirm kar lein.`,
  },
  show: {
    en: (x) => `Here is what matches${x ? `: ${x}` : ''}.`,
    ur: (x) => `یہ رہا${x ? `: ${x}` : ''}۔`,
    roman: (x) => `Yeh dekhein${x ? `: ${x}` : ''}.`,
  },
  nothing: {
    en: () => 'Nothing on the menu fits all of that. Shall I call a waiter?',
    ur: () => 'مینو میں ایسی کوئی چیز نہیں۔ کیا ویٹر کو بلا دوں؟',
    roman: () => 'Menu mein aisi koi cheez nahi. Kya waiter ko bula doon?',
  },
  picks: {
    en: () => 'These are our favourites.',
    ur: () => 'یہ ہماری پسندیدہ چیزیں ہیں۔',
    roman: () => 'Yeh hamari pasandeeda cheezein hain.',
  },
  price: {
    en: (x) => `${x}.`,
    ur: (x) => `${x}۔`,
    roman: (x) => `${x}.`,
  },
  cart: {
    en: (x) => `Shall I add this? ${x}. Tap to confirm.`,
    ur: (x) => `کیا یہ شامل کر دوں؟ ${x}۔ تصدیق کے لیے ٹیپ کریں۔`,
    roman: (x) => `Kya yeh add kar doon? ${x}. Confirm karne ke liye tap karein.`,
  },
  staff: {
    en: () => 'Shall I call a waiter for you?',
    ur: () => 'کیا ویٹر کو بلا دوں؟',
    roman: () => 'Kya waiter ko bula doon?',
  },
  soldOut: {
    en: (x) => `${x} is sold out right now.`,
    ur: (x) => `${x} ابھی ختم ہو گیا ہے۔`,
    roman: (x) => `${x} abhi khatam ho gaya hai.`,
  },
  hello: {
    en: () => 'Hello! Tell me what you feel like, or pick one of the suggestions.',
    ur: () => 'السلام علیکم! بتائیں کیا کھانے کا دل ہے، یا نیچے سے چنیں۔',
    roman: () => 'Salam! Batayein kya khane ka dil hai, ya neeche se chunein.',
  },
};

const NUMBER: Record<string, number> = {
  ek: 1,
  one: 1,
  a: 1,
  do: 2,
  two: 2,
  teen: 3,
  three: 3,
  char: 4,
  four: 4,
  paanch: 5,
  five: 5,
  ایک: 1,
  دو: 2,
  تین: 3,
  چار: 4,
};
const STOP =
  /\b(is|the|a|an|of|do|you|have|any|what|which|kya|kia|hai|hain|mein|main|mujhe|muje|chahiye|chahye|please|add|want|would|like|i|me|aur|and|ka|ki|ke|ko|kitna|kitne|kitni|price|how|much|with|se|for|give|order|one|two|ek|do|teen|batao|dikhao|show|there|are|it|this|that|yeh|ye|woh|wo|isme|is mein|something|kuch|acha|achi)\b/gi;

function findNamed(g: Grounding, q: string): SnapItem[] {
  const cleaned = normalise(q)
    .replace(STOP, ' ')
    .replace(/\d+/g, ' ')
    .replace(/کیا|ہے|ہیں|میں|مجھے|چاہیے|کتنے|کا|کی|کے/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length < 3) return [];
  const direct = searchItems(g.menu, cleaned, 6);
  if (direct.length) return direct;
  const words = cleaned.split(' ').filter((w) => w.length > 2);
  const seen = new Map<string, SnapItem>();
  for (const w of words)
    for (const i of searchItems(g.menu, w, 4))
      if (normalise(`${i.nameEn} ${i.nameUr ?? ''} ${i.aliases.join(' ')}`).includes(w)) seen.set(i.id, i);
  return [...seen.values()].slice(0, 6);
}

function faqAnswer(g: Grounding, q: string, script: Script): string | null {
  const words = new Set(
    normalise(q)
      .split(' ')
      .filter((w) => w.length > 2),
  );
  let best: { score: number; text: string } | null = null;
  for (const f of g.faq) {
    const target = new Set(normalise(`${f.questionEn} ${f.questionUr ?? ''}`).split(' '));
    const tags = new Set(f.tags.map((t) => normalise(t)));
    let score = 0;
    for (const w of words) score += tags.has(w) ? 3 : target.has(w) ? 1 : 0;
    if (score >= 3 && (!best || score > best.score))
      best = { score, text: script === 'ur' && f.answerUr ? f.answerUr : f.answerEn };
  }
  return best?.text ?? null;
}

const BUDGET =
  /(?:under|below|less than|up ?to|within|max(?:imum)?|se kam|سے کم)\s*(?:rs\.?\s*)?(\d[\d,]{2,5})|(\d[\d,]{2,5})\s*(?:rs|rupees|rupay|rupe|روپے)?\s*(?:tak\b|se kam|ke andar|andar|mein\b|or less|تک|سے کم|کے اندر|میں)/i;
/** Where dishes cost tens and not hundreds: "under £10", "20 dollars or less". */
const SMALL_BUDGET =
  /(?:under|below|less than|up ?to|within|max(?:imum)?|se kam)\s*(?:[£€$]|[a-z]{1,2}\$|aed|qar|sar|rm)?\s*(\d[\d,]{0,5}(?:\.\d{1,2})?)|(\d[\d,]{0,5}(?:\.\d{1,2})?)\s*(?:pounds|quid|euros?|dollars|dirhams|riyals|ringgit)?\s*(?:or less|tak\b|se kam)/i;
/** Food words guests use, and what to look for on the menu. */
const FOODS: [RegExp, string][] = [
  [/chicken|murgh|مرغ|چکن/i, 'chicken'],
  [/\bbeef\b|بیف/i, 'beef'],
  [/\bmutton\b|gosht|مٹن|گوشت/i, 'mutton'],
  [/burger|برگر/i, 'burger'],
  [/sandwich|سینڈوچ/i, 'sandwich'],
  [/pasta|پاستا/i, 'pasta'],
  [/karahi|kadhai|کڑاہی/i, 'karahi'],
  [/biryani|biriyani|chawal|\brice\b|بریانی|چاول/i, 'rice'],
  [/\bchai\b|\bchaye\b|\btea\b|چائے/i, 'chai'],
  [/coffee|کافی/i, 'coffee'],
  [/shake|شیک/i, 'shake'],
  [/juice|جوس/i, 'juice'],
  [/dessert|meetha|sweet|میٹھا/i, 'dessert'],
  [/breakfast|nashta|ناشتہ/i, 'breakfast'],
];

interface Wish {
  maxPaisa: number | null;
  spicy: boolean;
  veg: boolean;
  foods: string[];
}
function readWish(q: string, currency: CurrencyCode): Wish {
  const m = (currency === 'PKR' ? BUDGET : SMALL_BUDGET).exec(q);
  return {
    maxPaisa: m ? Math.round(Number((m[1] ?? m[2]).replace(/,/g, '')) * 100) : null,
    spicy: /spicy|teekh|tikha|mirch|chatpat|تیکھ|مرچ|چٹپٹ/i.test(q),
    veg: /\bveg|sabzi|meatless|سبزی/i.test(q),
    foods: FOODS.filter(([re]) => re.test(q)).map(([, w]) => w),
  };
}
const cheapest = (i: SnapItem): number =>
  i.variants.length ? Math.min(...i.variants.map((v) => v.pricePaisa)) : i.pricePaisa;

function matchWish(g: Grounding, w: Wish): SnapItem[] {
  const category = new Map(g.menu.categories.map((c) => [c.id, c.nameEn]));
  const text = (i: SnapItem) =>
    normalise(
      `${i.nameEn} ${i.nameUr ?? ''} ${i.descriptionEn ?? ''} ${i.aliases.join(' ')} ${category.get(i.categoryId) ?? ''}`,
    );
  return g.menu.items
    .filter((i) => !g.soldOut.has(i.id))
    .filter((i) => w.maxPaisa === null || cheapest(i) <= w.maxPaisa)
    .filter((i) => !w.spicy || (i.spice ?? 0) >= 1)
    .filter((i) => !w.veg || i.veg === true)
    .filter((i) => w.foods.length === 0 || w.foods.some((f) => text(i).includes(f)))
    .sort((a, b) => (w.spicy ? (b.spice ?? 0) - (a.spice ?? 0) : 0) || cheapest(b) - cheapest(a))
    .slice(0, 6);
}

const name = (i: SnapItem, s: Script) => (s === 'ur' && i.nameUr ? i.nameUr : i.nameEn);
let n = 0;
const call = (tool: string, input: unknown): ToolCall => ({ id: `mock_${++n}`, name: tool, input });
const show = (items: SnapItem[]) => call('show_items', { itemIds: items.map((i) => i.id) });
const waiter = (note: string) => call('request_staff', { type: 'call_waiter', note });

export function mockAnswer(
  g: Grounding,
  question: string,
  history: string[] = [],
): { text: string; toolCalls: ToolCall[] } {
  const s = detectScript(question);
  const q = question.toLowerCase();
  const named = findNamed(g, question);
  // "Is it spicy?" refers to whatever was mentioned just before.
  const previous = named.length ? named : history.length ? findNamed(g, history[history.length - 1]) : [];

  if (looksLikeInjection(q)) return { text: T.refuse[s](), toolCalls: [] };
  if (isDietaryRisk(q)) {
    const contains = previous
      .slice(0, 2)
      .map((i) => (i.containsEn ? `${name(i, s)}: ${s === 'ur' && i.containsUr ? i.containsUr : i.containsEn}. ` : ''))
      .join('');
    return {
      text: T.allergy[s](contains),
      toolCalls: [...(previous.length ? [show(previous.slice(0, 2))] : []), waiter(question.slice(0, 100))],
    };
  }
  const faq = faqAnswer(g, question, s);
  if (faq && !named.length) return { text: faq, toolCalls: [] };
  if (/\b(waiter|staff|server|human|bula)\b|ویٹر|عملہ/i.test(q)) return { text: T.staff[s](), toolCalls: [waiter('')] };
  if (/^(hi|hello|hey|salam|assalam|aoa)\b|السلام/i.test(q) && q.length < 30)
    return { text: T.hello[s](), toolCalls: [] };

  // "isme cheese hai?" — answer only from the restaurant's own words.
  const ingredient =
    /(cheese|egg|anda|milk|doodh|cream|onion|pyaz|beef|chicken|sugar|cheeni|butter|makhan|پنیر|انڈہ|دودھ|پیاز|مرغی|چکن)/i.exec(
      q,
    )?.[1];
  const asksContents =
    /(contain|\bin (it|this)\b|is mein|isme|mein .* hai|has .*\?|with .*\?|میں .* ہے|ingredients?|kis cheez)/i.test(q);
  if (asksContents && previous.length) {
    const i = previous[0];
    const own =
      `${i.containsEn ?? ''} ${i.descriptionEn ?? ''} ${i.nameEn} ${i.groups.map((x) => x.options.map((o) => o.nameEn).join(' ')).join(' ')}`.toLowerCase();
    const said =
      s === 'ur'
        ? (i.containsUr ?? i.descriptionUr ?? i.containsEn ?? i.descriptionEn)
        : (i.containsEn ?? i.descriptionEn);
    if (said && (!ingredient || own.includes(ingredient.toLowerCase())))
      return { text: `${name(i, s)}: ${said}`, toolCalls: [show([i])] };
    return { text: T.unsure[s](), toolCalls: [show([i]), waiter(question.slice(0, 100))] };
  }
  if (asksContents && ingredient) return { text: T.unsure[s](), toolCalls: [waiter(question.slice(0, 100))] };

  // "kuch spicy dikhao 900 tak, chicken": several wishes at once, all of them kept.
  const wish = readWish(q, g.currency);
  if (wish.maxPaisa !== null || (wish.foods.length && (wish.spicy || wish.veg))) {
    const items = matchWish(g, wish);
    if (items.length) return { text: T.show[s](), toolCalls: [show(items)] };
    return { text: T.nothing[s](), toolCalls: [waiter('')] };
  }

  // "mujhe do chai chahiye", "add 2 burgers"
  if (
    named.length &&
    g.allowCart &&
    /(add|order|want|chahiye|chahye|lena|give me|i'?ll have|دے دیں|چاہیے|شامل)/i.test(q)
  ) {
    const i = named[0];
    if (g.soldOut.has(i.id)) return { text: T.soldOut[s](name(i, s)), toolCalls: [] };
    const digit = /\b(\d{1,2})\b/.exec(q)?.[1];
    const word = normalise(q)
      .split(' ')
      .find((w) => w in NUMBER && w !== 'a');
    const quantity = Math.min(20, Math.max(1, digit ? Number(digit) : word ? NUMBER[word] : 1));
    const variant =
      i.variants.find((v) => q.includes(v.nameEn.toLowerCase())) ?? i.variants.find((v) => v.isDefault) ?? null;
    const optionIds = i.groups.flatMap((gr) => {
      const asked = gr.options.filter((o) => q.includes(o.nameEn.toLowerCase())).map((o) => o.id);
      const need = Math.max(0, gr.min - asked.length);
      return [
        ...asked,
        ...gr.options
          .filter((o) => !asked.includes(o.id))
          .sort((a, b) => Number(b.isDefault) - Number(a.isDefault))
          .slice(0, need)
          .map((o) => o.id),
      ].slice(0, gr.max);
    });
    return {
      text: T.cart[s](`${quantity} × ${name(i, s)}`),
      toolCalls: [
        call('propose_cart', { lines: [{ itemId: i.id, variantId: variant?.id ?? null, optionIds, quantity }] }),
      ],
    };
  }
  if (named.length && /(price|how much|cost|kitn|rate|قیمت|کتنے)/i.test(q))
    return {
      text: T.price[s](
        named
          .slice(0, 3)
          .map((i) => `${name(i, s)} — ${describePrice(i, g.currency)}`)
          .join(', '),
      ),
      toolCalls: [show(named.slice(0, 3))],
    };

  const chips: [RegExp, Chip][] = [
    [/spicy|teekh|mirch|تیکھ|مرچ/i, 'spicy'],
    [/veg|sabzi|meatless|سبزی/i, 'vegetarian'],
    [/\bnew\b|naya|nayi|نیا|نئی/i, 'new'],
    [/drink|peene|thanda|beverage|مشروب|پینے/i, 'drinks'],
  ];
  for (const [re, chip] of chips) {
    if (!re.test(q) || named.length) continue;
    const items = chipItems(g.menu, chip, g.currency, g.soldOut);
    if (items.length) return { text: T.show[s](), toolCalls: [show(items)] };
  }
  if (named.length) {
    const i = named[0];
    if (named.length === 1) {
      const d = s === 'ur' ? (i.descriptionUr ?? i.descriptionEn) : i.descriptionEn;
      const line = `${name(i, s)} — ${describePrice(i, g.currency)}${d ? `. ${d}` : ''}`;
      return { text: g.soldOut.has(i.id) ? T.soldOut[s](name(i, s)) : T.price[s](line), toolCalls: [show([i])] };
    }
    return { text: T.show[s](), toolCalls: [show(named)] };
  }
  if (
    /recommend|suggest|best|popular|special|favou?rite|famous|mashhoor|behtareen|acha|achi|مشہور|بہترین|اچھا|what should/i.test(
      q,
    )
  ) {
    const items = chipItems(g.menu, 'chef_picks', g.currency, g.soldOut, 5);
    if (items.length) return { text: T.picks[s](), toolCalls: [show(items)] };
  }
  if (faq) return { text: faq, toolCalls: [] };
  if (/(weather|cricket|politic|news|football|movie|math|joke|poem|code|homework|president)/i.test(q))
    return { text: T.refuse[s](), toolCalls: [] };
  return { text: T.unsure[s](), toolCalls: [waiter(question.slice(0, 100))] };
}

const SAMPLE_IMPORT = {
  categories: [
    {
      name: 'Chai & Coffee',
      items: [
        {
          name: 'Doodh Patti',
          name_urdu: 'دودھ پتی',
          description: 'Milk tea, slow brewed',
          price: 220,
          variants: [],
          low_confidence: [],
        },
        { name: 'Karak Chai', name_urdu: 'کڑک چائے', description: null, price: 180, variants: [], low_confidence: [] },
        {
          name: 'Cappuccino',
          name_urdu: null,
          description: null,
          price: null,
          variants: [
            { name: 'Regular', price: 490 },
            { name: 'Large', price: 620 },
          ],
          low_confidence: [],
        },
      ],
    },
    {
      name: 'Burgers',
      items: [
        {
          name: 'Zinger Burger',
          name_urdu: 'زنگر برگر',
          description: 'Crispy chicken thigh, slaw, garlic mayo',
          price: 750,
          variants: [],
          low_confidence: [],
        },
        {
          name: 'Beef Smash Burger',
          name_urdu: null,
          description: 'Double patty, cheddar',
          price: 1150,
          variants: [],
          low_confidence: ['price'],
        },
      ],
    },
    {
      name: 'Desi',
      items: [
        {
          name: 'Chicken Karahi',
          name_urdu: 'چکن کڑاہی',
          description: null,
          price: null,
          variants: [
            { name: 'Half', price: 1450 },
            { name: 'Full', price: 2750 },
          ],
          low_confidence: [],
        },
        {
          name: 'Daal Makhni',
          name_urdu: 'دال مکھنی',
          description: null,
          price: 690,
          variants: [],
          low_confidence: ['name'],
        },
        {
          name: 'Garlic Naan',
          name_urdu: 'لہسن والا نان',
          description: null,
          price: 120,
          variants: [],
          low_confidence: [],
        },
      ],
    },
  ],
};

export const mockLLM: LLMProvider = {
  key: 'mock',
  async chat(req: ChatRequest): Promise<ChatResult> {
    const users = req.messages.filter((m) => m.role === 'user').map((m) => m.content);
    const last = req.messages[req.messages.length - 1];
    if (last.role === 'tool') return { text: '', usage: { inputTokens: 0, outputTokens: 0 } };
    const { text, toolCalls } = mockAnswer(req.grounding, users[users.length - 1] ?? '', users.slice(0, -1));
    return { text, toolCalls, usage: { inputTokens: 0, outputTokens: 0 } };
  },
  async vision(req) {
    // A receipt is read with its own schema (D-69); the mock cannot see the photo, so it says so in the payee.
    // A supplier's bill (D-74): two sample lines for the first two ingredients, clearly a sample.
    if ('lines' in ((req.jsonSchema.properties as Record<string, unknown> | undefined) ?? {}))
      return {
        json: {
          supplier: 'Sample bill (demo AI)',
          billNo: null,
          date: null,
          lines: [
            { itemIndex: 0, description: 'Sample line 1', quantity: 5, unit: 'kg', total: 2500 },
            { itemIndex: 1, description: 'Sample line 2', quantity: 2, unit: 'kg', total: 1200 },
          ],
        },
        usage: { inputTokens: 0, outputTokens: 0 },
      };
    if ('total' in ((req.jsonSchema.properties as Record<string, unknown> | undefined) ?? {}))
      return {
        json: {
          total: 4850,
          date: null,
          payee: 'Sample reading (demo AI)',
          category: 'repairs',
          billNo: null,
          confidence: 'low',
        },
        usage: { inputTokens: 0, outputTokens: 0 },
      };
    return { json: structuredClone(SAMPLE_IMPORT), usage: { inputTokens: 0, outputTokens: 0 } };
  },
  cost: () => 0,
};
