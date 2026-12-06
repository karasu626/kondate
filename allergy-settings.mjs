import { allergyMatches, tokens } from './model.mjs';

export const requiredAllergens = ['卵','乳','小麦','えび','かに','そば','落花生','くるみ','カシューナッツ'];
export const recommendedAllergens = ['アーモンド','あわび','いか','いくら','オレンジ','キウイフルーツ','牛肉',
  'ごま','さけ','さば','大豆','鶏肉','バナナ','ピスタチオ','豚肉','マカダミアナッツ','もも','やまいも','りんご','ゼラチン'];

export function unmatchedAllergies(allergies, catalog) {
  return allergies.filter(word => allergyMatches([], [{allergies:[word]}], catalog).uncertain.length);
}

export function restrictionsFromForm(fields) {
  const values = (field, chips) => [...new Set([...fields.getAll(chips),...tokens(fields.get(field) ?? '')])];
  return {allergies:values('allergies','allergy-choice'),dislikes:values('dislikes','dislike-choice')};
}

export function restrictionsSummary(people) {
  const lists = people.map(person => [...(person.allergies ?? []),...(person.dislikes ?? [])]).filter(list => list.length);
  if (!lists.length) return '未登録';
  const names = [...new Set(lists.flat())];
  return lists.length+'人・'+names[0]+(names.length>1?' ほか'+(names.length-1):'');
}

export function recipeAllergens(recipe, catalog) {
  return [...new Set(recipe.ingredients.flatMap(({key})=>catalog[key]?.[2] ?? []))].sort();
}
