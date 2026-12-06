import { ingredientKey, normalized } from './model.mjs';
import { datePlus, estimateExpiry, places, storageRule } from './shelf.mjs';

export const foodCategories = {
  meat: '肉', fish: '魚', vegetables: '野菜', mushrooms: 'きのこ',
  eggsDairy: '卵・乳製品', soy: '豆腐・大豆', grain: 'ご飯・麺・パン', other: 'その他',
};
export const expenseCategories = { food: '食費', daily: '日用品', dining: '外食', misc: 'その他' };

const favorites = ['egg','onion','carrot','potato','cabbage','chicken','porkTrim','tofu','tomato','daikon',
  'milk','cucumber','broccoli','salmon','shimeji','napa','komatsuna','rice','udon','banana'];

export function categoryFor(item, catalog, categoryMap) {
  const key = item.key || ingredientKey(item.name, catalog);
  return categoryMap.ingredients[key] ?? 'other';
}

export function manualCandidates(catalog, categoryMap, stock, query, category) {
  const token = normalized(query);
  const frequency = new Map();
  stock.forEach(({ key, name }) => {
    const id = key || ingredientKey(name, catalog);
    frequency.set(id, (frequency.get(id) || 0) + 1);
  });
  const priority = new Map(favorites.map((key, index) => [key, favorites.length - index]));
  const entries = Object.entries(catalog).filter(([key, [, label, , aliases]]) =>
    !categoryMap.excluded.includes(key) && (token ? [label, ...aliases].some(name => normalized(name).includes(token)) :
      category === 'favorite' || categoryMap.ingredients[key] === category));
  entries.sort(([a], [b]) => (frequency.get(b) || 0) - (frequency.get(a) || 0) ||
    (priority.get(b) || 0) - (priority.get(a) || 0));
  return entries.slice(0, !token && category === 'favorite' ? 20 : undefined);
}

export function createManualItem({ id, key, name, date, rules }) {
  const rule = key ? storageRule(rules, key, name) : rules.find(row => row.id === 'other');
  return { id, name, key, quantity: 1, grams: null, boughtOn: date, storage: rule.default,
    expiry: estimateExpiry(rule, rule.default, date, date), shelfId: rule.id,
    ...(rule.default === 'frozen' ? { frozenOn: date } : {}) };
}

export function addExpense(state, { id, store, date, amount, category }) {
  if (state.receipts.some(receipt => receipt.id === id)) return state;
  if (!Number.isInteger(amount) || amount < 1 || amount > 9_999_999) throw new Error('金額を1円以上で入力してください。');
  if (datePlus(date, 0) !== date || !date || !Object.hasOwn(expenseCategories, category)) {
    throw new Error('日付と分類を確認してください。');
  }
  return { ...state, receipts: [...state.receipts, { id, store: store.trim(), date, total: amount,
    items: [], food: category === 'food' ? amount : 0, other: category === 'food' ? 0 : amount,
    subtotal: amount, expenseCategory: category }] };
}

export function saveManualBatch(state, entries, batchId) {
  const existing = new Set(state.stock.map(item => item.id));
  const missing = entries.filter(item => !existing.has(item.id));
  const stock = [...state.stock, ...missing.map(({ price, expiryEdited, ...item }) => item)];
  const expenses = new Map();
  for (const { price, boughtOn } of entries) {
    if (price) expenses.set(boughtOn, (expenses.get(boughtOn) || 0) + price);
  }
  let next = { ...state, stock };
  for (const [date, amount] of expenses) {
    next = addExpense(next, { date, amount, id: batchId + ':' + date, store: '食材の手入力', category: 'food' });
  }
  return next;
}

export function stockGroups(items, catalog, categoryMap, today) {
  const urgent = items.filter(item => item.expiry && item.expiry <= today);
  const groups = Object.entries(foodCategories).map(([id, label]) => ({
    label, items: items.filter(item => (!item.expiry || item.expiry > today) && categoryFor(item, catalog, categoryMap) === id),
  }));
  return [{ label: '期限が近い', items: urgent }, ...groups].filter(group => group.items.length);
}

export function editedManualItem(item, fields, { catalog, rules, today }) {
  const name = fields.name.trim();
  const key = fields.key || ingredientKey(name, catalog);
  const rule = key ? storageRule(rules, key, name) : rules.find(row => row.id === 'other');
  const storage = fields.storage;
  const quantity = Number(fields.quantity);
  const grams = fields.grams === '' ? null : Number(fields.grams);
  const price = fields.price === '' ? null : Number(fields.price);
  if (!name || !Object.hasOwn(places, storage)) throw new Error('食材名と保存場所を確認してください。');
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 999 || !(grams == null || grams >= 0) ||
      !(price == null || Number.isInteger(price) && price >= 0) || !fields.date || datePlus(fields.date, 0) !== fields.date) {
    throw new Error('点数・量・値段・日付を確認してください。');
  }
  if (storage === 'frozen' && rule.avoidFreeze) throw new Error('冷凍に不向きな食材です。保存場所を確認してください。');
  const frozenOn = storage === 'frozen' ? (item.frozenOn || today) : undefined;
  return { ...item, name, key, storage, shelfId: rule.id, boughtOn: fields.date,
    quantity, grams, price, frozenOn, expiryEdited: fields.expiryEdited,
    expiry: fields.expiryEdited ? fields.expiry : estimateExpiry(rule, storage, fields.date, frozenOn),
  };
}
