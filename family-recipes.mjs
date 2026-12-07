import { familyIngredientRaw, ingredientKey, normalized, nutrition } from './model.mjs';
import { myRecipes } from './favorites.mjs';

export const recipeCategories = { main: '主菜', side: '副菜', soup: '汁物', staple: 'ご飯・麺・パン' };
export const familyBadge = '<span class="family-recipe-badge">わが家</span>';

export const predictedBadge = '<span class="recipe-guess-label">予想を含む</span>';

export function recipePredictionValue(body, path) {
  if (['name','category','servings','minutes'].includes(path)) return body[path];
  const match = /^(ingredients|steps)\.(\d+)(?:\.(name|amount))?$/.exec(path);
  if (!match) return undefined;
  const value = body[match[1]]?.[Number(match[2])];
  return match[1] === 'steps' && !match[3] ? value : value?.[match[3]];
}

export function remainingRecipePredictions(predictions, prior, edited) {
  return Object.fromEntries(Object.entries(predictions).filter(([path]) => {
    const value = recipePredictionValue(prior,path);
    return value != null && String(value) === String(recipePredictionValue(edited,path));
  }));
}

export function removeRecipePredictionRow(predictions, group, index) {
  return Object.fromEntries(Object.entries(predictions).flatMap(([path, original]) => {
    const [type, row, field] = path.split('.');
    if (type !== group || Number(row) < index) return [[path, original]];
    if (Number(row) === index) return [];
    return [[[type, Number(row)-1, field].filter(part => part !== undefined).join('.'), original]];
  }));
}

export function matchingIngredients(query, catalog) {
  const token = normalized(query);
  if (!token) return [];
  return Object.entries(catalog).map(([key, [, name, , aliases]]) => {
    const matches = [name, ...aliases].map(normalized);
    return { key, name, rank: matches.includes(token) ? 0 :
      matches.some(value => value.startsWith(token)) ? 1 : matches.some(value => value.includes(token)) ? 2 : 3 };
  }).filter(match => match.rank < 3).sort((a,b) => a.rank - b.rank).slice(0,5);
}

export function omittedAllergenIngredients(ingredients, steps, catalog) {
  const listed = new Set(ingredients.map(row=>ingredientKey(row.name,catalog)));
  const names = new Map();
  for (const [key,[,name,,aliases]] of Object.entries(catalog)) {
    for (const term of [name,...aliases].map(normalized)) {
      if (term && !names.has(term)) names.set(term,key);
    }
  }
  if (!names.size) return [];
  const escaped = word => word.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const terms = [...names.keys()].sort((a,b)=>b.length-a.length).map(escaped);
  const expression = new RegExp(terms.join('|'),'g');
  const keys = new Set(steps.flatMap(step=>[...normalized(step).matchAll(expression)].map(hit=>names.get(hit[0]))));
  return [...keys].filter(key=>!listed.has(key) && catalog[key][2]?.length).map(key=>catalog[key][1]);
}

export function gramsFor(key, amount, measures) {
  const text = String(amount).replace(/[½¼¾⅓⅔]/g, mark => ({'½':'1/2','¼':'1/4','¾':'3/4','⅓':'1/3','⅔':'2/3'})[mark])
    .normalize('NFKC').toLowerCase().replaceAll('⁄','/').replace(/\s+/g,'');
  const quantity = '(\\d+(?:[./]\\d+)?)';
  const spoon = text.match(new RegExp('^(大さじ|小さじ)' + quantity + '$'));
  const other = text.match(new RegExp('^' + quantity + '(kg|g|ml|個|本|枚)$'));
  const count = spoon?.[2] ?? other?.[1];
  if (!count) return null;
  const [value, denominator = 1] = count.split('/');
  const unit = spoon?.[1] ?? other[2];
  const weight = Number(value) / Number(denominator) *
    (unit === 'g' ? 1 : unit === 'kg' ? 1000 : measures[key]?.[unit]);
  return Number.isFinite(weight) && weight > 0 && weight <= 20000 ? weight : null;
}

export function familyRecipesForMenu(rows, catalog, master, measures) {
  const extended = { ...catalog };
  const recipes = rows.filter(row => row.status === 'saved').map(row => {
    const body = row.body;
    let unknownFood = false;
    const ingredients = body.ingredients.map(({ name, amount }) => {
      let key = ingredientKey(name, catalog);
      if (!key) {
        unknownFood = true;
        key = 'family:' + normalized(name);
        extended[key] = [null, name, null, []];
      }
      return { key, name, amount, grams:gramsFor(key,amount,measures),
        raw:familyIngredientRaw(name,Array.isArray(body.steps) ? body.steps : [],catalog[key]) };
    });
    return { ...body, id: row.id, custom: true, ingredients, unknownFood, tags: [],
      allergens: [...new Set(ingredients.flatMap(({ key }) => extended[key][2] ?? []))],
      partialNutrition: ingredients.some(({ key, grams }) => grams == null || !master[extended[key][0]]) };
  });
  return { recipes, catalog: extended };
}

export function familyRecipeDetail(recipe, catalog, master) {
  return { ...recipe, nutrients: nutrition(recipe, catalog, master), coverage: [], allergens: recipe.allergens ?? [] };
}

export function editorBody(form) {
  const fields = new FormData(form);
  const names = fields.getAll('ingredient');
  const amounts = fields.getAll('amount');
  return { name: fields.get('name').trim(), category: fields.get('category'), servings: fields.get('servings') ? Number(fields.get('servings')) : '',
    minutes: fields.get('minutes') ? Number(fields.get('minutes')) : null,
    ingredients: names.map((name, index) => ({ name: name.trim(), amount: amounts[index].trim() })),
    steps: fields.getAll('step').map(step => step.trim()) };
}

export function familyRecipeViews({ e, icon, field, input, select, title, catalog }) {
  const back = '<a class="back" href="#menu/recipes">' + icon('chevron-left') + 'レシピ集</a>';
  const badge = familyBadge;
  const formats = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif';
  const picker = (id, camera = false) => `<input type="file" id="${id}" accept="${formats}" ${camera ? 'capture="environment"' : ''} hidden>`;
  const ingredient = (row, index, review, count, marked) => `<div class="private-ingredient">
    ${marked('ingredients.'+index+'.name',field('食材名',input('ingredient',row.name,`maxlength="80" required autocomplete="off" aria-controls="recipe-candidates-${index}"`)))}
    ${marked('ingredients.'+index+'.amount',field('量',input('amount',row.amount,'maxlength="50" required placeholder="例　大さじ1"')))}
    <button class="icon-button" type="button" data-action="private-drop-item" data-id="${index}" aria-label="材料${index+1}を削除" ${count===1?'disabled':''}>${icon('x')}</button>
    <small class="recipe-warning" ${review && row.name && !ingredientKey(row.name,catalog) ? '' : 'hidden'}>要確認</small>
    <ul class="plain recipe-candidates" id="recipe-candidates-${index}" aria-label="食材の候補" hidden></ul>
    </div>`;
  const method = (step, index, count, marked) => `<div class="private-step">
    ${marked('steps.'+index,field('手順 '+(index+1),`<textarea name="step" rows="2" maxlength="500" required>${e(step)}</textarea>`))}
    <button class="icon-button" type="button" data-action="private-drop-step" data-id="${index}" aria-label="手順${index+1}を削除" ${count===1?'disabled':''}>${icon('x')}</button></div>`;
  function collectionResults({ publicRecipes, saved, filter, myView, favorites, heartButton, thumbnail,
    query, disliked }) {
    const inMyRecipes = filter === 'mine';
    const source = inMyRecipes ? myRecipes(publicRecipes,saved,favorites,myView) :
      [...publicRecipes,...saved].filter(item => filter === 'all' || item.category === filter);
    const term = normalized(query);
    const entries = term ? source.filter(item => normalized(item.name).includes(term)) : source;
    if (entries.length) return `<ul class="surface plain">${entries.map(item => `<li class="recipe-collection-row">
      <a class="list-row" href="#menu/${item.id}/recipes">${item.custom ? '' : thumbnail(item)}
        <span>${e(item.name)} ${item.custom?badge:''} ${item.predictedFields?.length?predictedBadge:''}${disliked(item)}</span>
        ${icon('chevron-right')}</a>${heartButton(item,favorites.has(item.id))}</li>`).join('')}</ul>`;
    if (term) return '<p class="empty" role="status">表示できるレシピが見つかりません。</p>';
    return inMyRecipes ?
      `<div class="surface my-recipes-empty"><p>${myView === 'family' ?
        '家族が追加したレシピがここに入ります。':'ハートを押したレシピがここに入ります。'}</p>
        <button class="quiet" type="button" data-action="private-open">＋レシピを追加</button></div>` :
      '<p class="empty">表示できるレシピはありません。</p>';
  }

  return {
    collectionResults,
    collection(options) {
      const { rows, namedPending, filter, sheet, cloud, myView, retirement, query } = options;
      const inMyRecipes = filter === 'mine';
      const pending = rows.filter(row => row.status !== 'saved');
      return `<a class="back" href="#menu">${icon('chevron-left')}献立</a>
      <header class="page-head private-head"><h1>レシピ集</h1>${cloud ? '<button class="primary" type="button" data-action="private-open">＋レシピ</button>' : ''}</header>
      <div class="private-chips" aria-label="レシピの区分">${Object.entries({...(cloud ? {mine:'マイレシピ'} : {}),all:'すべて',...recipeCategories}).map(([id,label]) =>
        `<button class="chip" type="button" data-action="private-filter" data-id="${id}" aria-pressed="${filter===id}">${label}</button>`).join('')}</div>
      ${pending.length ? `<ul class="surface plain private-pending">${pending.map(row => `<li><a class="list-row" href="#menu/import-${row.id}"><span>${
        row.status==='review' ? e((namedPending.has(row.id) && row.body?.name) || '読み取ったレシピ')+' <small>内容を確認</small>' :
          row.status==='failed' ? '読み取れなかったレシピ' : 'レシピを読み取り中'}</span>${icon('chevron-right')}</a></li>`).join('')}</ul>` : ''}
      ${retirement ? '<p class="keep-note" role="status">このレシピは入れ替えました。</p>' : ''}
      ${inMyRecipes ? `<div class="segments my-recipes-switch" role="group" aria-label="マイレシピの表示">${Object.entries({
        all:'すべて', favorite:'お気に入り', family:'わが家',
      }).map(([id,label]) => `<button type="button" data-action="my-recipes-view" data-id="${id}" aria-pressed="${myView===id}">${label}</button>`).join('')}</div>` : ''}
      <label class="screen-section surface recipe-search">${icon('search')}${input('recipe-search',query,
        'type="search" aria-label="レシピを検索" placeholder="料理名で検索" autocomplete="off" maxlength="120"')}</label>
      <div id="recipe-collection-results">${collectionResults(options)}</div>
      ${sheet === 'add' ? `<dialog class="sheet" aria-labelledby="recipe-add-title"><div class="sheet-head"><h2 id="recipe-add-title">レシピを追加</h2>
        <button class="icon-button" type="button" data-action="private-close" aria-label="閉じる">${icon('x')}</button></div>
        <button class="list-row" type="button" data-action="private-camera">${icon('camera')}<span>写真から読み取る</span>${icon('chevron-right')}</button>
        <a class="list-row" href="#menu/write-recipe"><span>手で書く</span>${icon('chevron-right')}</a></dialog>` : ''}`;
    },
    photo() {
      return back + title('写真から読み取る') + `<div class="surface settings-form private-scan">
        <p>料理名・材料・作り方が写るように撮ってください。読み取りの目安は約1分です。</p>
        ${picker('recipe-camera',true)}${picker('recipe-file')}
        <button class="primary" type="button" data-action="private-pick" data-id="recipe-camera">${icon('camera')} 写真を撮る</button>
        <button type="button" class="quiet" data-action="private-pick" data-id="recipe-file">写真を選ぶ</button></div>`;
    },
    scanning(missing = false, uploading = false) {
      return back + title(missing ? 'レシピ集' : uploading ? '写真の送信を確認' : '読み取り中') + `<div class="surface settings-form private-scan"><p role="status">${missing
        ? '取り込みを開けませんでした。レシピ集から開き直してください。'
        : uploading ? '送信が途中で止まった場合は、ここから読み取りを開始できます。' : '読み取りの目安は約1分です。画面を離れても、レシピ集から内容を確認できます。'}</p>
        ${uploading ? '<button type="button" class="primary" data-action="private-retry-scan">送信を確認する</button>' : ''}</div>`;
    },
    editor(editor, deleteOpen) {
      const { body, row, upload, removePhoto, predictions } = editor;
      const count = Object.keys(predictions).length;
      const marked = (path, content) => {
        const flagged = Object.hasOwn(predictions,path);
        const original = predictions[path];
        return `<div class="recipe-prediction-field" id="recipe-prediction-${e(path)}" data-prediction-field="${e(path)}"
          ${flagged?'data-predicted':''}>${content}${flagged ? `<div class="recipe-prediction-mark" data-prediction-mark>
          <span class="recipe-guess-label">予想</span>${original ? `<details><summary>元の文字</summary><p>${e(original)}</p></details>` : ''}
          </div>` : ''}</div>`;
      };
      const review = row && row.status !== 'saved';
      const ingredients = body.ingredients.length ? body.ingredients : [{name:'',amount:''}];
      const steps = body.steps.length ? body.steps : [''];
      return back + title(review ? '読み取った内容を確認' : row ? 'レシピを編集' : '手で書く') +
        `<form class="surface settings-form private-recipe-form" data-form="private-recipe">
        ${review ? `<p class="keep-note">${row.status === 'failed' ?
          '読み取れませんでした。もう一度撮るか、手で書いてください。' : '写真と見比べてから保存してください。'}</p>` : ''}
        ${review && row.body && Number.isInteger(row.body.readCount) ? `<div class="recipe-prediction-summary">
          <p aria-live="polite">読み取り ${row.body.readCount}か所・予想で補った所 <span data-prediction-count>${count}</span>か所</p>
          <button type="button" class="quiet" data-action="private-next-prediction" ${count?'':'hidden'}>次の予想へ${icon('chevron-right')}</button>
        </div>` : ''}
        ${marked('name',field('料理名',input('name',body.name,'maxlength="100" required')))}
        ${marked('category',field('区分',select('category',recipeCategories,body.category)))}
        <div class="private-numbers">${marked('servings',field('何人分',input('servings',body.servings,'type="number" min="1" max="20" required inputmode="numeric"')))}
        ${marked('minutes',field('時間（分・任意）',input('minutes',body.minutes,'type="number" min="1" max="999" inputmode="numeric"')))}</div>
        <fieldset><legend>材料</legend>
        ${ingredients.map((row,index) => ingredient(row,index,review,ingredients.length,marked)).join('')}
        <button type="button" class="quiet" data-action="private-add-item" ${ingredients.length>=30?'disabled':''}>＋ 材料を追加</button></fieldset>
        <fieldset><legend>作り方</legend>${steps.map((step,index) => method(step,index,steps.length,marked)).join('')}
        <button type="button" class="quiet" data-action="private-add-step" ${steps.length>=20?'disabled':''}>＋ 手順を追加</button></fieldset>
        ${row?.transcript ? `<details class="private-transcript"${!row.body?' open':''}><summary>読み取った文字</summary>
          ${field('確認用の文字',`<textarea rows="5">${e(row.transcript)}</textarea>`)}</details>` : ''}
        <fieldset><legend>料理の写真（任意）</legend>
        ${upload?.url ? `<img class="private-preview" src="${e(upload.url)}" alt="選んだ料理写真">` :
          row?.photo_path && !removePhoto ? `<div data-meal-id="${row.id}"><img class="meal-photo private-preview" alt="登録済みの料理写真" hidden></div>` : ''}
        ${picker('recipe-meal-file')}
        <button type="button" class="quiet" data-action="private-pick" data-id="recipe-meal-file">料理の写真を選ぶ</button>
        ${upload || (row?.photo_path && !removePhoto) ? '<button type="button" class="quiet" data-action="private-clear-photo">写真を外す</button>' : ''}</fieldset>
        ${review ? '<label class="private-confirm"><input type="checkbox" name="confirmed" required>読み取った内容を確認しました</label>' : ''}
        <button class="primary" type="submit">家族に保存する</button>
        ${review ? '<button class="list-row" type="button" data-action="private-ask-delete">取り込みを破棄</button>' : ''}</form>
        ${deleteOpen ? this.deleteDialog(row) : ''}`;
    },
    deleteDialog(row) {
      return `<dialog class="sheet" aria-labelledby="recipe-delete-title"><div class="sheet-head"><h2 id="recipe-delete-title">${row.status==='saved'?'レシピを削除しますか？':'取り込みを破棄しますか？'}</h2>
        <button type="button" class="icon-button" data-action="private-close" aria-label="閉じる">${icon('x')}</button></div>
        <div class="settings-form"><button class="primary" type="button" data-action="private-delete" data-id="${row.id}">${row.status==='saved'?'削除する':'破棄する'}</button>
        <button type="button" data-action="private-close">戻る</button></div></dialog>`;
    },
  };
}
