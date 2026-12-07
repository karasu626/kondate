import { rawFoods } from './raw-foods.mjs';

export const GOALS = { weight: 'ダイエット', pcos: '妊活', strength: '筋力アップ',
  balanced: '健康維持', budget: '節約' };
export const NUTRIENTS = { kcal: ['エネルギー', 'kcal'], protein: ['たんぱく質', 'g'],
  fat: ['脂質', 'g'], carbs: ['炭水化物', 'g'], folate: ['葉酸', 'µg'],
  iron: ['鉄', 'mg'], fiber: ['食物繊維', 'g'], saltEquivalent: ['食塩相当量', 'g'],
  calcium: ['カルシウム', 'mg'] };
export const membersForMenu = people => people.filter(person => person.inMenu !== false);
export const emptyState = () => ({ people: [], stock: [], receipts: [], meals: {} });
export const normalized = value => String(value ?? '').normalize('NFKC').toLowerCase()
  .replace(/[ァ-ヶ]/g, char => String.fromCharCode(char.charCodeAt(0) - 96)).replace(/\s+/g, '');
export const tokens = value => value.split(/[,、，\n]+/).map(word => word.trim()).filter(Boolean);

export function ingredientKey(name, catalog) {
  const token = normalized(name);
  return Object.keys(catalog).find(key => {
    const [, label, , aliases] = catalog[key];
    return [label, ...aliases].some(alias => normalized(alias) === token);
  }) ?? '';
}

const allergyAliases = {
  卵: ['卵', '玉子', 'たまご', '鶏卵', 'egg'],
  乳: ['乳', '乳成分', '乳製品', '牛乳', 'ミルク', 'チーズ', 'バター', 'ヨーグルト', 'milk'],
  小麦: ['小麦', '小麦粉', 'グルテン', 'wheat'],
  大豆: ['大豆', 'だいず', 'soy'],
  ごま: ['ごま', '胡麻', 'sesame'],
  えび: ['えび', '海老', 'エビ', '車海老', 'shrimp'],
  さけ: ['さけ', '鮭', 'サーモン'],
  さば: ['さば', '鯖', 'サバ'],
  魚類: ['魚類', '魚', '魚介類', 'fish'],
  鶏肉: ['鶏肉', '鶏', 'チキン', 'chicken'],
  豚肉: ['豚肉', '豚', 'ポーク', 'pork'],
};
export const allergyOptions = [...Object.keys(allergyAliases), 'かに', 'そば', '落花生',
  'くるみ', 'カシューナッツ', 'アーモンド', 'あわび', 'いか', 'いくら', 'オレンジ',
  'キウイフルーツ', '牛肉', 'バナナ', 'ピスタチオ', 'マカダミアナッツ', 'もも', 'やまいも',
  'りんご', 'ゼラチン'];

function restriction(word, catalog) {
  const query = normalized(word);
  const category = Object.keys(allergyAliases).find(key =>
    allergyAliases[key].some(alias => normalized(alias) === query));
  const absentCategory = allergyOptions.find(key => normalized(key) === query);
  const item = ingredientKey(word, catalog);
  return { category: category ?? absentCategory, item, query };
}

export function allergyMatches(recipes, people, catalog, knownCatalog = catalog) {
  const allergies = people.flatMap(person => person.allergies ?? []).map(word => restriction(word, knownCatalog));
  const unverified = allergies.filter(rule => !rule.category && !rule.item);
  if (unverified.length) return { recipes: [], uncertain: unverified.map(rule => rule.query) };
  return { recipes: recipes.filter(recipe => {
    return !allergies.some(({ category, item }) => recipe.ingredients.some(({ key }) => {
      const [, , groups] = catalog[key] ?? [];
      return !groups || item === key || groups.includes(category) ||
        (category === '魚類' && ['さけ','さば','魚類','えび'].some(group => groups.includes(group)));
    }));
  }), uncertain: [] };
}

const rawSuffix = /\(なま\)$|\(生\)$/;

function foodNames(label,aliases) {
  return [label,...aliases].map(normalized);
}

export function familyIngredientRaw(name,steps,catalogEntry) {
  const label = catalogEntry?.[1] || name;
  const names = foodNames(label,[name,...(catalogEntry?.[3] ?? [])]).filter(Boolean);
  const heat = /加熱|炒め|焼[きくい]|煮[るてた詰込]|蒸[すし]|揚げ|ゆで|茹で|れんじ|おーぶん|火を通|温め/;
  const rawHolding = /加熱せず|加熱しない|火を通さず|そのまま|刺身|生のまま|生卵/;
  const serve = /冷や|さらだ|飲[むん]|注[ぐい]|のせ|載せ|添え|散ら|あえ|和え|挟[むん]|盛[るり]/;
  const sentences = steps.flatMap(step=>String(step).split(/[。！？]/)).filter(Boolean).map(normalized);
  const lastHeat = sentences.findLastIndex(step=>heat.test(step.replace(rawHolding,'')));
  if (/けちゃっぷ|とまと缶|とまと水煮|ゆでだこ|たこ水煮/.test(normalized(label))) return false;
  const uses = sentences.flatMap((step,index)=>{
    const alias = names.find(word=>step.includes(word));
    return alias ? [{step,index,after:step.slice(step.indexOf(alias)+alias.length).split('、')[0]}] : [];
  });
  if (uses.some(({after})=>heat.test(after.replace(rawHolding,'')))) return false;
  if (uses.some(({step,index})=>index>lastHeat && (rawHolding.test(step)||serve.test(step)))) return true;
  return /とまとじゅーす/.test(normalized(label)) && sentences.length>0 && lastHeat<0;
}

export function recipeDislikeMatcher(people, catalog) {
  const preferences = people.map(person => ({
    name: person.name?.trim() || '家族',
    terms: (person.dislikes ?? []).map(normalized).filter(Boolean).map(word=>({
      word:word.replace(rawSuffix,''), raw:rawSuffix.test(word),
    })).filter(term=>term.word),
  })).filter(person => person.terms.length);
  if (!preferences.length) return () => [];
  const cached = new Map();
  function match(key, raw) {
    const cacheKey = key + ':' + raw;
    if (!cached.has(cacheKey)) {
      const [,label,,aliases] = catalog[key] ?? [];
      const names = label ? foodNames(label,aliases) : [];
      const processed = /けちゃっぷ|とまと缶|とまと水煮|ゆでだこ|たこ水煮/.test(normalized(label));
      const rawNames = processed ? [] : names;
      const people = [];
      const rawPeople = [];
      const rawLabels = [];
      for (const person of preferences) {
        if (person.terms.some(term=>!term.raw && names.some(name=>name.includes(term.word)))) people.push(person.name);
        else if (raw && person.terms.some(term=>term.raw && rawNames.some(name=>name.includes(term.word)))) {
          rawPeople.push(person.name);
          rawLabels.push(...person.terms.filter(term=>term.raw && rawNames.some(name=>name.includes(term.word))));
        }
      }
      const rawLabel = rawPeople.length && (rawLabels.every(term=>term.word === 'とまと') ||
        rawNames.some(name=>name.includes('とまとじゅーす'))) ? 'トマト' : typeof rawFoods[key] === 'string' ? rawFoods[key] : label;
      cached.set(cacheKey,people.length || rawPeople.length ? [{
        key,label,people:[...people,...rawPeople],...(rawPeople.length ? {rawPeople,rawLabel} : {}),
      }] : []);
    }
    return cached.get(cacheKey);
  }
  return recipe => {
    const keys = new Map();
    for (const ingredient of recipe.ingredients) {
      keys.set(ingredient.key,keys.get(ingredient.key) || ingredient.raw === true);
    }
    return [...keys].flatMap(([key,raw])=>match(key,raw));
  };
}

export function recipeAllergyWarnings(recipe, people, catalog, knownCatalog = catalog) {
  // Unknown ingredients can block a suggestion without proving a particular allergen is present.
  const knownRecipe = { ...recipe, ingredients:recipe.ingredients.filter(({key}) => catalog[key]?.[2]) };
  return people.flatMap(person => {
    const allergies = person.allergies ?? [];
    if (!allergies.length) return [];
    const personName = person.name?.trim() || '家族';
    const matches = allergies.filter(word => {
      const result = allergyMatches([knownRecipe],[{allergies:[word]}],catalog,knownCatalog);
      return !result.uncertain.length && !result.recipes.length;
    });
    const remaining = allergyMatches([recipe],[{allergies:allergies.filter(word=>!matches.includes(word))}],catalog,knownCatalog);
    const uncertain = Boolean(remaining.uncertain.length) ||
      (knownRecipe.ingredients.length !== recipe.ingredients.length && !remaining.recipes.length);
    return [{ name:personName, matches:[...new Set(matches)], uncertain }].filter(warning=>warning.matches.length||warning.uncertain);
  });
}

export function recipePriority(a, b) {
  return Number(a.recent) - Number(b.recent) || b.soonCount - a.soonCount ||
    b.using.length - a.using.length || b.goalMatches - a.goalMatches ||
    Number(Boolean(a.dislikes?.length)) - Number(Boolean(b.dislikes?.length));
}

export function nutrition(recipe, catalog, master) {
  return Object.fromEntries(Object.keys(NUTRIENTS).map(nutrient => {
    let sum = 0;
    let measured = false;
    for (const { key, grams } of recipe.ingredients) {
      const value = master[catalog[key]?.[0]]?.[nutrient];
      if (recipe.custom && (value == null || grams == null)) continue;
      if (value == null) return [nutrient, null];
      measured = true;
      sum += value * grams / 100;
    }
    return [nutrient, recipe.custom && !measured ? null : sum / recipe.servings];
  }));
}

export const PANTRY_STAPLES = {
  salt: '塩', sugar: '砂糖', soy: 'しょうゆ', miso: 'みそ', vinegar: '酢',
  mirin: 'みりん', sake: '料理酒', oil: '油', sesameoil: 'ごま油', olive: 'オリーブ油',
  pepper: 'こしょう', starch: '片栗粉', flour: '小麦粉', dashi: 'だし', sesame: 'いりごま',
};

const dayMs = 86_400_000;

export function recommendations(recipes, state, catalog, master, today, options = {}) {
  const people = membersForMenu(state.people);
  const safe = allergyMatches(recipes, state.people, catalog, options.knownCatalog);
  const disliked = recipeDislikeMatcher(state.people,catalog);
  const goals = options.goal ? [options.goal] : [...new Set(people.flatMap(person => person.goals ?? []))];
  const staplesToCheck = new Set(state.staplesToCheck ?? []);
  const stockByKey = new Map();
  for (const item of state.stock) {
    const depleted = item.grams != null && item.grams !== '' && Number(item.grams) <= 0;
    if (!(item.quantity > 0) || depleted || (item.expiry && item.expiry < today)) continue;
    const key = Object.hasOwn(catalog, item.key) ? item.key : ingredientKey(item.name, catalog);
    if (!key) continue;
    if (!stockByKey.has(key)) stockByKey.set(key, []);
    stockByKey.get(key).push(item);
  }
  const dayStart = Date.parse(today + 'T00:00:00+09:00');
  const by = new Date(Date.parse(today) + 3 * dayMs).toISOString().slice(0, 10);
  const cookedAt = options.cookedAt ?? {};
  const choices = safe.recipes.flatMap(recipe => {
    const nutrients = nutrition(recipe, catalog, master);
    const goalMatches = goals.filter(goal => goal === 'pcos'
      ? (nutrients.folate ?? 0) >= 40 || (nutrients.fiber ?? 0) >= 3 : recipe.tags.includes(goal)).length;
    if (options.goal && !goalMatches) return [];

    const scale = (people.length || recipe.servings) / recipe.servings;
    const required = new Map();
    const unheated = new Set(recipe.ingredients.filter(item=>item.raw === true).map(item=>item.key));
    for (const { key, grams } of recipe.ingredients) {
      required.set(key, grams == null || required.get(key) === null ? null : (required.get(key) ?? 0) + grams * scale);
    }
    const coverage = [...required].map(([key, grams]) => {
      const assumed = Object.hasOwn(PANTRY_STAPLES, key) && !staplesToCheck.has(key);
      const stores = stockByKey.get(key) ?? [];
      const available = availableAmount(stores, grams);
      const unfrozen = availableAmount(stores.filter(item => item.storage !== 'frozen'), grams);
      const expiry = stores.reduce((earliest, item) =>
        item.expiry && (!earliest || item.expiry < earliest) ? item.expiry : earliest, '');
      return { key, grams, ...(unheated.has(key) ? {raw:true} : {}), assumed, present: stores.length > 0, enough: assumed || available.enough,
        unknownAmount: !assumed && available.unknownAmount,
        thaw: !assumed && available.enough && !unfrozen.enough, expiry,
        soon: !assumed && available.enough && Boolean(expiry && expiry <= by) };
    });
    const missing = coverage.filter(item => !item.enough);
    if (options.inStock && missing.length) return [];
    const timestamp = Date.parse(cookedAt[recipe.id]);
    const recent = timestamp >= dayStart - 7 * dayMs && timestamp < dayStart + dayMs;
    const using = coverage.filter(item => item.present && !item.assumed);
    return [{ ...recipe, nutrients, coverage, missing, using, recent, goalMatches,
      soonCount: using.filter(item => item.soon).length, dislikes:disliked(recipe) }];
  });
  return { recipes: choices.sort((a, b) => recipePriority(a,b) ||
    (a.minutes ?? Infinity) - (b.minutes ?? Infinity)),
    uncertain: safe.uncertain, hasStock: stockByKey.size > 0 };
}

function availableAmount(stores, required) {
  if (required == null) return { enough: stores.length > 0, unknownAmount: stores.length > 0 };
  let known = 0;
  let unknown = false;
  for (const { grams } of stores) {
    if (grams == null || grams === '') unknown = true;
    else known += Number(grams) || 0;
  }
  return { enough: known >= required || unknown, unknownAmount: known < required && unknown };
}

export function suggestedFoodTax(receipt) {
  if (receipt.price_basis !== 'tax_excluded' || !Number.isInteger(receipt.total) || !receipt.items.length) return null;
  let net = 0;
  let taxWeight = 0;
  let foodWeight = 0;
  for (const item of receipt.items) {
    if (!Number.isInteger(item.amount) || ![8, 10].includes(item.tax_rate) ||
        !['food', 'other'].includes(item.category)) return null;
    net += item.amount;
    const weightedAmount = item.amount * item.tax_rate;
    taxWeight += weightedAmount;
    if (item.category === 'food') foodWeight += weightedAmount;
  }
  const extra = receipt.total - net;
  if (extra < 0 || taxWeight <= 0 || foodWeight < 0 || foodWeight > taxWeight ||
      Math.abs(extra - taxWeight / 100) > 2) return null;
  return Math.round(extra * foodWeight / taxWeight);
}

export function validJan(jan) {
  return /^(?:\d{8}|\d{13})$/.test(jan ?? '') &&
    [...jan].reverse().reduce((sum, digit, index) => sum + Number(digit) * (index % 2 ? 3 : 1), 0) % 10 === 0;
}

function receiptAliasKeys(store, printedName, jan) {
  const keys = [];
  if (validJan(jan)) keys.push('jan:' + jan);
  const storeName = normalized(store);
  const label = normalized(printedName);
  if (storeName && label) keys.push('store:' + JSON.stringify([storeName, label]));
  return keys;
}

export function knownReceiptItem(state, store, printedName, jan) {
  const aliases = state.receiptAliases ?? {};
  for (const key of receiptAliasKeys(store, printedName, jan)) {
    if (Object.hasOwn(aliases, key)) return aliases[key];
  }
  return null;
}

export function registerReceipt(state, receipt) {
  if (state.receipts.some(item => item.id === receipt.id)) return state;
  const subtotal = receipt.items.reduce((sum, item) => sum + item.amount, 0);
  const food = receipt.items.filter(item => item.category === 'food').reduce((sum, item) => sum + item.amount, 0)
    + receipt.foodAdjustment;
  const other = receipt.total - food;
  if (!Number.isInteger(food) || food < 0 || other < 0) throw new Error('食費と日用品の配分を見直してください。');
  const stock = receipt.items.filter(item => item.category === 'food' && item.quantity > 0 && item.amount >= 0)
    .map((item, index) => {
      const eggs = item.shelfId === 'egg' ? normalized(item.printedName || item.name).match(/([1-9]\d{0,2})個/) : null;
      return { id: receipt.id + '-' + index, name: item.name, key: item.key,
        quantity: item.quantity, grams: item.grams, expiry: item.expiry,
        ...(item.shelfId === 'egg' ? { eggPack: true, eggsPerPack: eggs ? Number(eggs[1]) : null } : {}),
        ...(item.storage ? { boughtOn: receipt.date, storage: item.storage } : {}),
        ...(item.frozenOn ? { frozenOn: item.frozenOn } : {}),
        ...(item.shelfId ? { shelfId: item.shelfId } : {}) };
    });
  const receiptAliases = { ...state.receiptAliases };
  for (const item of receipt.items) {
    if (item.category !== 'food' || item.amount < 0 || !item.key || (!item.printedName && !item.jan)) continue;
    for (const key of receiptAliasKeys(receipt.store, item.printedName, item.jan)) {
      receiptAliases[key] = { name: item.name, key: item.key };
    }
  }
  return { ...state, stock: [...state.stock, ...stock], receiptAliases,
    receipts: [...state.receipts, { ...receipt, subtotal, food, other }] };
}

export function monthSummary(state, month) {
  const receipts = state.receipts.filter(receipt => receipt.date.startsWith(month + '-'));
  const food = receipts.reduce((sum, receipt) => sum + receipt.food, 0);
  const other = receipts.reduce((sum, receipt) => sum + receipt.other, 0);
  const dining = receipts.filter(receipt => receipt.expenseCategory === 'dining').reduce((sum, receipt) => sum + receipt.total, 0);
  const misc = receipts.filter(receipt => receipt.expenseCategory === 'misc').reduce((sum, receipt) => sum + receipt.total, 0);
  const count = Number(state.meals[month]) || 0;
  return { receipts, food, other, daily: other - dining - misc, dining, misc, total: food + other,
    count, average: count > 0 ? food / count : null };
}

/* MHLW 2025 DRI, adult population reference rows. The iron range shows both menstruation scenarios. */
const adultNeeds = [
  { age: 75, kcal: [[1850,2250,null],[1450,1750,null]], protein: 15, fiber: [20,17], iron: [[6.5],[5.5]] },
  { age: 65, kcal: [[2100,2350,2650],[1650,1850,2050]], protein: 15, fiber: [21,18], iron: [[7],[6]] },
  { age: 50, kcal: [[2250,2650,3000],[1700,1950,2250]], protein: 14, fiber: [22,18], iron: [[7],[6,10.5]] },
  { age: 30, kcal: [[2350,2750,3150],[1750,2050,2350]], protein: 13, fiber: [22,18], iron: [[7.5],[6,10.5]] },
  { age: 18, kcal: [[2250,2600,3000],[1700,1950,2250]], protein: 13, fiber: [20,18], iron: [[7],[6,10]] },
];
export function adultReference(person) {
  const sex = ['male', 'female'].indexOf(person.sex);
  const row = adultNeeds.find(entry => person.age >= entry.age);
  if (sex < 0 || !row) return null;
  const activity = ['low', 'medium', 'high'].indexOf(person.activity);
  return { kcal: row.kcal[sex][activity] ?? null, protein: row.protein, fiber: row.fiber[sex],
    iron: row.iron[sex], folate: 240 };
}

export function delayedReceipt(jobs, workerDelayed, now = Date.now()) {
  return jobs.find(job => ['queued','running'].includes(job.status) &&
    (workerDelayed || now - Date.parse(job.created_at) > 5*60_000));
}
