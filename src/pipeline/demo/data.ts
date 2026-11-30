/** Fictional demo café (§20.1). No real restaurant names, logos or photos. Prices are rupees. */
export type Art = 'cup' | 'glass' | 'plate' | 'burger' | 'bowl' | 'karahi' | 'toast' | 'cake' | 'wrap' | 'egg';

export interface DemoItem {
  key: string;
  en: string;
  ur: string;
  desc: string;
  descUr: string;
  price: number;
  sizes?: [string, string, number][];
  groups?: string[];
  spice?: 0 | 1 | 2 | 3;
  veg?: boolean;
  contains?: string;
  containsUr?: string;
  tags?: ('signature' | 'new' | 'bestseller' | 'chef_pick')[];
  aliases?: string[];
  prep?: number;
  art: [Art, string, string];
  /** Meal deal: what the dishes cost on their own, in rupees (D-58). */
  compareAt?: number;
  /** Use another dish's photo. */
  photo?: string;
}
export interface DemoCategory {
  key: string;
  en: string;
  ur: string;
  station: 'Kitchen' | 'Beverages';
  schedule?: { from: string; to: string };
  items: DemoItem[];
}

export const GROUPS: { key: string; en: string; ur: string; min: number; max: number; required: boolean; options: [string, string, number, boolean?][] }[] = [
  { key: 'sugar', en: 'Sugar', ur: 'چینی', min: 1, max: 1, required: true, options: [['Normal', 'نارمل', 0, true], ['Less sugar', 'کم چینی', 0], ['No sugar', 'بغیر چینی', 0], ['Gur instead', 'گُڑ والی', 30]] },
  { key: 'milk', en: 'Milk', ur: 'دودھ', min: 0, max: 1, required: false, options: [['Full cream', 'فل کریم', 0, true], ['Low fat', 'کم چکنائی', 0], ['Almond milk', 'بادام کا دودھ', 150]] },
  { key: 'extras', en: 'Extras', ur: 'اضافی', min: 0, max: 3, required: false, options: [['Extra cheese', 'اضافی پنیر', 120], ['Fried egg', 'فرائیڈ انڈہ', 90], ['Extra patty', 'اضافی پیٹی', 280], ['Jalapeños', 'ہالاپینیو', 80]] },
  { key: 'spice', en: 'Spice', ur: 'مرچ', min: 1, max: 1, required: true, options: [['Mild', 'کم', 0], ['Medium', 'درمیانی', 0, true], ['Hot', 'تیز', 0]] },
  { key: 'side', en: 'Side', ur: 'ساتھ میں', min: 0, max: 1, required: false, options: [['Fries', 'فرائز', 180], ['Coleslaw', 'کول سلا', 120], ['Side salad', 'سلاد', 150]] },
];

const i = (x: DemoItem): DemoItem => x;
export const MENU: DemoCategory[] = [
  {
    key: 'chai',
    en: 'Chai & Coffee',
    ur: 'چائے اور کافی',
    station: 'Beverages',
    items: [
      i({ key: 'doodh-patti', en: 'Doodh Patti', ur: 'دودھ پتی', desc: 'Tea leaves simmered slowly in full milk.', descUr: 'خالص دودھ میں دھیمی آنچ پر پکی چائے۔', price: 280, groups: ['sugar'], veg: true, contains: 'Milk', containsUr: 'دودھ', tags: ['signature', 'bestseller'], aliases: ['chai', 'chaye', 'tea', 'milk tea'], prep: 6, art: ['cup', '#b9825a', '#f3e4d2'] }),
      i({ key: 'karak', en: 'Karak Chai', ur: 'کڑک چائے', desc: 'Strong and short, with a little cardamom.', descUr: 'تیز اور کڑک، ہلکی الائچی کے ساتھ۔', price: 240, groups: ['sugar'], veg: true, contains: 'Milk', containsUr: 'دودھ', tags: ['bestseller'], aliases: ['karrak', 'chai', 'tea', 'kadak'], prep: 5, art: ['cup', '#9c5f33', '#f6e2c6'] }),
      i({ key: 'kashmiri', en: 'Kashmiri Chai', ur: 'کشمیری چائے', desc: 'Pink tea with crushed pistachio and almond.', descUr: 'گلابی چائے، پستے اور بادام کے ساتھ۔', price: 420, groups: ['sugar'], veg: true, contains: 'Milk, pistachio, almond', containsUr: 'دودھ، پستہ، بادام', tags: ['chef_pick'], aliases: ['gulabi chai', 'pink tea', 'noon chai'], prep: 8, art: ['cup', '#e6a1a9', '#fbe6e8'] }),
      i({ key: 'qehwa', en: 'Peshawari Qehwa', ur: 'پشاوری قہوہ', desc: 'Green tea with lemon and cardamom.', descUr: 'لیموں اور الائچی والا سبز قہوہ۔', price: 220, veg: true, aliases: ['green tea', 'kahwa', 'sabz chai'], prep: 5, art: ['cup', '#9aa84c', '#eef3d8'] }),
      i({ key: 'cappuccino', en: 'Cappuccino', ur: 'کیپوچینو', desc: 'Double shot, steamed milk, thick foam.', descUr: 'ڈبل شاٹ، بھاپ والا دودھ، گاڑھی جھاگ۔', price: 620, sizes: [['Regular', 'ریگولر', 620], ['Large', 'لارج', 760]], groups: ['milk'], veg: true, contains: 'Milk', containsUr: 'دودھ', tags: ['bestseller'], aliases: ['coffee', 'kofee', 'cofee'], prep: 6, art: ['cup', '#7a4a2b', '#f1e6da'] }),
      i({ key: 'latte', en: 'Spanish Latte', ur: 'سپینش لاتے', desc: 'Espresso with milk and condensed milk, hot or iced.', descUr: 'ایسپریسو، دودھ اور کنڈینسڈ ملک، گرم یا ٹھنڈا۔', price: 720, sizes: [['Hot', 'گرم', 720], ['Iced', 'ٹھنڈا', 780]], groups: ['milk'], veg: true, contains: 'Milk', containsUr: 'دودھ', tags: ['new'], aliases: ['coffee', 'iced coffee', 'cold coffee'], prep: 6, art: ['glass', '#a9764c', '#f4e8da'] }),
      i({ key: 'hot-choc', en: 'Hot Chocolate', ur: 'ہاٹ چاکلیٹ', desc: 'Dark chocolate melted into milk.', descUr: 'دودھ میں پگھلی ڈارک چاکلیٹ۔', price: 690, veg: true, contains: 'Milk, soy', containsUr: 'دودھ، سویا', aliases: ['chocolate'], prep: 7, art: ['cup', '#5a3420', '#eadccf'] }),
    ],
  },
  {
    key: 'shakes',
    en: 'Shakes & Juices',
    ur: 'شیک اور جوس',
    station: 'Beverages',
    items: [
      i({ key: 'mango-shake', en: 'Mango Shake', ur: 'آم کا شیک', desc: 'Chaunsa mango, milk, a little ice.', descUr: 'چونسہ آم، دودھ اور تھوڑی برف۔', price: 560, sizes: [['Regular', 'ریگولر', 560], ['Large', 'لارج', 690]], veg: true, contains: 'Milk', containsUr: 'دودھ', tags: ['bestseller'], aliases: ['aam', 'mango', 'aam ka shake'], prep: 5, art: ['glass', '#f0a52b', '#fff0d1'] }),
      i({ key: 'oreo', en: 'Oreo Shake', ur: 'اوریو شیک', desc: 'Vanilla ice cream blended with cookies.', descUr: 'ونیلا آئس کریم اور بسکٹ۔', price: 740, veg: true, contains: 'Milk, wheat, soy', containsUr: 'دودھ، گندم، سویا', aliases: ['cookie shake'], prep: 5, art: ['glass', '#5c5a5f', '#efeef0'] }),
      i({ key: 'strawberry', en: 'Strawberry Shake', ur: 'سٹرابیری شیک', desc: 'Swat strawberries and fresh milk.', descUr: 'سوات کی سٹرابیری اور تازہ دودھ۔', price: 620, veg: true, contains: 'Milk', containsUr: 'دودھ', prep: 5, art: ['glass', '#e0566b', '#fde3e7'] }),
      i({ key: 'lassi', en: 'Meethi Lassi', ur: 'میٹھی لسی', desc: 'Thick yoghurt drink, the Lahori way.', descUr: 'گاڑھی دہی کی لاہوری لسی۔', price: 380, veg: true, contains: 'Milk', containsUr: 'دودھ', tags: ['signature'], aliases: ['lassi', 'lasi', 'yogurt drink'], prep: 4, art: ['glass', '#ece3cd', '#fbf7ec'] }),
      i({ key: 'mint-lemonade', en: 'Mint Lemonade', ur: 'پودینہ لیمونیڈ', desc: 'Lemon, mint, crushed ice.', descUr: 'لیموں، پودینہ اور برف۔', price: 420, veg: true, tags: ['bestseller'], aliases: ['limo pani', 'mint margarita', 'lemonade', 'nimbu pani'], prep: 4, art: ['glass', '#86b84a', '#eef7df'] }),
      i({ key: 'orange', en: 'Fresh Orange Juice', ur: 'تازہ کینو جوس', desc: 'Sargodha kinnow, pressed to order.', descUr: 'سرگودھا کے کینو کا تازہ جوس۔', price: 490, veg: true, aliases: ['kinnow', 'juice', 'malta'], prep: 4, art: ['glass', '#f08a24', '#ffead3'] }),
      i({ key: 'falooda', en: 'Falooda', ur: 'فالودہ', desc: 'Rose syrup, vermicelli, basil seeds, kulfi.', descUr: 'گلاب کا شربت، سویاں، تخم ملنگا اور قلفی۔', price: 580, veg: true, contains: 'Milk, wheat, pistachio', containsUr: 'دودھ، گندم، پستہ', tags: ['new'], aliases: ['faluda'], prep: 7, art: ['glass', '#e58aa4', '#fdeaf0'] }),
    ],
  },
  {
    key: 'breakfast',
    en: 'Breakfast',
    ur: 'ناشتہ',
    station: 'Kitchen',
    schedule: { from: '08:00', to: '13:00' },
    items: [
      i({ key: 'halwa-puri', en: 'Halwa Puri', ur: 'حلوہ پوری', desc: 'Two puris, chana, aloo and suji halwa.', descUr: 'دو پوریاں، چنے، آلو اور سوجی کا حلوہ۔', price: 650, spice: 1, veg: true, contains: 'Wheat', containsUr: 'گندم', tags: ['signature'], aliases: ['puri', 'poori', 'nashta'], prep: 15, art: ['plate', '#e5a54a', '#fdeccb'] }),
      i({ key: 'anda-paratha', en: 'Anda Paratha', ur: 'انڈہ پراٹھا', desc: 'Flaky paratha with a masala omelette.', descUr: 'خستہ پراٹھا اور مسالہ آملیٹ۔', price: 480, spice: 1, contains: 'Wheat, egg, butter', containsUr: 'گندم، انڈہ، مکھن', aliases: ['omelette', 'egg paratha', 'paratha'], prep: 12, art: ['egg', '#e9b34d', '#fff3d6'] }),
      i({ key: 'nihari', en: 'Beef Nihari', ur: 'بیف نہاری', desc: 'Slow-cooked overnight, with ginger and lemon.', descUr: 'رات بھر پکی، ادرک اور لیموں کے ساتھ۔', price: 1250, groups: ['spice'], spice: 2, contains: 'Wheat', containsUr: 'گندم', tags: ['chef_pick'], aliases: ['nehari'], prep: 12, art: ['bowl', '#a34a1f', '#f7dfcf'] }),
      i({ key: 'eggs-toast', en: 'Eggs & Toast', ur: 'انڈے اور ٹوسٹ', desc: 'Two eggs your way, sourdough, butter.', descUr: 'دو انڈے، ٹوسٹ اور مکھن۔', price: 690, contains: 'Egg, wheat, butter', containsUr: 'انڈہ، گندم، مکھن', aliases: ['eggs', 'anda'], prep: 10, art: ['egg', '#f2c14e', '#fff6df'] }),
      i({ key: 'french-toast', en: 'French Toast', ur: 'فرنچ ٹوسٹ', desc: 'Brioche, honey, seasonal fruit.', descUr: 'بریوش، شہد اور موسمی پھل۔', price: 890, veg: true, contains: 'Egg, milk, wheat', containsUr: 'انڈہ، دودھ، گندم', tags: ['new'], prep: 12, art: ['toast', '#c98a3c', '#fbe9cf'] }),
      i({ key: 'chana', en: 'Lahori Chana', ur: 'لاہوری چنے', desc: 'Chickpeas in a dark masala, with naan.', descUr: 'گاڑھے مسالے والے چنے، نان کے ساتھ۔', price: 520, spice: 2, veg: true, contains: 'Wheat', containsUr: 'گندم', aliases: ['chole', 'chanay'], prep: 8, art: ['bowl', '#b4632c', '#f9e2cd'] }),
    ],
  },
  {
    key: 'burgers',
    en: 'Burgers & Sandwiches',
    ur: 'برگر اور سینڈوچ',
    station: 'Kitchen',
    items: [
      i({ key: 'zinger', en: 'Zinger Burger', ur: 'زنگر برگر', desc: 'Crispy chicken thigh, slaw, garlic mayo.', descUr: 'کرسپی چکن، سلا اور گارلک میو۔', price: 890, groups: ['extras', 'side'], spice: 2, contains: 'Wheat, egg, milk', containsUr: 'گندم، انڈہ، دودھ', tags: ['bestseller'], aliases: ['zingar', 'chicken burger', 'crispy burger'], prep: 14, art: ['burger', '#d98b34', '#fff0da'] }),
      i({ key: 'smash', en: 'Beef Smash Burger', ur: 'بیف سمیش برگر', desc: 'Two thin patties, cheddar, pickles.', descUr: 'دو پتلی پیٹیاں، چیڈر اور اچار۔', price: 1190, groups: ['extras', 'side'], contains: 'Wheat, milk, egg', containsUr: 'گندم، دودھ، انڈہ', tags: ['chef_pick'], aliases: ['beef burger', 'cheese burger'], prep: 14, art: ['burger', '#8a4b2a', '#f7e3cf'] }),
      i({ key: 'veg-burger', en: 'Aloo Tikki Burger', ur: 'آلو ٹکی برگر', desc: 'Potato patty, mint chutney, onion.', descUr: 'آلو کی ٹکی، پودینے کی چٹنی، پیاز۔', price: 590, groups: ['extras'], spice: 1, veg: true, contains: 'Wheat', containsUr: 'گندم', aliases: ['veggie burger', 'vegetable burger'], prep: 12, art: ['burger', '#86a447', '#f1f6df'] }),
      i({ key: 'club', en: 'Club Sandwich', ur: 'کلب سینڈوچ', desc: 'Grilled chicken, egg, cheese, three layers.', descUr: 'گرلڈ چکن، انڈہ، پنیر، تین تہیں۔', price: 840, groups: ['side'], contains: 'Wheat, egg, milk', containsUr: 'گندم، انڈہ، دودھ', tags: ['bestseller'], aliases: ['sandwich'], prep: 12, art: ['toast', '#d6a55c', '#fdf1da'] }),
      i({ key: 'chicken-wrap', en: 'Chicken Tikka Wrap', ur: 'چکن تکہ ریپ', desc: 'Tikka chicken, paratha, raita.', descUr: 'تکہ چکن، پراٹھا، رائتہ۔', price: 720, groups: ['spice'], spice: 2, contains: 'Wheat, milk', containsUr: 'گندم، دودھ', aliases: ['roll', 'paratha roll', 'tikka roll'], prep: 11, art: ['wrap', '#cf7a3a', '#fce6d2'] }),
      i({ key: 'zinger-meal', en: 'Zinger Meal Deal', ur: 'زنگر میل ڈیل', desc: 'Zinger Burger, regular Masala Fries and a Mint Lemonade.', descUr: 'زنگر برگر، ریگولر مسالہ فرائز اور پودینہ لیمونیڈ۔', price: 1390, compareAt: 1700, spice: 2, contains: 'Wheat, egg, milk', containsUr: 'گندم، انڈہ، دودھ', tags: ['new'], aliases: ['meal', 'deal', 'combo', 'zinger deal'], prep: 15, art: ['burger', '#d98b34', '#fff0da'], photo: 'zinger' }),
      i({ key: 'fries', en: 'Masala Fries', ur: 'مسالہ فرائز', desc: 'Hand cut, chaat masala.', descUr: 'ہاتھ سے کٹے، چاٹ مسالے کے ساتھ۔', price: 390, sizes: [['Regular', 'ریگولر', 390], ['Loaded', 'لوڈڈ', 640]], spice: 1, veg: true, aliases: ['chips', 'french fries', 'aloo'], prep: 9, art: ['bowl', '#eab040', '#fff3d4'] }),
    ],
  },
  {
    key: 'pasta',
    en: 'Pasta',
    ur: 'پاستا',
    station: 'Kitchen',
    items: [
      i({ key: 'alfredo', en: 'Chicken Alfredo', ur: 'چکن الفریڈو', desc: 'Fettuccine, cream, parmesan, mushrooms.', descUr: 'فیٹوچینی، کریم، پارمیزان، مشروم۔', price: 1290, contains: 'Wheat, milk', containsUr: 'گندم، دودھ', tags: ['bestseller'], aliases: ['white sauce pasta', 'cream pasta'], prep: 18, art: ['bowl', '#e8d7a8', '#fbf6e6'] }),
      i({ key: 'arrabbiata', en: 'Penne Arrabbiata', ur: 'پینے آرابیاٹا', desc: 'Tomato, garlic, red chilli.', descUr: 'ٹماٹر، لہسن، لال مرچ۔', price: 1050, groups: ['spice'], spice: 2, veg: true, contains: 'Wheat', containsUr: 'گندم', aliases: ['red sauce pasta', 'tomato pasta'], prep: 16, art: ['bowl', '#c8402f', '#fbe0db'] }),
      i({ key: 'lasagne', en: 'Beef Lasagne', ur: 'بیف لزانیہ', desc: 'Baked in layers, béchamel, mozzarella.', descUr: 'تہوں میں بیک کیا ہوا، بیشامل اور موزریلا۔', price: 1450, contains: 'Wheat, milk', containsUr: 'گندم، دودھ', tags: ['chef_pick'], aliases: ['lasagna'], prep: 22, art: ['plate', '#b5502f', '#f9e1d8'] }),
      i({ key: 'mac', en: 'Mac & Cheese', ur: 'میک اینڈ چیز', desc: 'Three cheeses, crisp top.', descUr: 'تین طرح کا پنیر، خستہ اوپری تہہ۔', price: 980, veg: true, contains: 'Wheat, milk', containsUr: 'گندم، دودھ', aliases: ['macaroni', 'cheese pasta'], prep: 15, art: ['bowl', '#f0b840', '#fff4d8'] }),
      i({ key: 'tikka-pasta', en: 'Tikka Pasta', ur: 'تکہ پاستا', desc: 'Penne in a creamy tikka sauce.', descUr: 'تکہ کریم ساس میں پینے۔', price: 1190, groups: ['spice'], spice: 2, contains: 'Wheat, milk', containsUr: 'گندم، دودھ', tags: ['new'], aliases: ['desi pasta'], prep: 17, art: ['bowl', '#dd7a3b', '#fde7d6'] }),
    ],
  },
  {
    key: 'desi',
    en: 'Desi',
    ur: 'دیسی کھانے',
    station: 'Kitchen',
    items: [
      i({ key: 'karahi', en: 'Chicken Karahi', ur: 'چکن کڑاہی', desc: 'Tomatoes, green chilli, ginger, cooked to order.', descUr: 'ٹماٹر، ہری مرچ اور ادرک، تازہ پکی ہوئی۔', price: 1650, sizes: [['Half', 'ہاف', 1650], ['Full', 'فل', 3100]], groups: ['spice'], spice: 3, tags: ['signature'], aliases: ['kadhai', 'karhai', 'murgh karahi'], prep: 28, art: ['karahi', '#b23a1e', '#f8ddd3'] }),
      i({ key: 'mutton-karahi', en: 'Mutton Karahi', ur: 'مٹن کڑاہی', desc: 'Namkeen style, black pepper.', descUr: 'نمکین انداز، کالی مرچ کے ساتھ۔', price: 2650, sizes: [['Half', 'ہاف', 2650], ['Full', 'فل', 4950]], groups: ['spice'], spice: 2, tags: ['chef_pick'], aliases: ['gosht karahi', 'namkeen gosht'], prep: 35, art: ['karahi', '#7d3a22', '#f3dcd1'] }),
      i({ key: 'daal', en: 'Daal Makhni', ur: 'دال مکھنی', desc: 'Black lentils, butter, cream.', descUr: 'کالی دال، مکھن، کریم۔', price: 790, spice: 1, veg: true, contains: 'Milk', containsUr: 'دودھ', aliases: ['dal', 'daal', 'lentils'], prep: 14, art: ['bowl', '#6e3f24', '#efe0d4'] }),
      i({ key: 'biryani', en: 'Chicken Biryani', ur: 'چکن بریانی', desc: 'Sella rice, saffron, raita on the side.', descUr: 'سیلا چاول، زعفران، ساتھ رائتہ۔', price: 850, spice: 2, contains: 'Milk', containsUr: 'دودھ', tags: ['bestseller'], aliases: ['biriyani', 'rice', 'chawal'], prep: 12, art: ['plate', '#e0992f', '#fdeccd'] }),
      i({ key: 'tikka', en: 'Seekh Kabab', ur: 'سیخ کباب', desc: 'Four beef skewers from the coals.', descUr: 'کوئلے پر پکے چار بیف کباب۔', price: 980, groups: ['spice'], spice: 2, aliases: ['kebab', 'kabab', 'bbq'], prep: 18, art: ['plate', '#8f4526', '#f5ddd0'] }),
      i({ key: 'paneer', en: 'Palak Paneer', ur: 'پالک پنیر', desc: 'Spinach, fresh cheese, garlic.', descUr: 'پالک، تازہ پنیر، لہسن۔', price: 920, spice: 1, veg: true, contains: 'Milk', containsUr: 'دودھ', aliases: ['saag', 'sabzi', 'spinach'], prep: 14, art: ['bowl', '#4d7a3a', '#e3efdc'] }),
      i({ key: 'naan', en: 'Garlic Naan', ur: 'لہسن والا نان', desc: 'From the tandoor.', descUr: 'تندور سے۔', price: 130, veg: true, contains: 'Wheat, butter', containsUr: 'گندم، مکھن', aliases: ['roti', 'bread', 'nan'], prep: 5, art: ['plate', '#e3c48c', '#fbf3e0'] }),
    ],
  },
  {
    key: 'desserts',
    en: 'Desserts',
    ur: 'میٹھا',
    station: 'Kitchen',
    items: [
      i({ key: 'kheer', en: 'Kheer', ur: 'کھیر', desc: 'Rice pudding set in clay, pistachio.', descUr: 'مٹی کے پیالے میں جمی کھیر، پستہ۔', price: 360, veg: true, contains: 'Milk, pistachio', containsUr: 'دودھ، پستہ', tags: ['signature'], aliases: ['firni', 'rice pudding'], prep: 3, art: ['bowl', '#e9dcc0', '#fbf6ea'] }),
      i({ key: 'gulab-jamun', en: 'Gulab Jamun', ur: 'گلاب جامن', desc: 'Two, warm, with rabri.', descUr: 'دو عدد گرم، ربڑی کے ساتھ۔', price: 390, veg: true, contains: 'Milk, wheat', containsUr: 'دودھ، گندم', tags: ['bestseller'], aliases: ['meetha', 'mithai'], prep: 5, art: ['bowl', '#8c4a25', '#f5e0d1'] }),
      i({ key: 'molten', en: 'Molten Lava Cake', ur: 'مولٹن لاوا کیک', desc: 'Dark chocolate, vanilla ice cream.', descUr: 'ڈارک چاکلیٹ، ونیلا آئس کریم۔', price: 820, veg: true, contains: 'Milk, egg, wheat', containsUr: 'دودھ، انڈہ، گندم', tags: ['chef_pick'], aliases: ['chocolate cake', 'lava cake'], prep: 14, art: ['cake', '#4b2818', '#efe0d7'] }),
      i({ key: 'cheesecake', en: 'Baked Cheesecake', ur: 'بیکڈ چیز کیک', desc: 'Digestive base, berry sauce.', descUr: 'ڈائجسٹو بیس، بیری ساس۔', price: 790, veg: true, contains: 'Milk, egg, wheat', containsUr: 'دودھ، انڈہ، گندم', aliases: ['cheese cake'], prep: 3, art: ['cake', '#e8c97e', '#fdf4df'] }),
      i({ key: 'gajar', en: 'Gajar Ka Halwa', ur: 'گاجر کا حلوہ', desc: 'Red carrots, khoya, almonds.', descUr: 'لال گاجر، کھویا، بادام۔', price: 450, veg: true, contains: 'Milk, almond', containsUr: 'دودھ، بادام', tags: ['new'], aliases: ['carrot halwa', 'halwa'], prep: 5, art: ['bowl', '#d7582a', '#fde1d5'] }),
      i({ key: 'ice-cream', en: 'Kulfa Ice Cream', ur: 'قلفہ آئس کریم', desc: 'Two scoops, cardamom and pistachio.', descUr: 'دو سکوپ، الائچی اور پستہ۔', price: 420, veg: true, contains: 'Milk, pistachio', containsUr: 'دودھ، پستہ', aliases: ['kulfi', 'icecream'], prep: 3, art: ['bowl', '#cfd9a3', '#f4f7e6'] }),
    ],
  },
];

export const FAQ: { q: string; a: string; qUr: string; aUr: string; tags: string[] }[] = [
  { q: 'What are you known for?', a: 'Our doodh patti, chicken karahi and kheer are what guests come back for.', qUr: 'آپ کی خاص چیز کیا ہے؟', aUr: 'ہماری دودھ پتی، چکن کڑاہی اور کھیر لوگ بار بار کھانے آتے ہیں۔', tags: ['special', 'specialty', 'famous', 'signature', 'khaas', 'mashhoor'] },
  { q: 'What are your timings?', a: 'We are open every day from 8 in the morning to 1 at night. Breakfast is served until 1 in the afternoon.', qUr: 'آپ کے اوقات کیا ہیں؟', aUr: 'ہم روزانہ صبح 8 بجے سے رات 1 بجے تک کھلے ہیں۔ ناشتہ دوپہر 1 بجے تک ملتا ہے۔', tags: ['timing', 'timings', 'hours', 'open', 'close', 'waqt', 'time'] },
  { q: 'Is there parking?', a: 'Yes. There is parking in front, and valet in the evening.', qUr: 'پارکنگ ہے؟', aUr: 'جی ہاں۔ سامنے پارکنگ ہے اور شام کو ویلے بھی ہے۔', tags: ['parking', 'park', 'car', 'valet', 'gaari'] },
  { q: 'Do you have family seating?', a: 'Yes. The rooftop at Gulberg is a family area.', qUr: 'فیملی کے لیے جگہ ہے؟', aUr: 'جی ہاں۔ گلبرگ کی چھت فیملی کے لیے ہے۔', tags: ['family', 'seating', 'ladies', 'rooftop', 'baithne'] },
  { q: 'What is the Wi-Fi password?', a: 'Please ask our staff for the Wi-Fi password.', qUr: 'وائی فائی کا پاس ورڈ؟', aUr: 'وائی فائی کا پاس ورڈ ہمارے عملے سے پوچھ لیں۔', tags: ['wifi', 'internet', 'password'] },
  { q: 'Can I pay by card?', a: 'Yes. You can pay by cash, card at the counter, or our payment QR.', qUr: 'کارڈ سے ادائیگی ہو سکتی ہے؟', aUr: 'جی ہاں۔ نقد، کاؤنٹر پر کارڈ، یا ہمارے QR سے ادا کر سکتے ہیں۔', tags: ['card', 'payment', 'pay', 'raast', 'easypaisa', 'jazzcash', 'cash'] },
];

/** "Goes well with" for the demo café (D-58). */
export const PAIRS: Record<string, string[]> = {
  zinger: ['fries', 'mint-lemonade', 'oreo'],
  smash: ['fries', 'strawberry'],
  club: ['fries', 'mint-lemonade'],
  'chicken-wrap': ['fries', 'lassi'],
  karahi: ['naan', 'lassi', 'gulab-jamun'],
  'mutton-karahi': ['naan', 'lassi'],
  biryani: ['mint-lemonade', 'kheer'],
  tikka: ['naan', 'mint-lemonade'],
  nihari: ['naan', 'karak'],
  'halwa-puri': ['karak', 'lassi'],
  alfredo: ['mint-lemonade', 'molten'],
  'tikka-pasta': ['mint-lemonade', 'cheesecake'],
  karak: ['gulab-jamun', 'french-toast'],
  cappuccino: ['molten', 'cheesecake'],
};

/** Timed deals for the demo café: a happy hour, and a late-night one that runs past midnight (D-58). */
export const DEALS: { en: string; ur: string; rateBps: number; days: string[]; from: string | null; to: string | null; categories: string[]; items: string[] }[] = [
  { en: 'Happy hour', ur: 'ہیپی آور', rateBps: 2000, days: [], from: '15:00', to: '18:00', categories: ['shakes'], items: [] },
  { en: 'Late-night chai', ur: 'رات کی چائے', rateBps: 1500, days: [], from: '23:00', to: '02:00', categories: [], items: ['karak', 'doodh-patti', 'kashmiri'] },
];

/** Demo café stock (D-62): ingredient, unit, cost per kg / litre / 1,000 pieces in rupees, on hand, warn at. */
export const STOCK: { key: string; en: string; ur: string; unit: 'g' | 'ml' | 'pc'; cost: number; onHand: number; lowAt: number }[] = [
  { key: 'chicken', en: 'Chicken thigh', ur: 'چکن ران', unit: 'g', cost: 950, onHand: 18_000, lowAt: 4_000 },
  { key: 'beef', en: 'Beef mince', ur: 'بیف قیمہ', unit: 'g', cost: 1_600, onHand: 6_000, lowAt: 1_500 },
  { key: 'bun', en: 'Burger bun', ur: 'برگر بن', unit: 'pc', cost: 35_000, onHand: 90, lowAt: 20 },
  { key: 'potato', en: 'Potatoes', ur: 'آلو', unit: 'g', cost: 120, onHand: 25_000, lowAt: 5_000 },
  { key: 'milk', en: 'Milk', ur: 'دودھ', unit: 'ml', cost: 220, onHand: 40_000, lowAt: 8_000 },
  { key: 'tea', en: 'Tea leaves', ur: 'پتی', unit: 'g', cost: 2_400, onHand: 1_800, lowAt: 400 },
  { key: 'mango', en: 'Mango pulp', ur: 'آم کا گودا', unit: 'ml', cost: 600, onHand: 2_500, lowAt: 2_000 },
  { key: 'rice', en: 'Basmati rice', ur: 'باسمتی چاول', unit: 'g', cost: 420, onHand: 20_000, lowAt: 5_000 },
  { key: 'mutton', en: 'Mutton', ur: 'مٹن', unit: 'g', cost: 2_200, onHand: 7_000, lowAt: 2_000 },
];
/** What one portion uses: dish key → [stock key, quantity]. */
export const RECIPES: Record<string, [string, number][]> = {
  zinger: [['chicken', 160], ['bun', 1]],
  'zinger-meal': [['chicken', 160], ['bun', 1], ['potato', 180]],
  smash: [['beef', 180], ['bun', 1]],
  'veg-burger': [['potato', 140], ['bun', 1]],
  fries: [['potato', 220]],
  'doodh-patti': [['milk', 200], ['tea', 6]],
  karak: [['milk', 150], ['tea', 8]],
  'mango-shake': [['mango', 120], ['milk', 200]],
  biryani: [['rice', 180], ['chicken', 150]],
  karahi: [['chicken', 250]],
  'mutton-karahi': [['mutton', 250]],
};
