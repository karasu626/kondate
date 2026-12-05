export const GOALS = { weight: 'ダイエット', pcos: '妊活', strength: '筋力アップ',
  balanced: '健康維持', budget: '節約' };
export const NUTRIENTS = { kcal: ['エネルギー', 'kcal'], protein: ['たんぱく質', 'g'],
  fat: ['脂質', 'g'], carbs: ['炭水化物', 'g'], folate: ['葉酸', 'µg'],
  iron: ['鉄', 'mg'], fiber: ['食物繊維', 'g'] };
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
  'キウイフルーツ', '牛肉', 'バナナ', 'マカダミアナッツ', 'もも', 'やまいも',
  'りんご', 'ゼラチン'];

function restriction(word, catalog) {
  const query = normalized(word);
  const category = Object.keys(allergyAliases).find(key =>
    allergyAliases[key].some(alias => normalized(alias) === query));
  const absentCategory = allergyOptions.find(key => normalized(key) === query);
  const item = ingredientKey(word, catalog);
  return { category: category ?? absentCategory, item, query };
}

export function allergyMatches(recipes, people, catalog) {
  const allergies = people.flatMap(person => person.allergies ?? []).map(word => restriction(word, catalog));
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

export function nutrition(recipe, catalog, master) {
  return Object.fromEntries(Object.keys(NUTRIENTS).map(nutrient => {
    let sum = 0;
    for (const { key, grams } of recipe.ingredients) {
      const value = master[catalog[key]?.[0]]?.[nutrient];
      if (value == null) return [nutrient, null];
      sum += value * grams / 100;
    }
    return [nutrient, sum / recipe.servings];
  }));
}

export function recommendations(recipes, state, catalog, master, today, options) {
  const people = membersForMenu(state.people);
  const safe = allergyMatches(recipes, state.people, catalog);
  const dislikes = people.flatMap(person => person.dislikes ?? []).map(normalized);
  const profiles = new Set(people.flatMap(person => person.goals ?? []));
  const stock = state.stock.filter(item => item.quantity > 0 && item.grams !== 0 && (!item.expiry || item.expiry >= today));
  const soon = new Date(today + 'T12:00:00Z');
  soon.setUTCDate(soon.getUTCDate() + 3);
  const by = soon.toISOString().slice(0, 10);
  const choices = safe.recipes.flatMap(recipe => {
    if (recipe.ingredients.some(({ key }) => {
      const [, label, , aliases] = catalog[key];
      return dislikes.some(word => [label, ...aliases].some(name => normalized(name).includes(word)));
    })) return [];
    const goals = options.goal ? [options.goal] : [...profiles];
    const nutrients = nutrition(recipe, catalog, master);
    const hasGoal = goal => goal === 'pcos' ? (nutrients.folate ?? 0) >= 40 || (nutrients.fiber ?? 0) >= 3
      : recipe.tags.includes(goal);
    if (options.goal && !hasGoal(options.goal)) return [];
    const scale = (people.length || recipe.servings) / recipe.servings;
    const coverage = recipe.ingredients.map(({ key, grams }) => {
      const stores = stock.filter(item => item.key === key);
      const unfrozen = stores.filter(item => item.storage !== 'frozen');
      return { key, grams: grams * scale, present: stores.length > 0,
        enough: stores.reduce((sum, item) => sum + (Number(item.grams) || 0), 0) >= grams * scale,
        thaw: stores.some(item => item.storage === 'frozen') &&
          unfrozen.reduce((sum, item) => sum + (Number(item.grams) || 0), 0) < grams * scale,
        soon: stores.some(item => item.expiry && item.expiry <= by) };
    });
    if (options.inStock && !coverage.every(item => item.enough)) return [];
    const score = coverage.reduce((sum, item) => sum + (item.enough ? 4 : item.present ? 2 : 0)
      + (item.soon ? 3 : 0), goals.filter(hasGoal).length * 2);
    return [{ ...recipe, nutrients, coverage, score }];
  });
  return { recipes: choices.sort((a, b) => b.score - a.score || a.minutes - b.minutes),
    uncertain: safe.uncertain };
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
  const count = Number(state.meals[month]) || 0;
  return { receipts, food, other, count, average: count > 0 ? food / count : null };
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
