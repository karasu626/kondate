import { ingredientKey, normalized } from './model.mjs';

export const places = { cold: '冷蔵', frozen: '冷凍', room: '常温' };

export function storageRule(rows, key, name = '') {
  const query = normalized(name);
  return rows.find(row => query && row.names.some(alias => normalized(alias) === query))
    ?? rows.find(row => query && row.names.some(alias => normalized(alias).length >= 2 &&
      query.includes(normalized(alias))))
    ?? rows.find(row => key && row.keys.includes(key))
    ?? rows.find(row => row.id === 'other');
}

export function datePlus(date, days) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Number.isInteger(days)) return '';
  const instant = new Date(date + 'T12:00:00Z');
  if (Number.isNaN(instant.getTime()) || instant.toISOString().slice(0, 10) !== date) return '';
  instant.setUTCDate(instant.getUTCDate() + days);
  return instant.toISOString().slice(0, 10);
}

export function remainingDays(date, now) {
  if (!datePlus(date, 0) || !datePlus(now, 0)) return null;
  return (Date.parse(date) - Date.parse(now)) / 86_400_000;
}

export function estimateExpiry(rule, storage, boughtOn, frozenOn) {
  return datePlus(storage === 'frozen' ? frozenOn : boughtOn, rule.days[storage]);
}

export function freezeStock(item, rule, now) {
  if (item.storage === 'frozen' || rule.avoidFreeze || (item.expiry && item.expiry < now)) return null;
  return { ...item, storage: 'frozen', frozenOn: now, expiry: estimateExpiry(rule, 'frozen', '', now) };
}

export function printedWeight(printedName, quantity = 1) {
  const match = normalized(printedName).match(/(\d+(?:\.\d+)?)\s*(kg|g)(?![a-z])/i);
  return match ? Number(match[1]) * (match[2].toLowerCase() === 'kg' ? 1000 : 1) * quantity : null;
}

export function receiptIngredientKey(name, catalog) {
  const withoutWeight = normalized(name).replace(/[（(]?\d+(?:\.\d+)?(?:kg|g)[）)]?$/, '');
  return ingredientKey(name, catalog) || ingredientKey(withoutWeight, catalog);
}
