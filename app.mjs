import config from './config.js';
import { Local, Supabase } from './storage.mjs';
import { GOALS, NUTRIENTS, allergyOptions, ingredientKey, tokens, recommendations,
  registerReceipt, monthSummary, adultReference, membersForMenu, suggestedFoodTax, knownReceiptItem, validJan } from './model.mjs';

const app = document.querySelector('#app');
const nav = document.querySelector('#nav');
const banner = document.querySelector('#household-name');
const notice = document.querySelector('#notice');
const repository = config.mode === 'supabase' ? new Supabase(config) : new Local();
const e = value => String(value ?? '').replace(/[&<>"']/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const money = value => '¥' + Math.round(value).toLocaleString('ja-JP');
const decimal = value => value.toLocaleString('ja-JP', { maximumFractionDigits: 1 });
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date());
const states = { queued: '読み取り待ち', running: '読み取り中', ready: '内容を確認', failed: '読み取り失敗' };
const sexChoices = { female: '女性', male: '男性', other: 'その他', private: '回答しない' };
const activityChoices = { low: '低い', medium: 'ふつう', high: '高い' };
const formats = { 'image/png': true, 'image/jpeg': true, 'image/webp': true, 'image/heic': true, 'image/heif': true };
const maxImage = 12 * 1024 * 1024;
let catalog, master, recipes, home, draft, profileId, stockId, jobs = [];
let month = today().slice(0, 7);
let filters = { goal: '', inStock: false };
let busy = false;
let loadingList = false;
let ticker;
let noticeTimer;

const path = () => location.hash.slice(1).split('/')[0] || 'menu';
const selection = () => location.hash.slice(1).split('/')[1] || '';
const go = route => { location.hash = route; };
const getState = () => home.state;
const title = (name, detail = '') => `<header class="page-head"><h1>${name}</h1>${detail ? `<p>${detail}</p>` : ''}</header>`;
const field = (label, control) => `<label class="field"><span>${label}</span>${control}</label>`;
const options = (items, chosen) => Object.entries(items).map(([value, label]) =>
  `<option value="${e(value)}" ${String(chosen) === value ? 'selected' : ''}>${e(label)}</option>`).join('');
const select = (name, items, chosen, attrs = '') =>
  `<select name="${name}" ${attrs}>${options(items, chosen)}</select>`;
const input = (name, value = '', attrs = '') => `<input name="${name}" value="${e(value)}" ${attrs}>`;
const named = (key, fallback = '') => catalog[key]?.[1] ?? fallback;
const ingredientOptions = () => Object.fromEntries([['', '食材マスタ未設定'],
  ...Object.entries(catalog).map(([key, [, label]]) => [key, label])]);
const empty = (description, action = '') => `<div class="empty"><p>${description}</p>${action}</div>`;

function alertUser(message, error = false) {
  clearTimeout(noticeTimer);
  notice.hidden = false;
  notice.classList.toggle('error', error);
  notice.setAttribute('role', error ? 'alert' : 'status');
  notice.textContent = message;
  noticeTimer = setTimeout(() => { notice.hidden = true; }, 6200);
}

async function work(action) {
  if (busy) return;
  busy = true;
  app.setAttribute('aria-busy', 'true');
  try {
    await action();
  } catch (error) {
    alertUser(error.message || '操作を完了できませんでした。', true);
  } finally {
    busy = false;
    app.setAttribute('aria-busy', 'false');
  }
}

async function save(state) {
  try {
    await repository.save(state);
    home = repository.home;
  } catch (error) {
    if (repository.mode === 'supabase') {
      await loadHome();
      throw new Error('保存できませんでした。最新の世帯データを取得しました。入力内容を確認して再度保存してください。');
    }
    throw error;
  }
}

async function loadHome() {
  home = await repository.open();
}

function authScreen() {
  if (!repository.session) return title('ログイン', '家族で共有する献立・在庫・家計簿') +
    `<form class="panel stack" data-form="login">
    ${field('メールアドレス', input('email', '', 'type="email" required autocomplete="username"'))}
    ${field('パスワード', input('password', '', 'type="password" required autocomplete="current-password"'))}
    <button class="primary">ログイン</button></form>`;
  return title('世帯の設定') + `<form class="panel stack" data-form="create">
    ${field('世帯名', input('name', '', 'maxlength="80" required'))}
    <button class="primary">世帯を作成</button>
    <button class="quiet" type="button" data-action="logout">ログアウト</button>
    </form>`;
}

function menuScreen() {
  const result = recommendations(recipes, getState(), catalog, master, today(), filters);
  const current = result.recipes.find(recipe => String(recipe.id) === selection());
  if (current) return recipeScreen(current);
  const people = membersForMenu(getState().people);
  return title('今日の献立', '冷蔵庫にある食材から、作れる一皿を。') +
    (!people.length ? `<a class="callout" href="#family">家族を登録して、アレルギーや苦手な食材を反映 <span aria-hidden="true">→</span></a>` : '') +
    `<section class="panel filters" aria-label="献立の絞り込み">
      ${field('目的で絞る', select('menu-goal', { '': 'すべての目的', ...GOALS }, filters.goal))}
      <label class="check"><input type="checkbox" name="menu-stock" ${filters.inStock ? 'checked' : ''}> 在庫の量が足りる献立だけ</label>
      ${filters.goal === 'pcos' ? '<small>葉酸・食物繊維を含む料理を表示します。</small>' : ''}
    </section>` +
    (result.uncertain.length ? empty('照合できないアレルギー項目があるため、献立を非表示にしました。',
      '<a class="button" href="#family">家族の登録内容を確認</a>') :
      result.recipes.length ? `<section class="recipe-list" aria-label="献立候補">${result.recipes.map(recipe => {
        const count = recipe.coverage.filter(item => item.present).length;
        const soon = recipe.coverage.filter(item => item.soon).length;
        return `<a class="recipe-card" href="#menu/${recipe.id}"><div><h2>${e(recipe.name)}</h2>
          <p>${recipe.minutes}分・在庫あり ${count}/${recipe.ingredients.length}食材${soon ? `・期限間近 ${soon}品` : ''}</p>
          </div><span class="recipe-energy">${recipe.nutrients.kcal == null ? '—' : Math.round(recipe.nutrients.kcal)}
          <small>kcal / 人</small></span></a>`;
      }).join('')}</section>` : empty('条件に合う献立がありません。'));
}

function recipeScreen(recipe) {
  const servings = membersForMenu(getState().people).length || recipe.servings;
  const nutrients = Object.entries(NUTRIENTS).map(([key, [label, unit]]) =>
    `<div><dt>${label}</dt><dd>${recipe.nutrients[key] == null ? '—' : decimal(recipe.nutrients[key])} <small>${unit}</small></dd></div>`).join('');
  return `<a class="back" href="#menu">← 献立に戻る</a>` + title(e(recipe.name), recipe.minutes + '分・' + servings + '人分') +
    `<section class="panel"><h2>栄養 <small>1人分の目安</small></h2><dl class="nutrition-grid">${nutrients}</dl>
    <p class="muted">文部科学省の食品成分表から、材料の可食部重量で計算。</p></section>
    <section class="panel"><h2>材料 <small>${servings}人分</small></h2><ul class="plain divide">${recipe.coverage.map(item =>
      `<li><span>${e(named(item.key))}${item.soon ? ' <small class="warn">期限間近</small>' : ''}</span>
      <span>${decimal(item.grams)} g · ${item.enough ? '在庫あり' : item.present ? '在庫量を確認' : '在庫未登録'}</span></li>`).join('')}</ul>
    <p class="muted">材料から照合したアレルゲン　${e(recipe.allergens.join('、') || '登録項目なし')}。市販品は原材料表示も確認してください。</p></section>
    <section class="panel"><h2>作り方</h2><ol class="steps">${recipe.steps.map(step => `<li>${e(step)}</li>`).join('')}</ol></section>`;
}

function familyScreen() {
  const people = getState().people;
  const selected = people.find(person => person.id === profileId);
  const form = profileId ? profileForm(selected ?? {}) : '';
  return title('家族', '献立に反映するプロフィール') +
    (people.length ? `<ul class="plain panel divide">${people.map(person => `<li>
      <span><strong>${e(person.name)}</strong><small class="block muted">${person.inMenu === false ? '献立の人数に含めない' : e(person.goals.map(goal => GOALS[goal]).join('・') || '目的未設定')}</small></span>
      <button class="quiet" data-action="edit-person" data-id="${e(person.id)}">編集</button></li>`).join('')}</ul>` :
      empty('プロフィールはまだありません。')) +
    (form || '<button class="primary" data-action="add-person">家族を追加</button>') +
    (people.length && !form ? referenceSection(people) : '') +
    (repository.mode === 'supabase' ? '<button type="button" class="quiet separate" data-action="logout">ログアウト</button>' : '');
}

function referenceSection(people) {
  const references = people.map(person => [person, adultReference(person)]).filter(([, ref]) => ref);
  if (!references.length) return '';
  return `<details class="panel separate"><summary>食事摂取基準の参考値（成人）</summary>
    <p class="muted">年齢区分・性別・活動量に対応する一般成人の値です。長期的な摂取の目安として表示します。</p>
    ${references.map(([person, reference]) => `<div class="reference"><h2>${e(person.name)}</h2>
      <p>推定エネルギー必要量 ${reference.kcal == null ? '該当区分なし' : decimal(reference.kcal) + ' kcal/日'}</p>
      <p>P ${reference.protein}〜20% ・ F 20〜30% ・ C 50〜65%（エネルギー比）</p>
      <p>葉酸 ${reference.folate} µg/日 ・ 食物繊維 ${reference.fiber} g/日以上</p>
      <p>鉄 ${reference.iron.join(' / ')} mg/日${reference.iron.length > 1 ? '（月経なし / あり）' : ''}</p>
    </div>`).join('')}
    <p><a href="https://www.mhlw.go.jp/stf/newpage_44138.html" target="_blank" rel="noopener noreferrer">厚生労働省 日本人の食事摂取基準（2025年版）</a></p>
  </details>`;
}

function profileForm(person) {
  return `<form class="panel stack" data-form="profile"><h2>${person.id ? 'プロフィールを編集' : 'プロフィールを追加'}</h2>
    ${field('呼び名', input('name', person.name, 'maxlength="40" required'))}
    <div class="two">
      ${field('年齢', input('age', person.age, 'type="number" min="0" max="130" required inputmode="numeric"'))}
      ${field('性別', select('sex', sexChoices, person.sex || 'private'))}
      ${field('身長（cm）', input('height', person.height, 'type="number" min="20" max="275" step="0.1" required'))}
      ${field('体重（kg）', input('weight', person.weight, 'type="number" min="1" max="450" step="0.1" required'))}
    </div>
    ${field('活動量', select('activity', activityChoices, person.activity || 'medium'))}
    <fieldset><legend>目的（複数選択可）</legend><div class="choice-list">${Object.entries(GOALS).map(([key, label]) =>
      `<label class="check"><input name="goals" type="checkbox" value="${key}" ${person.goals?.includes(key) ? 'checked' : ''}> ${label}</label>`).join('')}</div></fieldset>
    ${field('苦手な食材（読点で区切る）', input('dislikes', person.dislikes?.join('、'), 'maxlength="200"'))}
    ${field('アレルギー（読点で区切る）', input('allergies', person.allergies?.join('、'),
      'maxlength="200" placeholder="例：卵、乳、小麦" aria-describedby="allergy-help"'))}
    ${person.id ? `<label class="check"><input type="checkbox" name="inMenu" ${person.inMenu !== false ? 'checked' : ''}> 献立の人数に含める</label>` : ''}
    <small id="allergy-help" class="muted">照合できる項目: ${e(allergyOptions.join('、'))}、またはレシピの食材名。</small>
    <div class="actions"><button class="primary">プロフィールを保存</button>
      <button type="button" class="quiet" data-action="cancel-person">キャンセル</button></div></form>`;
}

function stockScreen() {
  const items = [...getState().stock].sort((a, b) => (a.expiry || '9999').localeCompare(b.expiry || '9999'));
  const current = items.find(item => item.id === stockId);
  return title('在庫', '期限の近い順に表示') +
    (items.length ? `<ul class="plain panel divide">${items.map(item => `<li>
      <span><strong>${e(item.name)}</strong><small class="block muted">${item.quantity === 0 ? '在庫なし' : item.grams == null ? e(item.quantity) + '点・重量未設定' : e(item.grams) + ' g'} ・
      ${item.expiry ? `<span ${item.expiry < today() ? 'class="warn"' : ''}>期限 ${e(item.expiry)}</span>` : '期限未設定'}</small></span>
      <button class="quiet" data-action="edit-stock" data-id="${e(item.id)}">編集</button></li>`).join('')}</ul>` :
    empty('食材の在庫はまだありません。', '<a class="button" href="#receipt">レシートを登録</a>')) +
    (stockId ? `<form class="panel stack" data-form="stock"><h2>${current ? '在庫を編集' : '食材を追加'}</h2>
      ${field('表示名', input('name', current?.name, 'required maxlength="100"'))}
      ${field('食材マスタ', select('key', ingredientOptions(), current?.key))}
      <div class="two">${field('数量（点）', input('quantity', current?.quantity ?? 1, 'type="number" min="0" max="999" required'))}
      ${field('使える重量（g）', input('grams', current?.grams, 'type="number" min="0" max="999999" step="0.1"'))}</div>
      ${field('期限', input('expiry', current?.expiry, 'type="date"'))}
      <div class="actions"><button class="primary">在庫を保存</button><button type="button" class="quiet" data-action="cancel-stock">キャンセル</button></div>
    </form>` : '<button class="quiet" data-action="add-stock">手入力で食材を追加</button>');
}

function receiptScreen() {
  if (draft) return draftScreen();
  const pending = jobs.filter(job => !getState().receipts.some(receipt => receipt.id === job.id));
  return title('レシート', '撮影して、在庫と家計簿にまとめて登録。') +
    `<section class="panel stack">
      <form data-form="scan" class="stack">
        ${field('レシート画像（12 MBまで）', '<input name="image" aria-label="レシート画像" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" capture="environment" required>')}
        <button class="primary">画像を読み取る</button>
      </form><button class="quiet" data-action="manual">レシートを手入力</button>
      ${repository.unqueued ? '<button class="quiet" data-action="requeue">アップロード済み画像を処理に回す</button>' : ''}
      ${repository.mode === 'local' ? '<small class="muted">ローカル試用中。入力はこのブラウザに保存されます。</small>' : ''}
    </section>` +
    (repository.mode === 'supabase' ? `<section class="panel"><h2>画像の読み取り結果</h2>
      <div id="job-list">${jobsMarkup(pending)}</div>
      <button class="quiet" data-action="refresh-jobs">結果を更新</button></section>` : '');
}

function jobsMarkup(pending) {
  return pending.length ? `<ul class="plain divide">${pending.map(job =>
    `<li><span>${e(new Date(job.created_at).toLocaleString('ja-JP'))}</span>
    ${['ready','failed'].includes(job.status) ? `<button class="quiet" data-action="open-job" data-id="${e(job.id)}">
    ${job.status === 'ready' ? '内容を確認' : '手入力で登録'}</button>` : `<small>${e(states[job.status])}</small>`}</li>`).join('')}</ul>` :
    '<p class="muted">確認待ちの画像はありません。</p>';
}

function draftScreen() {
  return title('レシートを確認', '読み取り内容を修正し、食品の数量・重量・期限を確認してください。') +
    `<form data-form="receipt" class="stack">
    <section class="panel stack">
    ${field('店名', input('store', draft.store, 'required maxlength="100"'))}
    <div class="two">${field('購入日', input('date', draft.date, 'type="date" required'))}
    ${field('支払総額（円）', input('total', draft.total, 'type="number" min="0" max="9999999" required'))}</div>
    ${field('明細の金額表示', select('price_basis', { unknown: '未確認', tax_included: '税込', tax_excluded: '税抜' }, draft.price_basis))}
    </section>
    <div class="stack" id="receipt-items">${draft.items.map((item, index) => `<fieldset class="panel stack" data-item="${index}">
      <legend>明細 ${index + 1}</legend>
      ${field('品名', input('name', item.name, 'required maxlength="150"'))}
      <div class="two">${field('数量（点）', input('quantity', item.quantity, 'type="number" min="1" max="999" required'))}
      ${field('金額（円）', input('amount', item.amount, 'type="number" min="-999999" max="999999" required'))}</div>
      ${field('区分', select('category', { '': '選択してください', food: '食費', other: 'その他' }, item.category, 'required'))}
      ${draft.price_basis === 'tax_excluded' ? field('税率', select('tax_rate',
        { '': '未確認', 8: '8%（軽減税率）', 10: '10%' }, item.tax_rate ?? '')) : ''}
      <div class="item-food stack" ${item.category === 'food' ? '' : 'hidden'}>
        ${field('食材マスタ', select('key', ingredientOptions(), item.key))}
        <details ${item.jan ? 'open' : ''}><summary>JANコード（任意）</summary>
          ${field('商品バーコードの数字', input('jan', item.jan, 'inputmode="numeric" maxlength="13"'))}</details>
        <div class="two">${field('明細全体の可食重量（g）', input('grams', item.grams, 'type="number" min="0" max="999999" step="0.1"'))}
        ${field('期限', input('expiry', item.expiry, 'type="date"'))}</div>
      </div>
      <button class="quiet" type="button" data-action="remove-line" data-id="${index}">明細を外す</button>
    </fieldset>`).join('')}</div>
    <button type="button" class="quiet" data-action="add-line">明細を追加</button>
    <section class="panel stack"><h2>家計簿への配分</h2>
    <p id="allocation" class="muted"></p>
    <div id="adjustment-field" hidden>${field('差額のうち食費に含める額（円）',
      input('foodAdjustment', draft.foodAdjustment, 'type="number" max="9999999" min="-9999999"'))}
      <small>食費に割り当てなかった差額は、その他に入ります。${draft.foodAdjustmentProposed ? ' 税率から計算した候補額が入っています。レシートの内訳と照合してください。' : ''}</small></div>
    <button class="primary">在庫・家計簿に登録</button>
    <button class="quiet" type="button" data-action="cancel-receipt">確認を閉じる</button>
    </section></form>`;
}

function budgetScreen() {
  const ledger = monthSummary(getState(), month);
  return title('家計簿') + `<section class="panel stack">
    ${field('表示月', input('month', month, 'type="month" required'))}
    <div class="totals"><div><small>食費</small><strong>${money(ledger.food)}</strong></div>
    <div><small>その他</small><strong>${money(ledger.other)}</strong></div></div>
    <p class="inline"><span>月合計</span><strong>${money(ledger.food + ledger.other)}</strong></p>
    <p class="inline"><span>1食あたり食費</span><strong>${ledger.average == null ? '―' : money(ledger.average)}</strong></p>
    <form class="actions" data-form="meals">${field('この月の世帯の食事回数',
      input('count', ledger.count, 'type="number" min="0" max="500" required'))}<button class="quiet">回数を保存</button></form>
    </section><section class="panel"><h2>購入履歴</h2>
    ${ledger.receipts.length ? `<ul class="plain divide">${[...ledger.receipts].sort((a,b) => b.date.localeCompare(a.date)).map(receipt =>
      `<li><span><strong>${e(receipt.store)}</strong><small class="block muted">${e(receipt.date)} ・ 食費 ${money(receipt.food)}</small></span>
      <strong>${money(receipt.total)}</strong></li>`).join('')}</ul>` : '<p class="muted">購入履歴はありません。</p>'}</section>`;
}

const screens = { menu: menuScreen, family: familyScreen, receipt: receiptScreen, stock: stockScreen, budget: budgetScreen };
function render(focus = false) {
  nav.hidden = !home;
  banner.textContent = home ? (repository.mode === 'local' ? 'ローカル試用' : home.name) : '';
  for (const link of nav.querySelectorAll('a')) {
    if (link.hash === '#' + path()) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  app.innerHTML = home ? ((Object.hasOwn(screens, path()) ? screens[path()] : menuScreen))() : authScreen();
  if (home && path() === 'receipt' && draft) updateAllocation();
  if (focus) app.focus({ preventScroll: true });
}

function numberOrNull(value) {
  return value === '' || value == null ? null : Number(value);
}

function updateDraft(form) {
  draft.store = form.elements.store.value;
  draft.date = form.elements.date.value;
  draft.total = numberOrNull(form.elements.total.value);
  draft.foodAdjustment = numberOrNull(form.elements.foodAdjustment.value);
  for (const row of form.querySelectorAll('[data-item]')) {
    const read = name => row.querySelector('[name="' + name + '"]').value;
    const index = Number(row.dataset.item);
    const { printedName, tax_rate: originalTaxRate } = draft.items[index];
    const jan = read('jan').normalize('NFKC').trim();
    const tax_rate = draft.price_basis === 'tax_excluded' ? numberOrNull(read('tax_rate')) : originalTaxRate;
    draft.items[index] = { name: read('name'), printedName, jan, tax_rate, quantity: numberOrNull(read('quantity')),
      amount: numberOrNull(read('amount')), category: read('category'), key: read('key'),
      grams: numberOrNull(read('grams')), expiry: read('expiry') };
  }
}

function updateAllocation() {
  const amounts = draft.items;
  const subtotal = amounts.reduce((sum, item) => sum + (item.amount ?? 0), 0);
  const difference = (draft.total ?? 0) - subtotal;
  const adjustment = document.querySelector('#adjustment-field');
  adjustment.hidden = difference === 0;
  const adjustmentInput = adjustment.querySelector('input');
  adjustmentInput.required = difference !== 0;
  if (!draft.foodAdjustmentEdited) {
    const proposal = suggestedFoodTax(draft);
    if (proposal != null || draft.foodAdjustmentProposed) {
      draft.foodAdjustment = proposal;
      adjustmentInput.value = proposal ?? '';
      draft.foodAdjustmentProposed = proposal != null;
    }
  }
  adjustment.querySelector('small').textContent = draft.foodAdjustmentProposed ?
    '税率から計算した候補額が入っています。レシートの内訳と照合してください。' :
    '食費に割り当てなかった差額は、その他に入ります。';
  const taxToFood = difference === 0 ? 0 : draft.foodAdjustment;
  const food = amounts.filter(item => item.category === 'food').reduce((sum, item) => sum + (item.amount ?? 0), 0)
    + (taxToFood ?? 0);
  document.querySelector('#allocation').textContent = difference && taxToFood == null ?
    `明細と支払総額の差は ${money(difference)} です。差額の配分を入力してください。` :
    `食費 ${money(food)} ／ その他 ${money((draft.total ?? 0) - food)}`;
  return difference;
}

function newItem(item = {}, store = '') {
  const printedName = item.name?.trim() ?? '';
  const learned = item.category !== 'other' && knownReceiptItem(getState(), store, printedName, item.jan);
  return { name: '', quantity: 1, amount: null, grams: null, expiry: '',
    ...item, printedName, name: learned?.name ?? printedName,
    key: learned?.key ?? (Object.hasOwn(catalog, item.key) ? item.key : ingredientKey(printedName, catalog)),
    category: learned ? 'food' : item.category === 'unknown' ? '' : item.category ?? 'food' };
}

function openDraft(id = crypto.randomUUID(), base = {}) {
  draft = { id, store: '', date: '', total: null, price_basis: 'unknown', ...base, foodAdjustment: null,
    items: base.items?.length ? base.items.map(item => newItem(item, base.store)) : [newItem()] };
  if (!base.items && !draft.date) draft.date = today();
  const allocation = suggestedFoodTax(draft);
  draft.foodAdjustment = allocation;
  draft.foodAdjustmentProposed = allocation != null;
  render();
}

async function refreshJobs() {
  if (repository.mode !== 'supabase' || !home || path() !== 'receipt' || draft || loadingList) return;
  loadingList = true;
  try {
    jobs = await repository.jobs();
    const list = document.querySelector('#job-list');
    if (list) list.innerHTML = jobsMarkup(jobs.filter(job => !getState().receipts.some(receipt => receipt.id === job.id)));
  } finally {
    loadingList = false;
  }
}

app.addEventListener('click', event => {
  const button = event.target.closest('[data-action]');
  if (!button || busy) return;
  const { action, id } = button.dataset;
  const form = button.closest('form[data-form="receipt"]');
  if (form && draft) updateDraft(form);
  const actions = {
    'add-person': () => { profileId = 'new'; render(); },
    'edit-person': () => { profileId = id; render(); },
    'cancel-person': () => { profileId = null; render(); },
    'add-stock': () => { stockId = 'new'; render(); },
    'edit-stock': () => { stockId = id; render(); },
    'cancel-stock': () => { stockId = null; render(); },
    manual: () => openDraft(),
    'add-line': () => { if (draft.items.length < 150) draft.items.push(newItem()); render(); },
    'remove-line': () => { draft.items.splice(Number(id), 1); render(); },
    'cancel-receipt': () => { draft = null; render(); },
    'refresh-jobs': () => work(refreshJobs),
    requeue: () => work(async () => { await repository.finishEnqueue(); render(); await refreshJobs(); }),
    'open-job': () => {
      const job = jobs.find(item => item.id === id);
      if (job) openDraft(job.id, job.draft ?? {});
    },
    logout: () => work(async () => {
      await repository.logout();
      home = null; draft = null; jobs = []; render();
    }),
  };
  actions[action]?.();
});

app.addEventListener('input', event => {
  const form = event.target.closest('form[data-form="receipt"]');
  if (!form || !draft) return;
  updateDraft(form);
  if (event.target.name === 'foodAdjustment') {
    draft.foodAdjustmentEdited = true;
    draft.foodAdjustmentProposed = false;
  }
  updateAllocation();
});

app.addEventListener('change', event => {
  const target = event.target;
  if (target.name === 'price_basis' && draft) { draft.price_basis = target.value; render(); return; }
  if (target.name === 'menu-goal') { filters.goal = target.value; render(); }
  if (target.name === 'menu-stock') { filters.inStock = target.checked; render(); }
  if (target.name === 'month' && /^\d{4}-\d{2}$/.test(target.value)) { month = target.value; render(); }
  const row = target.closest('[data-item]');
  if (!row || !draft) return;
  const item = draft.items[Number(row.dataset.item)];
  if (target.name === 'name') {
    item.key = ingredientKey(item.name, catalog);
    row.querySelector('[name="key"]').value = item.key;
  }
  if (target.name === 'jan') {
    const learned = knownReceiptItem(getState(), '', '', item.jan);
    if (learned && item.category === 'food') {
      item.name = learned.name;
      item.key = learned.key;
      row.querySelector('[name="name"]').value = learned.name;
      row.querySelector('[name="key"]').value = learned.key;
    }
  }
  if (target.name === 'category') row.querySelector('.item-food').hidden = item.category !== 'food';
});

app.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.target;
  const fields = new FormData(form);
  const value = name => fields.get(name);
  const action = form.dataset.form;
  work(async () => {
    if (action === 'login') {
      await repository.login(value('email'), value('password'));
      await loadHome();
    } else if (action === 'create') {
      home = await repository.create(value('name'));
    } else if (action === 'profile') {
      const id = profileId === 'new' ? crypto.randomUUID() : profileId;
      const person = { id, name: value('name').trim(), age: Number(value('age')),
        sex: value('sex'), height: Number(value('height')), weight: Number(value('weight')),
        activity: value('activity'), goals: fields.getAll('goals'), dislikes: tokens(value('dislikes')),
        allergies: tokens(value('allergies')), inMenu: profileId === 'new' || fields.has('inMenu') };
      if (!person.name) throw new Error('呼び名を入力してください。');
      const people = getState().people.some(item => item.id === id) ?
        getState().people.map(item => item.id === id ? person : item) : [...getState().people, person];
      await save({ ...getState(), people });
      profileId = null;
      alertUser('プロフィールを保存しました。');
    } else if (action === 'stock') {
      const id = stockId === 'new' ? crypto.randomUUID() : stockId;
      const item = { id, name: value('name').trim(), key: value('key') || ingredientKey(value('name'), catalog),
        grams: numberOrNull(value('grams')), quantity: Number(value('quantity')), expiry: value('expiry') };
      if (!item.name) throw new Error('表示名を入力してください。');
      const stock = getState().stock.some(entry => entry.id === id) ?
        getState().stock.map(entry => entry.id === id ? item : entry) : [...getState().stock, item];
      await save({ ...getState(), stock });
      stockId = null;
      alertUser('在庫を保存しました。');
    } else if (action === 'scan') {
      const picked = value('image');
      const extension = picked.name.split('.').at(-1).toLowerCase();
      const mime = picked.type || ({ heic: 'image/heic', heif: 'image/heif' })[extension];
      if (!Object.hasOwn(formats, mime) || !picked.size || picked.size > maxImage) {
        throw new Error('12 MB以下のJPEG・PNG・WebP・HEIC画像を選択してください。');
      }
      const file = picked.type === mime ? picked : new File([picked], picked.name, { type: mime });
      alertUser('レシート画像を処理しています。');
      if (repository.mode === 'local') {
        const scan = await repository.scan(file);
        openDraft(scan.id, scan.draft);
      } else {
        try { await repository.enqueue(file); } finally { render(); }
        await refreshJobs();
        alertUser('画像を登録しました。読み取りが終わると結果が表示されます。');
      }
    } else if (action === 'receipt') {
      updateDraft(form);
      if (!draft.store.trim() || draft.items.length === 0 || draft.items.some(item => !item.name.trim())) {
        throw new Error('店名と明細の品名を入力してください。');
      }
      if (draft.items.some(item => item.category === 'food' && item.jan && !validJan(item.jan))) {
        throw new Error('JANコードを確認してください。商品バーコードの8桁または13桁です。');
      }
      const difference = updateAllocation();
      const foodAdjustment = difference ? draft.foodAdjustment : 0;
      if (foodAdjustment == null || (difference >= 0 && (foodAdjustment < 0 || foodAdjustment > difference)) ||
          (difference < 0 && (foodAdjustment > 0 || foodAdjustment < difference))) {
        throw new Error('差額の範囲内で食費に含める額を入力してください。');
      }
      const items = draft.items.map(item => ({ ...item, name: item.name.trim(),
        key: item.key || ingredientKey(item.name, catalog), jan: item.category === 'food' && item.jan ? item.jan : undefined }));
      const { foodAdjustmentEdited, foodAdjustmentProposed, ...receipt } = draft;
      await save(registerReceipt(getState(), { ...receipt, items, foodAdjustment }));
      draft = null;
      go('stock');
      alertUser('在庫と家計簿に登録しました。');
    } else if (action === 'meals') {
      await save({ ...getState(), meals: { ...getState().meals, [month]: Number(value('count')) } });
      alertUser('食事回数を保存しました。');
    }
    render();
  });
});

addEventListener('hashchange', () => {
  render(true);
  window.scrollTo(0, 0);
  refreshJobs().catch(() => {});
});

try {
  [catalog, master, recipes] = await Promise.all(['ingredients', 'foods', 'recipes'].map(async file => {
    const response = await fetch(new URL('./data/' + file + '.json', import.meta.url));
    if (!response.ok) throw new Error('データを読み取れませんでした。');
    return response.json();
  }));
  master = master.foods;
  await loadHome();
  render();
  refreshJobs().catch(() => {});
  ticker = setInterval(() => refreshJobs().catch(() => {}), 12_000);
  addEventListener('pagehide', () => clearInterval(ticker), { once: true });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register(new URL('./sw.js', import.meta.url)).catch(() => {});
} catch (error) {
  if (catalog && !repository.session && repository.mode === 'supabase') render();
  else app.innerHTML = '<p class="empty" role="alert">読み込めませんでした。ページを再読み込みしてください。</p>';
}
