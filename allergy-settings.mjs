import { rawFoods, extraRawFoods } from './raw-foods.mjs';
import { allergyMatches, membersForMenu, normalized, tokens } from './model.mjs';

export const requiredAllergens = ['卵','乳','小麦','えび','かに','そば','落花生','くるみ','カシューナッツ'];
export const recommendedAllergens = ['アーモンド','あわび','いか','いくら','オレンジ','キウイフルーツ','牛肉',
  'ごま','さけ','さば','大豆','鶏肉','バナナ','ピスタチオ','豚肉','マカダミアナッツ','もも','やまいも','りんご','ゼラチン'];

export const unconfirmedMenuAllergies = people =>
  membersForMenu(people).filter(person=>person.allergiesConfirmed !== true);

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

export const allergyCategories = [
  ['卵・乳', ['卵','乳']],
  ['小麦・そば', ['小麦','そば']],
  ['えび・かに・貝・いか', ['えび','かに','あわび','いか']],
  ['魚・魚卵', ['さけ','さば','いくら','魚類']],
  ['肉', ['牛肉','豚肉','鶏肉','ゼラチン']],
  ['豆・ナッツ・ごま', ['大豆','落花生','くるみ','カシューナッツ','アーモンド','ピスタチオ','マカダミアナッツ','ごま']],
  ['果物', ['オレンジ','キウイフルーツ','バナナ','もも','りんご']],
  ['いも', ['やまいも']],
];

export const allergyChoiceLabel = word => ({ 魚類:'魚類（魚全般）', 落花生:'落花生（ピーナッツ）' })[word] ?? word;

const foodReadings = {
  uncookedRice:'こめ', chicken:'とりむねにく', thigh:'とりももにく', pork:'ぶたももにく',
  salmon:'なまざけ', tuna:'つなみずに', egg:'たまご', tofu:'もめんとうふ', silken:'きぬごしとうふ',
  natto:'なっとう', soybean:'だいずみずに', milk:'ぎゅうにゅう', yogurt:'むとうよーぐると',
  komatsuna:'こまつな', spinach:'ほうれんそう', onion:'たまねぎ', sprouts:'りょくとうもやし',
  daikon:'だいこん', shiitake:'なましいたけ', soy:'こいくちしょうゆ', miso:'こめみそ',
  olive:'おりーぶあぶら', sesameoil:'ごまあぶら', vinegar:'こくもつす', salt:'しお',
  sugar:'じょうはくとう', starch:'かたくりこ', porkTrim:'ぶたこまぎれ', porkBelly:'ぶたばらにく',
  porkLoin:'ぶたろーすにく', beef:'ぎゅううすぎりにく', beefMince:'ぎゅうひきにく',
  porkMince:'ぶたひきにく', chickenMince:'とりひきにく', bonito:'なまかつお', frozenSalmon:'れいとうさけ',
  clam:'あさりみずに', shirasu:'かまあげしらす', fishcake:'さつまあげ', atsuage:'あつあげ',
  aburaage:'あぶらあげ', okara:'なまおから', koya:'こうやどうふ', soyMilk:'むちょうせいとうにゅう',
  chickpea:'ひよこまめみずに', lentil:'れんずまめみずに', edamame:'れいとうむきえだまめ',
  peas:'れいとうぐりーんぴーす', paprika:'あかぱぷりか', napa:'はくさい', scallion:'ながねぎ',
  bok:'ちんげんさい', mizuna:'みずな', bamboo:'たけのこみずに', taro:'さといも', yam:'ながいも',
  corn:'れいとうこーん', shiso:'おおば', kiriboshi:'きりぼしだいこん', hijiki:'かんそうひじき',
  nori:'やきのり', konjac:'いたこんにゃく', harusame:'りょくとうはるさめ', yakisoba:'むしちゅうかめん',
  soba:'ほしそば', bread:'しょくぱん', tomatoCan:'ほーるとまとかん', lemon:'れもんじる',
  butter:'ゆうえんばたー', curry:'かれーこ', douban:'とうばんじゃん', flour:'はくりきこ',
  mirin:'みりんふうちょうみりょう', oil:'さらだあぶら', panko:'かんそうぱんこ', napaPickled:'はくさいのつけもの',
};

export function dislikeChoices(catalog, categoryMap, groups) {
  const byLabel = new Map();
  for (const [id, [, label, , aliases]] of Object.entries(catalog)) {
    const terms = foodReadings[id] ? [...aliases, foodReadings[id]] : aliases;
    const existing = byLabel.get(label);
    if (existing) existing.aliases.push(...terms);
    else {
      const category = categoryMap.ingredients[id] ?? 'other';
      byLabel.set(label,{label,aliases:[...terms],category});
      const raw = rawFoods[id];
      if (raw) {
        const base = raw === true ? label : raw;
        byLabel.set(base+'（生）',{label:base+'（生）',aliases:[label,...terms],category});
      }
      for (const extra of extraRawFoods[id] ?? []) {
        byLabel.set(extra.label,{...extra,category});
        byLabel.set(extra.label+'（生）',{label:extra.label+'（生）',aliases:[extra.label,...extra.aliases],category});
      }
    }
  }
  return Object.entries(groups).map(([key, title]) =>
    [title, [...byLabel.values()].filter(item => item.category === key)]);
}


export function isDislikeChoice(registered, label) {
  return normalized(registered) === normalized(label);
}
