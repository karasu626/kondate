import { appVersion, legalVersion, legalNames, legalBody, legalLinks, consentControl } from './legal.mjs';
import config from './config.js';
import { feedbackCsv, feedbackViews } from './feedback.mjs';
import { usageView } from './usage.mjs';
import { cookingAmount, privateCookingAmount, methodLiquids, scaledMethodLiquids } from './recipe-amounts.mjs';
import { requiredAllergens, allergyCategories, allergyChoiceLabel, dislikeChoices, unmatchedAllergies,
  restrictionsFromForm, restrictionsSummary, recipeAllergens, isDislikeChoice, unconfirmedMenuAllergies } from './allergy-settings.mjs';
import { Favorites, preferFavoriteRecipes } from './favorites.mjs';
import { familyBadge, familyRecipeDetail, familyRecipesForMenu, familyRecipeViews, editorBody, matchingIngredients, predictedBadge, recipePredictionValue,
  remainingRecipePredictions, removeRecipePredictionRow, omittedAllergenIngredients } from './family-recipes.mjs';
import { accountViews, inviteJoinError, buildInviteLink, displayDateTime, reconcilePeople, profileLinkCandidates, linkProfile, recoveryWaitSeconds, normalizeSignupInvite, signupInviteError } from './account.mjs';
import { resizeMealPhoto, mealShareChoice, mealSearchLinks, sharedPhotoViews } from './photo.mjs';
import { places, storageRule, remainingDays, estimateExpiry, freezeStock, printedWeight, receiptIngredientKey } from './shelf.mjs';
import { Local, Supabase, loadReceiptDrafts, saveReceiptDrafts } from './storage.mjs';
import { foodCategories, expenseCategories, manualCandidates, createManualItem, editedManualItem,
  addExpense, saveManualBatch, stockGroups } from './manual.mjs';
import { GOALS, NUTRIENTS, PANTRY_STAPLES, allergyMatches, ingredientKey, recommendations, recipeAllergyWarnings, recipeDislikeMatcher,
  registerReceipt, monthSummary, adultReference, membersForMenu, normalized, tokens, suggestedFoodTax, knownReceiptItem, validJan, delayedReceipt } from './model.mjs';

const app = document.querySelector('#app');
const nav = document.querySelector('#nav');
const notice = document.querySelector('#notice');
const repository = config.mode === 'supabase' ? new Supabase(config) : new Local();
const recoveryCooldownKey = 'kondate.recovery-cooldown.v1';
let recoveryDeadline = 0;

function recoveryWait() {
  try {
    const saved = Number(localStorage.getItem(recoveryCooldownKey));
    if (Number.isFinite(saved)) recoveryDeadline = Math.max(recoveryDeadline,saved);
  } catch { /* The in-memory cooldown still applies. */ }
  return recoveryWaitSeconds(recoveryDeadline);
}

function updateRecoveryButton() {
  const button = app.querySelector('[data-recovery-send]');
  if (!button) return;
  const remaining = recoveryWait();
  button.disabled = remaining > 0;
  const label = remaining ? `あと${remaining}秒` : '再設定メールを送る';
  if (button.textContent.trim() !== label) button.textContent = label;
}
const e = value => String(value ?? '').replace(/[&<>"']/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const decimal = value => value.toLocaleString('ja-JP', { maximumFractionDigits: 1 });
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tokyo' }).format(new Date());
const states = { queued: '読み取り中', running: '読み取り中', ready: '内容を確認', failed: '読み取り失敗' };
const sexChoices = { female: '女性', male: '男性', other: 'その他', private: '回答しない' };
const activityChoices = { low: '少なめ', medium: 'ふつう', high: '多め' };
const formats = { 'image/png': true, 'image/jpeg': true, 'image/webp': true, 'image/heic': true, 'image/heif': true };
const maxImage = 12 * 1024 * 1024;
let catalog, master, recipes, shelf, assetSources, categoryMap, home, draft, profileId, stockId, jobs = [];
let receiptWorkerDelayed = false;
let storageTab = 'cold';
let captureOpen = false;
let manualQuery = '';
let manualCategory = 'favorite';
let manualEntries = [];
let manualEditId = null;
let manualBatchId = null;
let expenseId = null;
let scanInProgress = false;
let previewUrl = '';
let previewId = '';
let activeLine = -1;
let jobEpoch = 0;
const pausedDrafts = new Map();
const allergyRoute = 'settings/allergies';
let month = today().slice(0, 7);
let busy = false;
let loadingList = false;
let noticeTimer;
const inviteKey = 'kondate.pending-invite';
const cloud = repository.mode === 'supabase';
let recoveryInfo = null;
let legalRequired = false;
let consentReturn = '';
let pendingInvite = cloud ? sessionStorage.getItem(inviteKey) ?? '' : '';
let issuedInvite, account, members, selectedMember, mealEditor;
let accountDeleteDetails;
let accountDeleteStep = 1;
let refreshInProgress = false;
let familyRows = [];
let familyLoaded = false;
let familyFilter = 'all';
let recipeQuery = '';
let myRecipesView = 'all';
let retiredRecipeIds = [];
let showRetirement = false;
let favoriteState;
let familySheet;
let familyEditor;
let measures;
let editing = false;
const actorId = () => repository.session?.user?.id;
const updateBanner = document.querySelector('#update-banner');
const hasOpenInput = () => busy || editing || app.querySelector('dialog[open]') || document.querySelector('dialog[open]');
app.addEventListener('input', event => { if (event.target.name !== 'recipe-search') editing = true; });
app.addEventListener('change', event => {
  if (event.target.name !== 'recipe-search' && event.target.matches('input, select, textarea')) editing = true;
});
updateBanner.querySelector('button').addEventListener('click', () => location.reload());
const cooked = new Map();
const photoUrls = new Map();
const sharedImages = new Map();
const downloadingShared = new Set();
let sharedRows = [];
let sharedRoute = '';
let sharedReview = null;
let sharedReviewActive = false;
let sharedReviewPage = 0;
let sharedAction = null;
let role;
let moderators = null;
let sharedRefresh = false;
let photoObserver;
let myFeedback = null;
let ownerFeedback = null;
let usageStats = null;
let newHouseholdInvite = null;
let usageFailed = false;
let usageRequest = 0;
let feedbackDetail;
let feedbackMatches = null;
let feedbackQuery = '';
let feedbackFilter = {kind:'',status:''};
let feedbackPage = 0;
let feedbackUnread = 0;
let pendingWithdrawal = null;
let feedbackUpload = null;
let feedbackAttempt = null;
const feedbackImages = new Map();
const pendingFeedbackImages = new Set();
const isModerator = () => role === 'owner' || role === 'moderator';

const path = () => location.hash.slice(1).split('/')[0] || 'menu';
const selection = () => location.hash.slice(1).split('/')[1] || '';
const go = route => { location.hash = route; };
const getState = () => home.state;
const title = name => `<header class="page-head"><h1>${name}</h1></header>`;
const icon = name => `<img class="icon" alt="" aria-hidden="true" src="./icons/${name}.svg">`;
const sectionRow = label => `<summary class="list-row detail-toggle"><span>${label}</span>${icon('chevron-right')}</summary>`;
const wordSegments = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('ja', {granularity:'word'}) : null;
const art = name => `<img class="food-art" alt="" aria-hidden="true" src="./art/${name}.svg">`;
const yen = value => '¥' + Math.round(value).toLocaleString('ja-JP');
const currentRule = item => shelf.rows.find(row => row.id === item.shelfId) ?? storageRule(shelf.rows, item.key, item.name);
const ingredientArt = item => {
  const key = item.key || ingredientKey(item.name, catalog);
  return art(assetSources.ingredientIllustrations[key] ?? currentRule(item).art);
};
const itemPlace = item => Object.hasOwn(places, item.storage) ? item.storage : 'cold';
const queuedJobs = () => jobs.filter(job => !getState().receipts.some(receipt => receipt.id === job.id));
const field = (label, control) => control.startsWith('<select')
  ? `<div class="field"><span>${label}</span>${control}
      <button class="choice-trigger" type="button" data-action="choose" aria-label="${label}" aria-haspopup="dialog">
        <span></span>${icon('chevron-right')}</button></div>`
  : `<label class="field"><span>${label}</span>${control}</label>`;
const options = (items, chosen) => Object.entries(items).map(([value, label]) =>
  `<option value="${e(value)}" ${String(chosen) === value ? 'selected' : ''}>${e(label)}</option>`).join('');
const select = (name, items, chosen, attrs = '') =>
  `<select name="${name}" hidden ${attrs}>${options(items, chosen)}</select>`;
const input = (name, value = '', attrs = '') => `<input name="${name}" value="${e(value)}" ${attrs}>`;
const named = (key, fallback = '') => catalog[key]?.[1] ??
  (key?.startsWith('family:') ? familyRows.flatMap(row => row.body?.ingredients ?? [])
    .find(row => normalized(row.name) === key.slice(7))?.name : undefined) ?? fallback;
const ingredientOptions = () => Object.fromEntries([['', '選んでください'],
  ...Object.entries(catalog).map(([key, [, label]]) => [key, label])]);
const empty = (description, action = '') => `<div class="empty"><p>${description}</p>${action}</div>`;
const accountUi = accountViews({ title, field, input, select, icon, escape: e });
const sharedUi = sharedPhotoViews({e,title,icon});
const feedbackUi = feedbackViews({e,title,icon,field,select,dateTime:displayDateTime});

function alertUser(message, error = false) {
  const dialog = app.querySelector('dialog[open]');
  if (error && dialog) {
    const existing = dialog.querySelector('[data-dialog-error]');
    const feedback = existing ?? document.createElement('p');
    feedback.dataset.dialogError = '';
    feedback.className = 'keep-note';
    feedback.setAttribute('role', 'alert');
    feedback.textContent = message;
    if (!existing) dialog.append(feedback);
    return;
  }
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
      throw new Error('保存できませんでした。最新の家族のデータを取得しました。入力内容を確認して再度保存してください。');
    }
    throw error;
  }
}

async function loadHome(snapshot, roster) {
  const next = cloud ? await repository.openWithPeople(reconcilePeople, snapshot, roster) : await repository.open();
  const actor = repository.session?.user?.id;
  const changed = !home || !next || home.id !== next.id || (favoriteState && favoriteState.actor !== actor);
  if (changed) clearSharedData();
  home = next;
  if (home && changed) {
    for (const item of loadReceiptDrafts(localStorage,home.id ?? 'local',actor ?? 'local')) pausedDrafts.set(item.id,item);
  }
  if (home) {
    const before = pausedDrafts.size;
    for (const receipt of home.state.receipts) pausedDrafts.delete(receipt.id);
    if (pausedDrafts.size !== before) flushReceiptDrafts();
  }
  if (cloud && home && actor && !favoriteState) {
    favoriteState = new Favorites(repository,localStorage,actor,home.id);
  }
}

function legalScreen(page) {
  const back = legalRequired ? 'accept-legal' : home ? 'settings' : 'login';
  const head = `<a class="back" href="#${back}">${icon('chevron-left')}戻る</a>` + title(legalNames[page]);
  return head + (page === 'about' ? `<div class="surface legal-document">
    <p>おうち献立</p><p>バージョン ${appVersion}</p><p>運営者 karasu</p>
    <a href="#settings/feedback">ご意見・直してほしいこと</a></div>` :
    `<article class="surface legal-document">${legalBody(page,e)}
      ${home && !legalRequired ? '<a href="#settings/feedback">ご意見・直してほしいこと</a>' : ''}</article>`);
}

function authScreen() {
  if (recoveryInfo) return accountUi.reset(recoveryInfo.email);
  if (legalRequired) return title('利用規約とプライバシーポリシー') +
    `<form class="surface settings-form" data-form="accept-legal">${legalLinks()}
      ${consentControl()}<div class="actions"><button class="primary">同意して続ける</button></div>
      <button class="list-row" type="button" data-action="logout">ログアウト</button></form>`;
  if (!repository.session) {
    if (path() === 'signup') return accountUi.signup(pendingInvite);
    if (path() === 'forgot') return accountUi.forgot(recoveryWait());
    return accountUi.login(pendingInvite);
  }
  if (cloud && location.hash === '#settings/account/delete') return accountUi.deletion(accountDeleteDetails,accountDeleteStep);
  if (path() === 'new-household') return accountUi.create();
  if (path() === 'join') return accountUi.join(pendingInvite);
  return accountUi.chooser() + '<a class="list-row screen-section surface" href="#settings/account/delete">アカウントを削除</a>';
}

const validInvite = /^[A-HJ-NP-Z2-9]{8}$/;
const publishedHome = 'https://karasu626.github.io/kondate/';

function rememberInvite(code) {
  pendingInvite = code;
  if (code) sessionStorage.setItem(inviteKey, code);
  else sessionStorage.removeItem(inviteKey);
}

function inviteLink(code) {
  return buildInviteLink(location.href, code);
}

async function consumeAuthLink() {
  if (!cloud) return false;
  const params = new URLSearchParams(location.hash.slice(1));
  if (location.hash.startsWith('#join=')) {
    const code = normalizeSignupInvite(params.get('join'));
    history.replaceState(null, '', code.length === 12 && !repository.session ? '#signup' : '#join');
    if (!code) {
      rememberInvite('');
      alertUser(inviteJoinError.invalid_code, true);
      return false;
    }
    rememberInvite(code.length === 12 && repository.session ? '' : code);
    return true;
  }
  if (!params.has('access_token') && !params.has('error_code')) return false;
  history.replaceState(null, '', '#login');
  if (params.get('type') === 'recovery' && params.has('access_token')) {
    const token = params.get('access_token');
    try {
      const user = await repository.recoveryUser(token);
      recoveryInfo = { token, email: user.email };
      return true;
    } catch { /* An expired or invalid recovery link can be requested again. */ }
  }
  alertUser('リンクを確認できませんでした。パスワード再設定メールを再度リクエストしてください。', true);
  return false;
}

async function attemptJoin(code) {
  const normalized = code.trim().toUpperCase();
  if (!validInvite.test(normalized)) return 'invalid_code';
  const result = await repository.join(normalized);
  if (result === 'joined') {
    rememberInvite('');
    await loadHome();
    go('menu');
    alertUser('家族に参加しました。');
  }
  return result;
}

async function checkLegalConsent() {
  legalRequired = cloud && Boolean(repository.session) && !await repository.legalConsent(legalVersion);
  return !legalRequired;
}

async function completeSignIn() {
  if (!await checkLegalConsent()) {
    consentReturn = '';
    go('accept-legal');
    return;
  }
  await loadHome();
  if (pendingInvite.length === 12) rememberInvite('');
  if (pendingInvite) {
    const result = await attemptJoin(pendingInvite);
    if (result !== 'joined') {
      if (result === 'already_member') rememberInvite('');
      go(home ? 'menu' : 'join');
      alertUser(inviteJoinError[result] || '参加できませんでした。', true);
    }
  } else go(home ? 'menu' : 'household');
  refreshShared().catch(() => {});
}

function clearSharedData() {
  jobEpoch++;
  jobs = [];
  draft = null;
  profileId = null;
  stockId = null;
  clearManual();
  captureOpen = false;
  expenseId = null;
  members = null;
  issuedInvite = null;
  selectedMember = null;
  pausedDrafts.clear();
  receiptWorkerDelayed = false;
  cooked.clear();
  for (const url of sharedImages.values()) URL.revokeObjectURL(url);
  sharedImages.clear();
  sharedRows = [];
  sharedRoute = '';
  sharedReview = null;
  sharedAction = null;
  sharedReviewActive = false;
  sharedReviewPage = 0;
  role = undefined;
  moderators = null;
  myFeedback = null;
  clearOwnerFeedback();
  clearUsage();
  clearFeedbackUpload();
  pendingWithdrawal = null;
  feedbackAttempt = null;
  for (const url of feedbackImages.values()) URL.revokeObjectURL(url);
  feedbackImages.clear();
  familyRows = [];
  familyLoaded = false;
  familyFilter = 'all';
  recipeQuery = '';
  myRecipesView = 'all';
  showRetirement = false;
  favoriteState?.close();
  favoriteState = null;
  familySheet = null;
  closeFamilyEditor();
  for (const url of photoUrls.values()) URL.revokeObjectURL(url);
  photoUrls.clear();
  closeMealEditor();
  releasePreview();
}

async function changeMealPhoto(editor, deleting = false) {
  const current = cooked.get(editor.recipe)?.photo_path ?? null;
  const replacement = !deleting && editor.file ? await repository.uploadPhoto(editor.file) : null;
  const changing = deleting || Boolean(replacement);
  try {
    let record = await repository.recordRecipe(editor.recipe, changing, current, replacement);
    if (changing && !editor.photoOnly) record = await repository.recordRecipe(editor.recipe);
    cooked.set(editor.recipe, record);
  } catch (error) {
    if (replacement) await repository.deletePhoto(replacement).catch(() => {});
    await refreshCooked().catch(() => {});
    throw error;
  }
  if (changing && current) {
    try { await repository.deletePhoto(current); }
    catch { alertUser('表示は更新されました。以前の写真を保存先から削除できませんでした。', true); }
  }
  const shouldShare = replacement && !editor.photoOnly && editor.share;
  closeMealEditor();
  render();
  if (shouldShare) {
    try {
      const file = await resizeMealPhoto(editor.original ?? editor.file, 'shared');
      if (!await repository.shareRecipePhoto(editor.recipe,file)) {
        alertUser('家族の記録に保存しました。いまは共有できません。', true);
      } else alertUser('みんなのレシピ写真に追加しました。');
    } catch {
      alertUser('家族の記録に保存しました。いまは共有できません。', true);
    }
  }
  closeMealEditor();
  await Promise.allSettled([refreshCooked(),refreshSharedPhotos()]);
  render();
}

function copyInvite(text, selector = '#share-link') {
  return work(async () => {
    try {
      await navigator.clipboard.writeText(text);
      alertUser('コピーしました。');
    } catch {
      const link = document.querySelector(selector);
      if (!link) throw new Error('リンクをコピーできませんでした。');
      link.focus();
      link.select();
      alertUser('選択したリンクをコピーしてください。');
    }
  });
}

async function loadAccountDelete() {
  const hash = location.hash;
  const actor = actorId();
  const [profile,role,roster] = await Promise.all([
    repository.account(),repository.role(),home ? repository.members() : Promise.resolve([]),
  ]);
  if (location.hash !== hash || actorId() !== actor) return;
  accountDeleteDetails = {email:profile.email,role,members:roster};
  render();
}

async function loadSettingsRoute() {
  if (cloud && !home && repository.session && !legalRequired && location.hash === '#settings/account/delete') {
    await loadAccountDelete();
    return;
  }
  if (!cloud || !home || path() !== 'settings') return;
  const screen = selection();
  const active = home.id;
  if (screen === 'usage') {
    await loadUsage();
    return;
  }
  if (screen === 'feedback') {
    await loadFeedbackRoute();
    return;
  }
  if (!screen || ['photo-review','moderators','feedback-inbox'].includes(screen)) {
    const updated = await repository.role().catch(() => null);
    if (home?.id !== active || path() !== 'settings' || selection() !== screen) return;
    const changed = role !== updated;
    role = updated;
    if (role === 'owner' && (!screen || screen === 'feedback-inbox')) {
      if (screen === 'feedback-inbox') await loadFeedbackRoute();
      else {
        feedbackUnread = await repository.unreadFeedback().catch(() => 0);
        if (home?.id === active && path() === 'settings' && !selection() && !hasOpenInput()) render();
      }
    } else if (screen === 'photo-review' && isModerator()) {
      await refreshPhotoReview();
    } else if (screen === 'moderators' && role === 'owner') {
      moderators = await repository.moderators();
      if (home?.id === active && selection() === screen && !hasOpenInput()) render();
    } else if (changed && !hasOpenInput()) render();
    return;
  }
  if (screen === 'members') {
    try {
      const rows = await repository.members();
      if (home?.id === active) members = rows;
    } catch (error) {
      alertUser(error.message, true);
      return;
    }
  } else if (screen === 'account') {
    if (location.hash === '#settings/account/delete') {
      await loadAccountDelete();
      return;
    }
    try {
      const user = await repository.account();
      if (home?.id === active) account = user;
    } catch (error) {
      alertUser(error.message, true);
      return;
    }
  } else return;
  if (home?.id === active && path() === 'settings' && selection() === screen) render();
}

function mealArt(recipe) {
  return `<div class="meal-frame" data-meal-id="${recipe.id}">
    <div class="hero-art">${recipe.ingredients.slice(0,3).map(ingredientArt).join('')}</div>
    <img class="meal-photo" alt="${e(recipe.name)}の写真" hidden></div>`;
}

function searchOptions(recipe) {
  const { cookpad, kurashiru } = mealSearchLinks(recipe.name);
  return `<section class="screen-section surface">
    <a class="list-row" href="${e(cookpad)}" target="_blank" rel="noopener noreferrer">クックパッドで見る${icon('chevron-right')}</a>
    <a class="list-row" href="${e(kurashiru)}" target="_blank" rel="noopener noreferrer">クラシルで見る${icon('chevron-right')}</a></section>`;
}

function cookedActions(recipe) {
  const record = cooked.get(recipe.id);
  const editor = mealEditor?.recipe === recipe.id ? mealEditor : null;
  return `<div class="screen-section surface">
    ${record ? `<p class="list-row muted">作った日時　${e(displayDateTime(record.cooked_at))}</p>` : ''}
    <button type="button" class="list-row" data-action="open-meal" data-id="${recipe.id}">
      <span>作った</span>${icon('chevron-right')}</button>
    ${record?.photo_path ? `<button type="button" class="list-row" data-action="edit-meal" data-id="${recipe.id}"><span>写真を差し替える・削除する</span>${icon('chevron-right')}</button>` : ''}
    </div>` + (editor ? `<dialog class="sheet" aria-labelledby="meal-sheet-title"><div class="sheet-head">
    <h2 id="meal-sheet-title">${editor.photoOnly ? '料理の写真' : '作った料理を記録'}</h2>
    <button class="icon-button" type="button" data-action="close-meal" aria-label="閉じる">${icon('x')}</button></div>
    <form data-form="meal" class="settings-form">
      ${editor.preview ? `<img class="meal-photo" alt="選んだ写真" src="${e(editor.preview)}">` : ''}
      <input type="file" id="meal-camera" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" capture="environment" hidden>
      <input type="file" id="meal-gallery" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif" hidden>
      <button type="button" class="list-row" data-action="take-meal">${icon('camera')}<span>写真を撮る</span>${icon('chevron-right')}</button>
      <button type="button" class="list-row" data-action="pick-meal">${icon('plus')}<span>写真を選ぶ</span>${icon('chevron-right')}</button>
      ${editor.photoOnly ? '' : mealShareChoice(editor.share)}
      <div class="actions"><button class="primary" ${editor.photoOnly && !editor.file ? 'disabled' : ''}>保存する</button>
      ${editor.photoOnly && record?.photo_path ? `<button type="button" class="quiet" data-action="confirm-photo-delete">写真を削除する</button>` : ''}
      ${editor.deleting ? `<p>この写真を削除しますか？</p><button type="button" class="quiet" data-action="delete-photo">削除する</button>` : ''}</div>
    </form></dialog>` : '');
}

function closeMealEditor() {
  if (mealEditor?.preview) URL.revokeObjectURL(mealEditor.preview);
  mealEditor = null;
}

const recipePhoto = id => familyRows.find(row => row.id === id)?.photo_path ?? cooked.get(id)?.photo_path;

function applyPhotoUrls() {
  for (const frame of app.querySelectorAll('[data-meal-id]')) {
    const path = recipePhoto(Number(frame.dataset.mealId));
    const shared = frame.closest('.recipe-detail') && app.querySelector('#shared-recipe-gallery') &&
      sharedRoute === selection() ? sharedRows[0] : null;
    const url = photoUrls.get(path) ?? sharedImages.get(shared?.id);
    const photo = frame.querySelector('.meal-photo');
    const fallback = frame.querySelector('.hero-art');
    if (fallback) fallback.hidden = Boolean(url);
    if (url) {
      if (photo.getAttribute('src') !== url) photo.src = url;
      photo.hidden = false;
    } else {
      photo.hidden = true;
      photo.removeAttribute('src');
    }
  }
}

const sharedName = id => recipes.find(recipe => recipe.id === id)?.name ?? '料理';

function visibleSharedPhotos(rows) {
  if (!rows.length) return rows;
  const ids = new Set(allergyMatches(recipes,getState().people,catalog).recipes.map(recipe=>recipe.id));
  return rows.filter(row=>ids.has(row.recipe_id));
}

function setSharedImage(image, url) {
  if (url) {
    if (image.getAttribute('src') !== url) image.src = url;
    image.hidden = false;
  } else {
    image.removeAttribute('src');
    image.hidden = true;
  }
}

async function fetchSharedImage(id) {
  if (sharedImages.has(id) || downloadingShared.has(id)) return;
  const epoch = jobEpoch;
  downloadingShared.add(id);
  try {
    const file = await repository.downloadSharedPhoto(id);
    if (epoch === jobEpoch && [...sharedRows,...(sharedReview ?? [])].some(row => row.id === id)) {
      sharedImages.set(id,URL.createObjectURL(file));
      applyPhotoUrls();
      for (const image of app.querySelectorAll('[data-shared-photo],[data-shared-thumbnail]')) {
        if (image.dataset.sharedPhoto === id) setSharedImage(image,sharedImages.get(id));
      }
    }
  } catch { /* Unavailable images use the existing recipe artwork. */ }
  finally { downloadingShared.delete(id); }
}

function wireSharedPhotos() {
  photoObserver?.disconnect();
  photoObserver = new IntersectionObserver(entries => {
    for (const {target,isIntersecting} of entries) {
      const image = target.querySelector('[data-shared-photo]');
      if (isIntersecting && image?.dataset.sharedPhoto) fetchSharedImage(image.dataset.sharedPhoto);
    }
  }, {root:app,rootMargin:'144px'});
  const thumbnails = sharedRoute === 'recipes' ? new Map(sharedRows.map(row=>[String(row.recipe_id),row.id])) : new Map();
  for (const image of app.querySelectorAll('[data-shared-thumbnail]')) {
    image.dataset.sharedPhoto = thumbnails.get(image.dataset.sharedThumbnail) ?? '';
  }
  for (const image of app.querySelectorAll('[data-shared-photo]')) {
    const id = image.dataset.sharedPhoto;
    setSharedImage(image,sharedImages.get(id));
    if (id && !sharedImages.has(id)) photoObserver.observe(image.parentElement);
  }
}

function updateGallery() {
  const gallery = app.querySelector('#shared-recipe-gallery');
  if (!gallery) return;
  const rows = sharedRoute === selection() ? sharedRows : [];
  const next = JSON.stringify(rows);
  if (gallery.dataset.rows !== next) {
    const scroll = gallery.querySelector('.shared-gallery')?.scrollLeft ?? 0;
    gallery.dataset.rows = next;
    gallery.innerHTML = sharedUi.gallery(rows);
    const list = gallery.querySelector('.shared-gallery');
    if (list) list.scrollLeft = scroll;
  }
}

function pruneSharedImages() {
  const active = new Set([...sharedRows,...(sharedReview ?? [])].map(row => row.id));
  for (const [id,url] of sharedImages) if (!active.has(id)) {
    URL.revokeObjectURL(url);
    sharedImages.delete(id);
  }
}

async function refreshSharedPhotos() {
  if (!cloud || !home || path() !== 'menu' || sharedRefresh || document.hidden) return;
  const route = selection();
  const recipe = app.querySelector('#shared-recipe-gallery') ? Number(route) : null;
  if (route !== 'recipes' && recipe == null) return;
  const epoch = jobEpoch;
  sharedRefresh = true;
  try {
    const response = await repository.sharedRecipePhotos(recipe);
    if (epoch !== jobEpoch || path() !== 'menu' || selection() !== route) return;
    const rows = visibleSharedPhotos(response);
    if (sharedRoute === route && JSON.stringify(sharedRows) === JSON.stringify(rows)) return;
    sharedRoute = route;
    sharedRows = rows;
    pruneSharedImages();
    updateGallery();
    wireSharedPhotos();
    applyPhotoUrls();
    if (recipe && rows[0]) await fetchSharedImage(rows[0].id);
  } finally { sharedRefresh = false; }
}

async function refreshRole() {
  if (!cloud || !home || path() !== 'settings' || document.hidden) return;
  const epoch = jobEpoch;
  const updated = await repository.role();
  if (epoch !== jobEpoch || path() !== 'settings' || updated === role) return;
  role = updated;
  if (!isModerator()) {
    sharedReview = null;
    sharedAction = null;
    pruneSharedImages();
  }
  if (role !== 'owner') {
    moderators = null;
    clearOwnerFeedback();
    clearUsage();
    pruneFeedbackImages();
  }
  if (selection() === 'usage' && role === 'owner') await loadUsage();
  else if (!hasOpenInput() || ['photo-review','moderators','feedback-inbox','usage'].includes(selection())) render();
}

function clearUsage() {
  usageRequest++;
  newHouseholdInvite = null;
  usageStats = null;
  usageFailed = false;
}

async function loadUsage(background = false) {
  if (background) usageRequest++;
  else clearUsage();
  const request = usageRequest;
  const active = () => request === usageRequest && path() === 'settings' && selection() === 'usage';
  if (!background) {
    const updated = await repository.role().catch(() => null);
    if (!active()) return;
    role = updated;
    render();
  }
  if (role !== 'owner') return;
  try {
    const stats = await repository.usageStats();
    if (!active() || role !== 'owner') return;
    usageStats = stats;
    usageFailed = false;
  } catch (error) {
    if (!active()) return;
    if (error.status === 401 || error.status === 403) {
      role = null;
      clearUsage();
    } else usageFailed = true;
  }
  const details = background && app.querySelector('.usage-capacity details');
  const expanded = details?.open;
  const focused = details && details.contains(document.activeElement);
  render();
  const refreshed = app.querySelector('.usage-capacity details');
  if (expanded && refreshed) refreshed.open = true;
  if (focused) refreshed?.querySelector('summary').focus({preventScroll:true});
}

async function refreshPhotoReview() {
  const epoch = jobEpoch;
  const active = sharedReviewActive;
  const page = sharedReviewPage;
  const rows = await repository.reviewRecipePhotos(active,page);
  if (epoch !== jobEpoch || selection() !== 'photo-review' || active !== sharedReviewActive || page !== sharedReviewPage) return;
  sharedReview = rows;
  pruneSharedImages();
  render();
}

const feedbackItem = () => location.hash.split('/')[2] || '';

function clearOwnerFeedback() {
  ownerFeedback = null;
  feedbackDetail = undefined;
  feedbackMatches = null;
  feedbackQuery = '';
  feedbackFilter = {kind:'',status:''};
  feedbackPage = 0;
  feedbackUnread = 0;
}

function clearFeedbackUpload() {
  if (feedbackUpload) URL.revokeObjectURL(feedbackUpload.url);
  feedbackUpload = null;
}

function updateFeedbackPreview() {
  const preview = app.querySelector('.feedback-preview');
  if (!preview) return;
  preview.hidden = !feedbackUpload;
  setSharedImage(preview.querySelector('img'), feedbackUpload?.url);
}

function pruneFeedbackImages() {
  const paths = new Set([...(myFeedback ?? []),feedbackDetail].filter(Boolean).map(row=>row.attachment));
  for (const [path,url] of feedbackImages) if (!paths.has(path)) {
    URL.revokeObjectURL(url);
    feedbackImages.delete(path);
  }
}

function showFeedbackImages() {
  const epoch = jobEpoch;
  for (const image of app.querySelectorAll('[data-feedback-image]')) {
    const path = image.dataset.feedbackImage;
    const cached = feedbackImages.get(path);
    if (cached) setSharedImage(image,cached);
    else if (!pendingFeedbackImages.has(path)) {
      pendingFeedbackImages.add(path);
      repository.downloadFeedback(path).then(blob=>{
        if (epoch !== jobEpoch || ![...(myFeedback ?? []),feedbackDetail].some(row=>row?.attachment===path)) return;
        const url = URL.createObjectURL(blob);
        feedbackImages.set(path,url);
        for (const current of app.querySelectorAll('[data-feedback-image]')) {
          if (current.dataset.feedbackImage === path) setSharedImage(current,url);
        }
      }).catch(()=>{}).finally(()=>pendingFeedbackImages.delete(path));
    }
  }
}

async function loadFeedbackRoute(force = false) {
  const hash = location.hash;
  const epoch = jobEpoch;
  const active = () => location.hash === hash && epoch === jobEpoch;
  if (selection() === 'feedback') {
    const list = await repository.myFeedback();
    if (!active()) return;
    myFeedback = list;
  } else if (selection() === 'feedback-inbox' && role === 'owner') {
    if (feedbackItem()) {
      const selected = feedbackItem();
      const row = /^[0-9a-f-]{36}$/.test(selected) ? await repository.openFeedback(selected) : null;
      if (!active() || role !== 'owner') return;
      feedbackDetail = row;
    } else {
      const list = await repository.ownerFeedback(feedbackFilter.kind,feedbackFilter.status,feedbackPage);
      if (!active() || role !== 'owner') return;
      ownerFeedback = list;
    }
  }
  pruneFeedbackImages();
  if (active() && (force || !hasOpenInput())) render();
}

async function downloadFeedbackCsv() {
  const records = [];
  for (let page = 0; ; page++) {
    const rows = await repository.ownerFeedback(feedbackFilter.kind,feedbackFilter.status,page);
    records.push(...rows);
    if (rows.length < 40) break;
  }
  const url = URL.createObjectURL(new Blob([feedbackCsv(records)],{type:'text/csv;charset=utf-8'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'kondate-feedback-' + today() + '.csv';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),5000);
  alertUser(`CSVを書き出しました（${records.length}件）。`);
}

async function refreshCooked() {
  const epoch = jobEpoch;
  const rows = await repository.cookedRecipes();
  if (epoch !== jobEpoch) return;
  const orderChanged = rows.length !== cooked.size ||
    rows.some(row => row.cooked_at !== cooked.get(row.recipe_id)?.cooked_at);
  cooked.clear();
  for (const row of rows) cooked.set(row.recipe_id,row);
  if (orderChanged && path() === 'menu' && !selection() && !hasOpenInput()) render();
  const alive = new Set([...rows, ...familyRows].map(row => row.photo_path));
  for (const [path, url] of photoUrls) {
    if (!alive.has(path)) { URL.revokeObjectURL(url); photoUrls.delete(path); }
  }
  await Promise.all([...app.querySelectorAll('[data-meal-id]')].map(async frame => {
    const path = recipePhoto(Number(frame.dataset.mealId));
    if (!path || photoUrls.has(path)) return;
    try {
      const image = await repository.downloadPhoto(path);
      if (epoch === jobEpoch && !photoUrls.has(path) &&
          [...cooked.values(), ...familyRows].some(record => record.photo_path === path)) photoUrls.set(path, URL.createObjectURL(image));
    } catch { /* A missing or revoked image uses the ingredient illustrations. */ }
  }));
  if (epoch === jobEpoch) applyPhotoUrls();
}

async function refreshShared() {
  if (!cloud || !home || refreshInProgress || recoveryInfo) return;
  refreshInProgress = true;
  const id = home.id;
  const epoch = jobEpoch;
  try {
    const latest = await repository.readHousehold();
    if (epoch !== jobEpoch) return;
    if (!latest || latest.id !== id) {
      await loadHome();
      if (!home) go('household');
      render();
      return;
    }
    if (!hasOpenInput()) {
      const roster = await repository.members();
      const people = reconcilePeople(latest.state.people ?? [], roster);
      if (epoch !== jobEpoch) return;
      if (!hasOpenInput() && (latest.revision > home.revision || people !== latest.state.people)) {
        await loadHome(latest, roster);
        if (!hasOpenInput() && ['settings','menu','stock','budget'].includes(path())) render();
      }
    }
    await Promise.all([refreshJobs(), refreshCooked(), refreshFamilyRecipes(), syncFavorites()]);
  } catch (error) {
    if (repository.session) throw error;
    home = null;
    clearSharedData();
    go('login');
    render();
  } finally {
    refreshInProgress = false;
  }
}

function receiptsNotice() {
  const count = queuedJobs().filter(job => job.status === 'ready').length +
    [...pausedDrafts.keys()].filter(id => !jobs.some(job => job.id === id)).length;
  return count ? `<a class="notice-link list-row" href="#receipt">${icon('clipboard-list')}
    <span>レシートの確認が${count}件あります</span>${icon('chevron-right')}</a>` : '';
}

function onboarding() {
  const state = getState();
  if (state.onboardingDone || (state.people.length && state.receipts.length)) return '';
  return `<section class="surface start-guide"><h2>はじめに</h2><ol>
    <li><a class="list-row" href="#settings/family">${icon(state.people.length ? 'check' : 'users')}
      <span>家族を登録する</span>${icon('chevron-right')}</a></li>
    <li><a class="list-row" href="#receipt">${icon(state.receipts.length ? 'check' : 'camera')}
      <span>レシートを撮る</span>${icon('chevron-right')}</a></li>
    <li><button class="list-row" data-action="finish-guide">${icon('utensils')}
      <span>献立を見る</span>${icon('chevron-right')}</button></li></ol>
    <button class="quiet" data-action="finish-guide">閉じる</button></section>`;
}

function closeFamilyEditor() {
  if (familyEditor?.upload?.url) URL.revokeObjectURL(familyEditor.upload.url);
  familyEditor = null;
}

function privateViews() { return familyRecipeViews({ e, icon, field, input, select, title, catalog }); }

async function refreshFamilyRecipes(force = false) {
  const epoch = jobEpoch;
  const rows = await repository.familyRecipes();
  if (epoch !== jobEpoch) return;
  if (familyLoaded && !force && JSON.stringify(rows) === JSON.stringify(familyRows)) return;
  const current = selection();
  const prior = familyRows.find(row => current === 'import-' + row.id);
  familyRows = rows;
  familyLoaded = true;
  if (path() !== 'menu' || busy || familyEditor || familySheet) return;
  const nowReady = rows.some(row => current === 'import-' + row.id && ['review','failed'].includes(row.status));
  if (!current || current === 'recipes' || /^\d+$/.test(current) || current.startsWith('edit-') ||
      (current.startsWith('import-') && (!prior || nowReady))) render();
  if (app.querySelector('[data-meal-id]')) await refreshCooked();
}

function openFamilyEditor(row, route) {
  if (familyEditor?.route !== route) {
    closeFamilyEditor();
    const data = row?.body;
    const markers = row?.status === 'saved'
      ? Object.fromEntries((Array.isArray(data?.predictedFields) ? data.predictedFields : [])
        .filter(path => typeof path === 'string').map(path => [path, '']))
      : data?.predictions ?? {};
    familyEditor = { row, route, body: {
      name: data?.name ?? '', category: data?.category ?? 'main', servings: data?.servings ?? '',
      minutes: data?.minutes ?? '', ingredients: data?.ingredients?.length ? structuredClone(data.ingredients) : [{ name:'', amount:'' }],
      steps: data?.steps?.length ? [...data.steps] : [''],
    }, predictions: {}, lastPrediction: null };
    familyEditor.predictions = Object.fromEntries(Object.entries(markers).filter(([path, original]) =>
      typeof original === 'string' && recipePredictionValue(familyEditor.body,path) != null));
  }
  return privateViews().editor(familyEditor, familySheet === 'delete');
}

function captureFamilyEditor() {
  const form = app.querySelector('[data-form="private-recipe"]');
  if (!familyEditor || !form) return;
  const checked = form.elements.confirmed?.checked;
  const edited = editorBody(form);
  familyEditor.predictions = remainingRecipePredictions(familyEditor.predictions, familyEditor.body, edited);
  familyEditor.body = edited;
  familyEditor.confirmed = checked;
}

function renderFamilyEditor() {
  render();
  if (familyEditor?.confirmed) app.querySelector('[name="confirmed"]').checked = true;
}

function updateRecipeCandidates(input) {
  const row = input.closest('.private-ingredient');
  const warning = row.querySelector('.recipe-warning');
  warning.hidden = !(familyEditor?.row && familyEditor.row.status !== 'saved' &&
    input.value.trim() && !ingredientKey(input.value,catalog));
  const box = row.querySelector('.recipe-candidates');
  const hits = matchingIngredients(input.value,catalog);
  box.innerHTML = hits.map(({ key, name }) => `<li><button type="button" class="list-row"
    data-action="private-use-ingredient" data-id="${e(key)}">${e(name)}</button></li>`).join('');
  box.hidden = !hits.length;
}

function modifyFamilyRows(key, index) {
  captureFamilyEditor();
  const rows = familyEditor.body[key];
  if (index == null) rows.push(key === 'steps' ? '' : {name:'',amount:''});
  else if (rows.length > 1) {
    rows.splice(index,1);
    familyEditor.predictions = removeRecipePredictionRow(familyEditor.predictions,key,index);
    familyEditor.lastPrediction = null;
  }
  renderFamilyEditor();
  if (index == null) [...app.querySelectorAll(key === 'steps' ? '[name="step"]' : '[name="ingredient"]')].at(-1)?.focus();
}

function updateEditedPrediction(target) {
  const field = target.closest('[data-prediction-field]');
  if (!field?.hasAttribute('data-predicted') || !familyEditor) return;
  const path = field.dataset.predictionField;
  const value = recipePredictionValue(editorBody(target.form),path);
  if (String(value) === String(recipePredictionValue(familyEditor.body,path))) return;
  delete familyEditor.predictions[path];
  field.removeAttribute('data-predicted');
  field.querySelector('[data-prediction-mark]')?.remove();
  const count = Object.keys(familyEditor.predictions).length;
  const label = app.querySelector('[data-prediction-count]');
  if (label) label.textContent = count;
  const next = app.querySelector('[data-action="private-next-prediction"]');
  if (next) next.hidden = count === 0;
}

function nextRecipePrediction() {
  const fields = [...app.querySelectorAll('[data-predicted]')];
  if (!familyEditor || !fields.length) return;
  const index = fields.findIndex(field => field.id === familyEditor.lastPrediction);
  const selected = fields[(index+1) % fields.length];
  familyEditor.lastPrediction = selected.id;
  selected.scrollIntoView({ block:'center' });
  selected.querySelector('input, textarea, .choice-trigger')?.focus({ preventScroll:true });
}

function mealFacts(recipe) {
  return `<p class="facts">${recipe.minutes ? `<span>${recipe.minutes}分</span>` : ''}${recipe.nutrients.kcal == null ? '' :
    `<span>1人分 ${Math.round(recipe.nutrients.kcal)}kcal</span>`}
    ${recipe.coverage.some(item => item.thaw) ? `<span>${icon('snowflake')} 解凍が必要</span>` : ''}</p>`;
}

function menuChoices(withAllergyNotice = false) {
  const cookedAt = Object.fromEntries([...cooked].map(([id, detail]) => [id, detail.cooked_at]));
  const family = familyRecipesForMenu(familyRows, catalog, master, measures);
  const all = [...recipes, ...family.recipes];
  const state = getState();
  const result = recommendations(all,state,family.catalog,master,today(),{cookedAt,knownCatalog:catalog});
  if (withAllergyNotice && !result.uncertain.length && state.people.some(person=>person.allergies?.length)) {
    result.excludedAllergies = all.length - allergyMatches(all,state.people,family.catalog,catalog).recipes.length;
  }
  return result;
}

function ingredientStrip(recipe) {
  const available = recipe.using.filter(item => item.enough);
  return available.length ? `<ul class="ingredient-strip plain" aria-label="使える食材">
    ${available.map(item => `<li>${ingredientArt(item)}<small>${e(named(item.key))}</small></li>`).join('')}</ul>` : '';
}

function expiryText(days) {
  if (days == null) return '<span class="muted">要確認</span>';
  if (days < 0) return '<span class="urgent">期限切れ（目安）</span>';
  return `<span class="${days === 0 ? 'urgent' : days <= 3 ? 'due-soon' : ''}">${days === 0 ? '今日まで' : `あと${days}日`}</span>`;
}

function expiryHints(recipe) {
  const urgent = recipe.using.filter(item => item.soon);
  return urgent.length ? `<div class="recipe-expiry"><p>期限が近い食材</p><ul class="plain">${urgent.map(item => {
    const days = remainingDays(item.expiry, today());
    return `<li><span>${e(named(item.key))}</span> ${expiryText(days)}</li>`;
  }).join('')}</ul></div>` : '';
}

const favoriteRecipes = () => favoriteState?.entries ?? new Map();

function heartButton(recipe, pressed = favoriteRecipes().has(recipe.id)) {
  if (!favoriteState) return '';
  return `<button type="button" class="icon-button favorite-button" data-action="toggle-favorite"
    data-id="${recipe.id}" aria-label="お気に入り ${e(recipe.name)}" aria-pressed="${pressed}">
    <span class="favorite-heart" aria-hidden="true"></span></button>`;
}

function updateFavoritesScreen(focusId) {
  if (path() !== 'menu' || familySheet || familyEditor || mealEditor) return;
  const route = selection();
  if (!route || route === 'recipes') {
    const active = document.activeElement;
    const activeId = focusId ?? (active?.dataset.action === 'toggle-favorite' ? active.dataset.id : null);
    render();
    if (activeId != null) {
      const next = [...app.querySelectorAll('[data-action="toggle-favorite"]')].find(item => item.dataset.id === String(activeId));
      (next ?? app.querySelector('.my-recipes-switch [aria-pressed=true]'))?.focus({preventScroll:true});
    }
    return;
  }
  const button = app.querySelector('[data-action="toggle-favorite"]');
  if (button) button.setAttribute('aria-pressed',String(favoriteRecipes().has(Number(button.dataset.id))));
}

async function syncFavorites() {
  const state = favoriteState;
  if (!state || state.inProgress || !navigator.onLine) return;
  const order = () => [...state.entries].sort((a,b) => Date.parse(b[1])-Date.parse(a[1]))
    .map(([id]) => id).join(',');
  const before = order();
  let rejected;
  try {
    state.retireRecipes(retiredRecipeIds);
    rejected = await state.sync();
    if (state.retireRecipes(retiredRecipeIds)) rejected.push(...await state.sync());
  }
  catch { return; }
  if (state !== favoriteState) return;
  const onShelf = path()==='menu' && selection()==='recipes' && familyFilter==='mine';
  if (onShelf && state.takeRetirementNotice()) {
    showRetirement = true;
    updateFavoritesScreen();
  } else if (before !== order() || rejected.length) updateFavoritesScreen();
  if (rejected.length) alertUser('このレシピのお気に入りを反映できませんでした。',true);
}

function toggleFavorite(id) {
  if (!favoriteState) return;
  try {
    const added = favoriteState.toggle(id);
    updateFavoritesScreen(id);
    alertUser(added ? 'マイレシピに入れました' : 'マイレシピから外しました');
    syncFavorites().catch(() => {});
  } catch {
    alertUser('端末にお気に入りを保存できませんでした。',true);
  }
}

function dislikeChip(matches = []) {
  if (!matches.length) return '';
  const single = matches[0];
  const rawOnly = single.rawPeople?.length === single.people.length;
  const title = matches.length === 1 ? '苦手：' + (rawOnly ? single.rawLabel+'（生）' : single.label) : '苦手 ' + matches.length;
  const names = [...new Set(matches.flatMap(match=>match.people))].join('、');
  return `<span class="recipe-dislike"><strong>${e(title)}</strong> <span>${e(names)}</span></span>`;
}

function dislikeIngredient(matches, key, raw) {
  const match = matches.find(ingredient=>ingredient.key === key);
  if (!match) return '';
  const names = people=>people.map(name=>name+'さん').join('、');
  const rawPeople = match.rawPeople ?? [];
  const any = match.people.filter(name=>!rawPeople.includes(name));
  const lines = [any.length ? names(any)+'の苦手' : '',raw && rawPeople.length ? names(rawPeople)+'の苦手（生）' : ''].filter(Boolean);
  return lines.map(line=>`<small class="recipe-dislike">${e(line)}</small>`).join('');
}

function allergyBanner(warnings) {
  if (!warnings.length) return '';
  return `<aside class="recipe-allergy-banner" role="alert">${warnings.map(({name,matches,uncertain})=>
    (matches.length ? `<p>${e(name)}さんのアレルギー（${e(matches.join('、'))}）が入っています。</p>` : '') +
    (uncertain ? `<p>${e(name)}さんのアレルギーを確認できません。材料や原材料表示を確認してください。</p>` : '')
  ).join('')}</aside>`;
}

function recipeSuggestion(recipe, featured = false, favorite = false) {
  const missing = recipe.missing[0];
  const missingLabel = missing && (missing.present ? named(missing.key) + 'がもう少しあれば' : named(missing.key) + 'があれば');
  return `<a class="${featured ? 'hero surface fridge-hero' : 'list-row fridge-recipe'}" href="#menu/${recipe.id}">
    <div class="recipe-suggestion">
      ${ingredientStrip(recipe)}
      ${featured ? `<h3>${e(recipe.name)}</h3>` : `<strong>${e(recipe.name)}</strong>`}${recipe.custom ? familyBadge : ''} ${recipe.predictedFields?.length ? predictedBadge : ''}
      ${favorite ? '<span class="favorite-heart favorite-indicator" role="img" aria-label="お気に入り"></span>' : ''}
      ${missing ? `<span class="one-missing">${icon('plus')}${ingredientArt(missing)}<span>${e(missingLabel)}</span></span>` : ''}
      ${dislikeChip(recipe.dislikes)}${expiryHints(recipe)}${mealFacts(recipe)}
    </div>
    ${featured ? `<div class="fridge-photo" data-meal-id="${recipe.id}">
      <img class="meal-photo" alt="${e(recipe.name)}の写真" hidden></div>` : ''}
    ${icon('chevron-right')}</a>`;
}

function recipeSuggestions(items, favorites = new Map()) {
  return `<ul class="surface plain">${items.map(recipe => `<li>${recipeSuggestion(recipe,false,favorites.has(recipe.id))}</li>`).join('')}</ul>`;
}

function sharedThumbnail(item) {
  return cloud ? `<img alt="" class="shared-thumbnail" data-shared-thumbnail="${item.id}" hidden>` : '';
}

function recipeCollectionOptions() {
  const people = getState().people;
  const pending = familyRows.filter(row=>row.status === 'review' && Array.isArray(row.body?.ingredients) &&
    row.body.ingredients.length && row.body.ingredients.every(item=>item?.name?.trim?.()))
    .map(row=>({...row,status:'saved'}));
  const family = familyRecipesForMenu([...familyRows,...pending],catalog,master,measures);
  const publicRecipes = allergyMatches(recipes,people,catalog).recipes;
  const allowed = allergyMatches(family.recipes,people,family.catalog,catalog).recipes;
  const pendingIds = new Set(pending.map(row=>row.id));
  const saved = allowed.filter(recipe=>!pendingIds.has(recipe.id));
  const namedPending = new Set(allowed.filter(recipe=>pendingIds.has(recipe.id)).map(recipe=>recipe.id));
  const disliked = recipeDislikeMatcher(people,family.catalog);
  return { publicRecipes, saved, rows:familyRows, namedPending, filter:familyFilter, sheet:familySheet, cloud,
    myView:myRecipesView, favorites:favoriteRecipes(), heartButton, thumbnail:sharedThumbnail,
    retirement:showRetirement && familyFilter === 'mine', query:recipeQuery,
    disliked:item=>dislikeChip(disliked(item)) };
}

function updateRecipeSearch(value) {
  const results = app.querySelector('#recipe-collection-results');
  if (!results) return;
  recipeQuery = value;
  results.innerHTML = privateViews().collectionResults(recipeCollectionOptions());
  if (cloud) wireSharedPhotos();
}

function menuScreen() {
  const route = selection();
  if (route === 'recipes') return privateViews().collection(recipeCollectionOptions());
  if (retiredRecipeIds.includes(Number(route))) return title('このレシピは入れ替えました') +
    '<a class="button" href="#menu/recipes">レシピ集へ</a>';
  if (cloud && route === 'write-recipe') return openFamilyEditor(null, route);
  if (cloud && route === 'scan-recipe') return privateViews().photo();
  if (cloud && route === 'scan-wait') return privateViews().scanning();
  if (cloud && route.startsWith('import-')) {
    const row = familyRows.find(row => 'import-' + row.id === route && row.status !== 'saved');
    if (row?.status === 'uploading') {
      return privateViews().scanning(false, true);
    }
    if (row && ['review','failed'].includes(row.status)) return openFamilyEditor(row, route);
    return privateViews().scanning(familyLoaded && !row);
  }
  if (cloud && route.startsWith('edit-')) {
    const row = familyRows.find(row => 'edit-' + row.id === route && row.status === 'saved');
    if (row) return openFamilyEditor(row, route);
  }
  if (/^\d+$/.test(route)) {
    const state = getState();
    const id = Number(route);
    const built = recipes.find(recipe=>recipe.id === id);
    if (built) {
      const warnings = recipeAllergyWarnings(built,state.people,catalog);
      const people = state.people.map(person=>({...person,allergies:[]}));
      const detail = recommendations([built],{...state,people},catalog,master,today()).recipes[0];
      return recipeScreen(detail,warnings);
    }
    const family = familyRecipesForMenu(familyRows,catalog,master,measures);
    const saved = family.recipes.find(recipe=>recipe.id === id);
    if (saved) {
      const warnings = recipeAllergyWarnings(saved,state.people,family.catalog,catalog);
      const dislikes = recipeDislikeMatcher(state.people,family.catalog)(saved);
      return recipeScreen({...familyRecipeDetail(saved,family.catalog,master),dislikes},warnings);
    }
    return privateViews().scanning(familyLoaded || !cloud);
  }
  const result = menuChoices(!route);
  const unconfirmed = unconfirmedMenuAllergies(getState().people);
  const favorites = favoriteRecipes();
  const [first, ...others] = preferFavoriteRecipes(result.recipes.filter(recipe => recipe.missing.length === 0),favorites);
  const near = result.hasStock ? preferFavoriteRecipes(result.recipes.filter(recipe => recipe.missing.length === 1),favorites) : [];
  return `<header class="page-head private-head"><h1>献立</h1><a class="quiet" href="#menu/recipes">レシピ集</a></header>
    ${unconfirmed.length ? `<ul class="surface plain menu-allergy-review">${unconfirmed.map(person=>
      `<li class="list-row"><span>${e(person.name)}さんのアレルギーが<span class="allergy-confirm-word">未確認です</span></span>
      <a class="quiet" href="#${allergyRoute}/${encodeURIComponent(person.id)}">確認する</a></li>`).join('')}</ul>` : ''}
    ${result.excludedAllergies ? `<a class="list-row surface allergy-menu" href="#${allergyRoute}">${icon('shield')}
      <span>アレルギーのため${result.excludedAllergies}品を外しています</span>${icon('chevron-right')}</a>` : ''}
    <section class="screen-section fridge-menu" aria-labelledby="ready-heading">
    <h2 id="ready-heading">今あるもので作れる（${first ? others.length + 1 : 0}品）</h2>
    <div id="receipt-notice" aria-live="polite">${receiptsNotice()}</div>
    ${result.uncertain.length ? empty('照合できないアレルギーがあるため、献立を表示できません。',
      '<a class="button" href="#settings/allergies">アレルギーの登録を確認</a>') :
    first ? recipeSuggestion(first,true,favorites.has(first.id)) + (others.length ? recipeSuggestions(others,favorites) : '') :
      `<div class="surface menu-empty"><p>レシートを撮ると、作れる料理が出ます</p>
        <button class="primary" type="button" data-action="take-photo">${icon('camera')} レシートを撮る</button></div>`}
    </section>${near.length ? `<section class="screen-section"><h2>あと1つあれば作れる</h2>${recipeSuggestions(near,favorites)}</section>` : ''}
    ${onboarding()}`;
}

function stockRecipes(item) {
  const key = item.key || ingredientKey(item.name, catalog);
  const suggestions = menuChoices().recipes.filter(recipe => recipe.missing.length <= 1 &&
    recipe.using.some(ingredient => ingredient.key === key && ingredient.enough));
  const groups = [
    ['作れる', suggestions.filter(recipe => recipe.missing.length === 0)],
    ['あと1つ', suggestions.filter(recipe => recipe.missing.length === 1)],
  ];
  return `<section class="screen-section stock-recipes"><h2>この食材で作れる料理</h2>
    ${suggestions.length ? groups.map(([label, items]) => items.length ?
      `<h3>${label}</h3>${recipeSuggestions(items)}` : '').join('') :
      '<p class="muted">該当する料理はありません。</p>'}</section>`;
}

function nutrientSection(recipe) {
  const ref = membersForMenu(getState().people).map(adultReference).find(reference => reference?.kcal);
  const mealKcal = ref && Math.round(ref.kcal / 3);
  const ratios = { protein: ref?.protein, fat: 20, carbs: 50 };
  const kcal = recipe.nutrients.kcal == null ? null : Math.round(recipe.nutrients.kcal);
  return `<section class="screen-section"><h2>栄養（1人分）</h2><div class="surface nutrition">
    <p class="reading meal-energy"><small>1人分</small> ${kcal ?? '—'}${kcal == null ? '' : '<small>kcal</small>'}</p>
    ${mealKcal ? `<p class="nutrition-reference">1食の目安 ${mealKcal.toLocaleString('ja-JP')} kcal${kcal == null ? '' : `（${Math.round(kcal / mealKcal * 100)}%）`}</p>
    <p class="muted nutrition-columns">料理1人分 / 1食の目安</p>` : ''}
    <dl class="nutrition-list">${['protein','fat','carbs','fiber','saltEquivalent'].map(key => {
      const [label, unit] = NUTRIENTS[key];
      const actual = recipe.nutrients[key];
      const target = ref && Object.hasOwn(ratios, key) ? Math.round(ref.kcal * ratios[key] / 300 / (key === 'fat' ? 9 : 4)) : null;
      const amount = actual == null ? '—' : `${decimal(actual)}${target ? ' / ' + target : ''} ${unit}`;
      return `<div class="nutrient"><div><dt>${label}</dt><dd>${amount}</dd></div>
      ${target && actual != null ? `<progress aria-label="${label}の1食の目安に対する割合" value="${Math.min(actual, target)}" max="${target}"></progress>` : ''}</div>`;
    }).join('')}</dl>
    <details>${sectionRow('ほかの栄養')}<dl>${['folate','iron','calcium'].map(key => {
      const [label, unit] = NUTRIENTS[key];
      const actual = recipe.nutrients[key];
      return `<div class="nutrient"><div><dt>${label}</dt><dd>${actual == null ? '—' : `${decimal(actual)} ${unit}`}</dd></div></div>`;
    }).join('')}</dl></details>
    ${recipe.partialNutrition ? '<p class="muted">一部の材料は計算に入っていません</p>' : ''}
    <p class="muted">出典：日本食品標準成分表（八訂）増補2023年</p>
    </div></section>`;
}

function amountLabel({label,weight}) {
  return `<span class="recipe-amount"><span>${e(label)}</span>${weight? `<small>（約${e(weight)}）</small>`:''}</span>`;
}

function privateAmount(item) {
  return amountLabel(privateCookingAmount(item.key,item.amount,item.grams,measures));
}

function recipeScreen(recipe,warnings) {
  const servings = recipe.custom ? recipe.servings : membersForMenu(getState().people).length || recipe.servings;
  const row = familyRows.find(row => row.id === recipe.id);
  const scale = servings / recipe.servings;
  const present = new Set(recipe.coverage?.map(item=>item.key));
  const extraLiquids = recipe.custom ? [] : methodLiquids(recipe.steps,scale).filter(([key])=>!present.has(key));
  const fromCollection = location.hash.split('/')[2] === 'recipes';
  const back = fromCollection ? '<a class="back" href="#menu/recipes">'+icon('chevron-left')+'レシピ集</a>' :
    '<a class="back" href="#menu">'+icon('chevron-left')+'献立</a>';
  const banner = allergyBanner(warnings);
  return banner + (recipe.custom ? privateRecipeScreen(recipe,row,servings) : back +
    `<header class="page-head recipe-title recipe-detail-head"><h1 aria-label="${e(recipe.name)}">${[...(wordSegments?.segment(recipe.name) ?? [{segment:recipe.name}])]
      .map(({segment}) => `<span>${e(segment)}</span>`).join('')}</h1>${heartButton(recipe)}</header>` +
    `<div class="recipe-meta">${mealFacts(recipe)}</div><div class="surface recipe-detail">${mealArt(recipe)}</div>
    ${warnings.length ? '' : '<div id="shared-recipe-gallery"></div>'}
    ${cloud ? cookedActions(recipe) : ''}${nutrientSection(recipe)}
    <section class="screen-section"><h2>材料 <small>${servings}人分</small></h2><ul class="surface plain">
    ${recipe.coverage.map(item => `<li class="list-row"><span class="recipe-ingredient-name">${e(named(item.key))}${item.thaw ? ' <small class="muted">解凍が必要</small>' : ''}
      ${dislikeIngredient(recipe.dislikes,item.key,item.raw)}</span>
      ${amountLabel(['water','dashi'].includes(item.key) ? {label:Math.round(item.grams)+'ml'} :
        cookingAmount(item.key,item.grams,measures))}</li>`).join('')}
    ${extraLiquids.map(([key,label])=>`<li class="list-row"><span>${key==='water'?'水':'だし'}</span>${amountLabel({label})}</li>`).join('')}</ul>
    <p class="muted">アレルゲン　${e(recipeAllergens(recipe,catalog).join('、') || '登録項目なし')}。市販品は原材料表示も確認してください。</p></section>
    ${recipeMethod(recipe,scale)}
    ${searchOptions(recipe)}`);
}

function recipeMethod(recipe, scale = 1) {
  const tip = typeof recipe.tip === 'string' ? recipe.tip.trim() : '';
  return `<section class="screen-section"><h2>作り方</h2><ol class="surface steps">
    ${recipe.steps.map(step => `<li>${e(scaledMethodLiquids(step,scale))}</li>`).join('')}</ol></section>
    ${tip ? `<section class="screen-section"><h2>コツ</h2><p class="surface recipe-tip">${e(tip)}</p></section>` : ''}`;
}

function privateRecipeScreen(recipe, row, servings) {
  return `<a class="back" href="#menu/recipes">${icon('chevron-left')}レシピ集</a>
    <header class="page-head recipe-title recipe-detail-head"><div><h1>${e(recipe.name)}</h1>
    ${familyBadge} ${recipe.predictedFields?.length ? predictedBadge : ''}</div>${heartButton(recipe)}</header>
    <div class="recipe-meta">${mealFacts(recipe)}</div><div class="surface">${mealArt(recipe)}</div>
    ${nutrientSection(recipe)}
    <section class="screen-section"><h2>材料 <small>${servings}人分</small></h2><ul class="surface plain">
    ${recipe.ingredients.map(item => `<li class="list-row"><span class="recipe-ingredient-name">${e(item.name)}${dislikeIngredient(recipe.dislikes,item.key,item.raw)}</span>${privateAmount(item)}</li>`).join('')}</ul>
    <p class="muted">${recipe.allergens.length ? 'アレルゲン　' + e(recipe.allergens.join('、')) + '。' : ''}アレルゲンは材料や原材料表示を確認してください。</p></section>
    ${recipeMethod(recipe)}
    <div class="screen-section surface"><a class="list-row" href="#menu/edit-${row.id}">レシピを編集${icon('chevron-right')}</a>
    <button type="button" class="list-row" data-action="private-ask-delete">レシピを削除</button></div>
    ${familySheet === 'delete' ? privateViews().deleteDialog(row) : ''}`;
}

function settingsScreen() {
  if (cloud && selection() === 'feedback') return feedbackUi.member(myFeedback);
  if (cloud && selection() === 'feedback-inbox' && role === 'owner') {
    return feedbackItem() ? feedbackUi.detail(feedbackDetail,feedbackMatches,feedbackQuery) :
      feedbackUi.inbox(ownerFeedback,feedbackFilter,feedbackPage);
  }
  if (cloud && selection() === 'usage' && role === 'owner') return `<a class="back" href="#settings">${icon('chevron-left')}設定</a>` + title('使用状況') + usageView(usageStats,usageFailed,newHouseholdInvitePanel());
  if (selection() === 'family') return familyScreen();
  if (selection() === 'allergies') return allergiesScreen();
  if (selection() === 'staples') return staplesScreen();
  if (cloud && selection() === 'members') return accountUi.members(members, selectedMember);
  if (cloud && selection() === 'invite') return accountUi.invite(issuedInvite, issuedInvite && inviteLink(issuedInvite.code));
  if (cloud && selection() === 'account') return location.hash === '#settings/account/delete' ?
    accountUi.deletion(accountDeleteDetails,accountDeleteStep) : accountUi.account(account?.email);
  if (cloud && selection() === 'photo-review' && isModerator()) return `<a class="back" href="#settings">${icon('chevron-left')}設定</a>`
    + title('みんなの写真の確認') + sharedUi.review(sharedReview && visibleSharedPhotos(sharedReview),
      sharedReviewActive,sharedReviewPage,sharedName,sharedReview?.length === 30,role === 'owner');
  if (cloud && selection() === 'moderators' && role === 'owner') return `<a class="back" href="#settings">${icon('chevron-left')}設定</a>`
    + sharedUi.moderators(moderators);
  if (cloud && selection() === 'password') return accountUi.changePassword();
  return title('設定') + personalReviewCard() + `<section class="surface">
    ${cloud ? `<p class="list-row"><span>家族の名前</span><small>${e(home.name)}</small></p>` : ''}
    <a class="list-row allergy-entry" href="#${allergyRoute}">${icon('shield')}<span>アレルギー・苦手な食材</span>
    <small>${e(restrictionsSummary(getState().people))}</small>${icon('chevron-right')}</a>
    <a class="list-row" href="#settings/family">${icon('users')}<span>家族</span>${icon('chevron-right')}</a>
    <a class="list-row" href="#settings/staples"><span>いつもある調味料</span>${icon('chevron-right')}</a>
    ${cloud ? `<a class="list-row" href="#settings/account"><span>アカウント</span>${icon('chevron-right')}</a>
    <a class="list-row" href="#settings/invite"><span>家族を招待</span>${icon('chevron-right')}</a>
    <a class="list-row" href="#settings/feedback"><span>ご意見・直してほしいこと</span>${icon('chevron-right')}</a>
    ${role==='owner' ? `<a class="list-row" href="#settings/feedback-inbox"><span>届いた意見</span>
      ${feedbackUnread ? `<small class="feedback-status" aria-label="未読${feedbackUnread}件">${feedbackUnread}</small>` : ''}
      ${icon('chevron-right')}</a>` : ''}
    ${role === 'owner' ? `<a class="list-row" href="#settings/usage"><span>使用状況</span>${icon('chevron-right')}</a>` : ''}
    ${isModerator() ? `<a class="list-row" href="#settings/photo-review"><span>みんなの写真の確認</span>${icon('chevron-right')}</a>` : ''}
    ${role === 'owner' ? `<a class="list-row" href="#settings/moderators"><span>モデレーター</span>${icon('chevron-right')}</a>` : ''}
    <button class="list-row" type="button" data-action="logout">ログアウト</button>` : ''}
    </section>` + (cloud ? `<section class="screen-section"><h2>アカウントの設定</h2>
    <div class="surface"><a class="list-row" href="#settings/password"><span>パスワードを変更</span>${icon('chevron-right')}</a></div></section>` : '') +
    `<section class="screen-section surface">${Object.entries(legalNames).map(([page,label])=>
      `<a class="list-row" href="#${page}"><span>${label}</span>${icon('chevron-right')}</a>`).join('')}</section>`;
}

function newHouseholdInvitePanel() {
  return `<section class="screen-section"><h2>新しい家族の招待</h2>
    <div class="surface invite-card">
    ${newHouseholdInvite ? `<p>招待コード</p>
      <p class="reading invite-code">${e(newHouseholdInvite.code)}</p>
      <p class="muted">${e(displayDateTime(newHouseholdInvite.expires_at))}まで・1回限り</p>
      <label class="invite-link"><span>招待リンク</span><textarea id="new-household-share-link" readonly rows="2">${e(inviteLink(newHouseholdInvite.code))}</textarea></label>
      <div class="actions"><button type="button" class="quiet" data-action="copy-new-household-invite">リンクをコピー</button></div>` :
      '<p class="muted">登録すると新しい家族ができます。招待コードは7日間・1回限りです。</p>'}
    <button type="button" class="primary" data-action="issue-new-household-invite">招待コードを作る</button>
    </div></section>`;
}

function staplesScreen() {
  const toCheck = new Set(getState().staplesToCheck ?? []);
  return `<a class="back" href="#settings">${icon('chevron-left')}設定</a>` + title('いつもある調味料') +
    `<form class="surface settings-form" data-form="staples">
      ${Object.entries(PANTRY_STAPLES).map(([key, label]) => `<label class="list-row staple-row">
      <span>${e(label)}</span><input type="checkbox" name="staple" value="${e(key)}" ${toCheck.has(key) ? '' : 'checked'}>
      <span class="staple-check" aria-hidden="true"></span></label>`).join('')}
      <p class="muted staples-note">選んだ調味料は、冷蔵庫に登録がなくても使えるものとして扱います。</p>
      <div class="actions"><button class="primary">保存する</button></div>
    </form>`;
}

const accountMark = person => person.accountId ? '<small class="account-mark">アカウント</small>' : '';
const reviewDismissal = () => 'kondate.family-reviewed.' + home.id + '.' + actorId();

function personalReviewCard() {
  const own = getState().people.find(person => person.accountId && person.accountId === actorId());
  if (!own || (!own.temporaryName && own.allergiesConfirmed) || localStorage.getItem(reviewDismissal())) return '';
  return `<section class="surface personal-review"><strong>あなたの呼び名とアレルギーを確かめてください</strong>
    <a href="#settings/family/${encodeURIComponent(own.id)}">確かめる</a>
    <button class="icon-button" type="button" data-action="dismiss-personal-review" aria-label="閉じる">${icon('x')}</button></section>`;
}

function familyScreen() {
  const people = getState().people;
  if (!profileId) {
    const segment = location.hash.split('/')[2];
    if (segment === 'add') profileId = 'new';
    else profileId = people.find(person => encodeURIComponent(person.id) === segment)?.id;
  }
  const selected = people.find(person => person.id === profileId);
  const form = profileId ? profileForm(selected ?? {}) : '';
  const candidates = profileLinkCandidates(people, actorId());
  const linkPrompt = !form && candidates.length ? `<section class="screen-section surface">
    <h2 class="list-row">この人はあなたですか？</h2>${candidates.map(person => `<button class="list-row"
    data-action="link-person" data-id="${e(person.id)}"><span>${e(person.name)}として登録する</span>${icon('chevron-right')}</button>`).join('')}</section>` : '';
  return `<a class="back" href="#settings">${icon('chevron-left')}設定</a>` + title('家族') +
    (cloud && !form ? `<section><h2>アカウント</h2><a class="list-row surface" href="#settings/members"><span>家族のメンバー</span>${icon('chevron-right')}</a></section>` : '') +
    linkPrompt + (form ? '' : '<h2 class="screen-section">食事を作る相手</h2>') +
    (form || `<div class="surface">${people.map(person => `<button class="list-row" data-action="edit-person" data-id="${e(person.id)}">
      <span>${e(person.name)} ${accountMark(person)}<small class="block muted">${person.inMenu === false ? '献立の人数に含めない' : person.temporaryName ? '名前を変える' : e((person.goals ?? []).map(goal => GOALS[goal]).join('・'))}</small>
      ${person.allergies?.length ? `<small class="block muted">アレルギー：${e(person.allergies.join('・'))}</small>` : ''}</span>
      ${icon('chevron-right')}</button>`).join('')}
      <button class="list-row" data-action="add-person">${icon('plus')}<span>家族を追加</span>${icon('chevron-right')}</button></div>`) +
    (people.length && !form ? referenceSection(people) : '');
}

function referenceSection(people) {
  const references = people.map(person => [person, adultReference(person)]).filter(([, ref]) => ref);
  if (!references.length) return '';
  return `<details class="surface details-box">${sectionRow('食事摂取基準の参考値（成人）')}
    ${references.map(([person, r]) => `<div class="reference"><h2>${e(person.name)}</h2>
      <p>エネルギー ${r.kcal == null ? '該当区分なし' : decimal(r.kcal) + ' kcal/日'}</p>
      <p>たんぱく質 ${r.protein}〜20% ・ 脂質 20〜30% ・ 炭水化物 50〜65%（エネルギー比）</p>
      <p>葉酸 ${r.folate} µg/日 ・ 食物繊維 ${r.fiber} g/日以上</p>
      <p>鉄 ${r.iron.join(' / ')} mg/日${r.iron.length > 1 ? '（月経なし / あり）' : ''}</p></div>`).join('')}
    <a href="https://www.mhlw.go.jp/stf/newpage_44138.html" target="_blank" rel="noopener noreferrer">日本人の食事摂取基準（2025年版）</a></details>`;
}

function chips(name, labels, chosen = []) {
  return `<div class="chips">${labels.map(([key, label]) => `<label><input name="${name}" type="checkbox"
    value="${e(key)}" ${chosen.includes(key) ? 'checked' : ''}><span>${e(label)}</span></label>`).join('')}</div>`;
}

function allergiesScreen() {
  const people = getState().people;
  const segment = location.hash.split('/')[2];
  const selected = people.find(person => encodeURIComponent(person.id) === segment);
  if (selected) return `<a class="back" href="#${allergyRoute}">${icon('chevron-left')}アレルギー・苦手な食材</a>
    ${title(e(selected.name))}<form class="surface settings-form allergy-form" data-form="allergies" data-person="${e(selected.id)}">
    ${restrictionSelection(selected)}${allergyFields(selected)}
    <div class="actions"><button class="primary">保存する</button></div></form>`;
  const tags = (values, label) => `<div class="allergy-card-tags"><small>${label}</small>
    ${values?.length ? values.map(word=>`<span class="allergy-tag">${e(word)}</span>`).join('') : '<span class="muted">未登録</span>'}</div>`;
  return `<a class="back" href="#settings">${icon('chevron-left')}設定</a>` + '<header class="page-head allergy-page-head"><h1><span>アレルギー・</span><span>苦手な食材</span></h1></header>' +
    (people.length ? `<ul class="plain allergy-people">${people.map(person=>`<li><a class="surface allergy-card"
      href="#${allergyRoute}/${encodeURIComponent(person.id)}">
      <div class="allergy-card-heading"><strong>${e(person.name)} ${accountMark(person)}</strong>${icon('chevron-right')}</div>
      ${tags(person.allergies,'アレルギー')}${tags(person.dislikes,'苦手な食材')}</a></li>`).join('')}</ul>` :
      `<section class="surface allergy-card"><p>先に家族を追加してください。</p>
      <a class="quiet" href="#settings/family/add">家族を追加</a></section>`);
}

function restrictionSelection(person) {
  return `<section class="restriction-selection" aria-label="選んでいるもの">
    <h2 tabindex="-1">選んでいるもの</h2>
    <div data-restrictions-summary>${restrictionTags(person)}</div>
  </section>`;
}

function restrictionTags(person) {
  return [['allergies','アレルギー'],['dislikes','苦手な食材']].map(([key, label]) =>
    `<div class="restriction-summary-group"><span>${label}</span>
    ${(person[key] ?? []).map(word => `<button type="button" data-action="remove-restriction"
      data-kind="${key}" data-id="${e(word)}" aria-label="${label}から${e(word)}を外す">
      <span>${e(word)}</span>${icon('x')}</button>`).join('') || '<span class="muted">選択なし</span>'}</div>`).join('');
}

function updateRestrictionSummary(form) {
  form.querySelector('[data-restrictions-summary]').innerHTML = restrictionTags(restrictionsFromForm(new FormData(form)));
}

function allergyFields(person) {
  const exact = person.allergies ?? [];
  const choices = new Set(allergyCategories.flatMap(([, words]) => words));
  const required = new Set(requiredAllergens);
  const food = dislikeChoices(catalog, categoryMap, foodCategories);
  const foodNames = new Set(food.flatMap(([,items]) => items.map(item => item.label)));
  return `<fieldset class="allergy-fields"><legend>アレルギー</legend>
    <p class="muted allergy-mark-note"><span aria-hidden="true">義務</span> の印は包装に必ず書かれる品目です。</p>
    ${allergyCategories.map(([title, words]) => `<section><h3>${title}</h3><div class="chips">
      ${words.map(word => `<label><input name="allergy-choice" type="checkbox" value="${e(word)}"
        ${exact.includes(word) ? 'checked' : ''}><span><b class="allergy-choice-name">${e(allergyChoiceLabel(word))}</b>
        ${required.has(word) ? '<small class="mandatory-mark">義務</small>' : ''}</span></label>`).join('')}</div></section>`).join('')}
    ${field('一覧にないアレルギー',input('allergies',exact.filter(word=>!choices.has(word)).join('、'),
      'maxlength="200" placeholder="複数は「、」で区切る"'))}</fieldset>
    <fieldset class="allergy-fields dislike-fields"><legend>苦手な食材</legend>
    ${field('食材を検索', input('dislike-search','','type="search" autocomplete="off" placeholder="食材名・ひらがな・別名"'))}
    <p class="muted dislike-no-results" hidden>見つかりませんでした。候補にない場合は下から入力できます。</p>
    ${food.map(([title, items]) => `<section data-dislike-group><h3>${title}</h3><div class="chips">
      ${items.map(({label, aliases}) => `<label data-dislike-terms="${e([label, ...aliases].map(normalized).join(' '))}">
        <input name="dislike-choice" type="checkbox" value="${e(label)}" ${person.dislikes?.some(word=>isDislikeChoice(word,label)) ? 'checked' : ''}>
        <span>${e(label)}</span></label>`).join('')}</div></section>`).join('')}
    ${field('一覧にない苦手な食材',input('dislikes',person.dislikes?.filter(word=>![...foodNames].some(label=>isDislikeChoice(word,label))).join('、'),
      'maxlength="200" placeholder="複数は「、」で区切る"'))}</fieldset>`;
}

function filterDislikes(target) {
  const query = normalized(target.value);
  const fieldset = target.closest('fieldset');
  let found = false;
  for (const section of fieldset.querySelectorAll('[data-dislike-group]')) {
    let shown = false;
    for (const label of section.querySelectorAll('[data-dislike-terms]')) {
      label.hidden = !label.dataset.dislikeTerms.split(' ').some(term => term.includes(query));
      if (!label.hidden) shown = true;
    }
    section.hidden = !shown;
    if (shown) found = true;
  }
  fieldset.querySelector('.dislike-no-results').hidden = found;
}

app.addEventListener('input', event => {
  const target = event.target;
  if (target.name === 'dislike-search') filterDislikes(target);
  if (target.name === 'recipe-search' && !event.isComposing) updateRecipeSearch(target.value);
  if (['allergies','dislikes','allergy-choice','dislike-choice'].includes(target.name)) {
    updateRestrictionSummary(target.form);
  }
});
app.addEventListener('compositionend',event=>{
  if (event.target.name === 'recipe-search') updateRecipeSearch(event.target.value);
});
app.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.isComposing && ['dislike-search','recipe-search'].includes(event.target.name)) event.preventDefault();
});

async function confirmUnmatchedAllergies(words) {
  const uncertain = unmatchedAllergies(words,catalog);
  if (!uncertain.length) return true;
  const dialog = document.createElement('dialog');
  dialog.className = 'sheet allergy-confirm';
  dialog.setAttribute('aria-labelledby','unknown-allergy-title');
  dialog.innerHTML = `<div class="sheet-head"><h2 id="unknown-allergy-title">アレルギーの入力を確認</h2></div>
    <p>「${e(uncertain.join('、'))}」は材料と照合できません。このままだと献立が表示されません。</p>
    <div class="actions"><button class="primary" type="button" data-choice="edit" autofocus>直す</button>
    <button class="quiet" type="button" data-choice="save">このまま保存</button></div>`;
  dialog.addEventListener('click',event=>{
    const button = event.target.closest('[data-choice]');
    if (button) dialog.close(button.dataset.choice);
  });
  document.body.append(dialog);
  const decision = new Promise(resolve=>dialog.addEventListener('close',()=>{
    const save = dialog.returnValue === 'save';
    dialog.remove();
    resolve(save);
  },{once:true}));
  dialog.showModal();
  return decision;
}

function confirmMissingRecipeIngredients(names) {
  if (!names.length) return true;
  const dialog = document.createElement('dialog');
  dialog.className = 'sheet allergy-confirm';
  dialog.setAttribute('aria-labelledby','recipe-ingredient-check-title');
  dialog.innerHTML = `<div class="sheet-head"><h2 id="recipe-ingredient-check-title">材料を確認</h2></div>
    <ul class="plain">${names.map(name=>`<li>材料に入っていませんが${e(name)}を使いますか？</li>`).join('')}</ul>
    <div class="actions"><button class="primary" type="button" data-choice="edit" autofocus>材料欄を直す</button>
    <button class="quiet" type="button" data-choice="save">使わないので保存する</button></div>`;
  dialog.addEventListener('click',event=>{
    const button = event.target.closest('[data-choice]');
    if (button) dialog.close(button.dataset.choice);
  });
  document.body.append(dialog);
  const decision = new Promise(resolve=>dialog.addEventListener('close',()=>{
    const save = dialog.returnValue === 'save';
    dialog.remove();
    resolve(save);
  },{once:true}));
  dialog.showModal();
  return decision;
}

function profileForm(person) {
  const required = person.accountId ? '' : ' required';
  return `<form class="surface settings-form" data-form="profile"><h2>${person.id ? '家族の設定' : '家族を追加'}</h2>
    ${restrictionSelection(person)}
    ${field('名前', input('name', person.name, 'maxlength="40" required'))}
    ${field('年齢', input('age', person.age, 'type="number" min="0" max="130" inputmode="numeric"' + required))}
    ${field('性別', select('sex', sexChoices, person.sex || 'private'))}
    ${field('身長（cm）', input('height', person.height, 'type="number" min="20" max="275" step="0.1"' + required))}
    ${field('体重（kg）', input('weight', person.weight, 'type="number" min="1" max="450" step="0.1"' + required))}
    ${field('ふだんの運動量', select('activity', activityChoices, person.activity || 'medium'))}
    <fieldset><legend>目的</legend>${chips('goals', Object.entries(GOALS), person.goals)}</fieldset>
    ${allergyFields(person)}
    ${person.id ? `<label class="toggle-row"><span>献立の人数に含める</span><input type="checkbox" name="inMenu" ${person.inMenu !== false ? 'checked' : ''}></label>` : ''}
    <div class="actions"><button class="primary">保存する</button><button type="button" class="quiet" data-action="cancel-person">キャンセル</button></div></form>`;
}

function tileAmount(item) {
  const rule = currentRule(item).id;
  const packageUnit = /パック|ﾊﾟｯｸ/.test(item.name);
  if (rule === 'egg') {
    if (item.eggsPerPack) return item.eggsPerPack * item.quantity + '個';
    return item.eggPack || packageUnit ? item.quantity + 'パック' : item.quantity + '個';
  }
  if (item.key === 'milk') return item.quantity + '本';
  if (rule === 'tofu') return item.quantity + '丁';
  if (packageUnit || rule === 'natto' || item.key === 'yogurt') return item.quantity + 'パック';
  return item.grams == null ? item.quantity + '点' : decimal(item.grams) + ' g';
}

function stockScreen() {
  if (selection() === 'add') return manualScreen();
  const items = getState().stock.filter(item => item.quantity > 0 && itemPlace(item) === storageTab)
    .sort((a,b) => (a.expiry || '9999').localeCompare(b.expiry || '9999'));
  const current = getState().stock.find(item => item.id === stockId);
  return `<header class="page-head title-action"><h1>冷蔵庫</h1>
    <button class="icon-button" data-action="add-stock" aria-label="食材を追加">${icon('plus')}</button></header>
    <div class="segments" role="group" aria-label="保存場所">${Object.entries(places).map(([key, label]) =>
    `<button type="button" data-action="storage-tab" data-id="${key}" aria-pressed="${storageTab === key}">${label}</button>`).join('')}</div>
    ${items.length ? `<p class="expiry-caption">賞味期限（目安）</p>${stockGroups(items, catalog, categoryMap, today()).map(group =>
      `<section class="stock-group"><h2>${group.label} ${group.items.length}</h2>
      <ul class="stock-grid plain">${group.items.map(item =>
        `<li><button class="stock-tile" data-action="open-stock" data-id="${e(item.id)}">
        <small class="tile-date">${expiryText(remainingDays(item.expiry, today()))}</small>${ingredientArt(item)}
        <strong>${e(item.name)}</strong><small>${e(tileAmount(item))}</small>
        </button></li>`).join('')}</ul></section>`).join('')}` : empty(places[storageTab] + 'の食材はまだありません。',
       `<a class="button" href="#stock/add">手で入れる</a>`)}
    <p class="muted keep-note">商品に記載された期限と保存方法を優先してください。</p>
    ${stockId ? stockSheet(current) : ''}`;
}

function clearManual() {
  manualQuery = '';
  manualCategory = 'favorite';
  manualEntries = [];
  manualEditId = null;
  manualBatchId = null;
}

function manualMatches() {
  const query = manualQuery.trim();
  const candidates = manualCandidates(catalog, categoryMap, getState().stock, query, manualCategory);
  const custom = query && !candidates.length && !ingredientKey(query, catalog);
  return `${query ? '<h2>候補</h2>' : `<h2>${manualCategory === 'favorite' ? 'よく買う食材' : foodCategories[manualCategory]}</h2>`}
    <ul class="manual-grid plain">${candidates.map(([key, [, label]]) => `<li>
    <button type="button" class="stock-tile" data-action="add-manual" data-id="${e(key)}">
      ${ingredientArt({ key })}<span>${e(label)}</span><small class="tile-count" aria-hidden="true">${manualEntries.find(item => item.key === key)?.quantity || ''}</small></button></li>`).join('')}</ul>
    ${custom ? `<button type="button" class="list-row surface" data-action="add-manual">
      <span>「${e(query)}」を追加</span>${icon('plus')}</button>` : ''}
    ${!candidates.length && !custom ? '<p class="muted">該当する食材はありません。</p>' : ''}`;
}

function manualQueue() {
  return `<h2>入れる物</h2>${manualEntries.length ? `<ul class="surface plain">${manualEntries.map(item =>
    `<li><button type="button" class="list-row" data-action="edit-manual" data-id="${e(item.id)}">
     ${ingredientArt(item)}<span><strong>${e(item.name)}</strong><small class="block muted">
     ${places[item.storage]}・${e(item.expiry || '期限は要確認')}${item.price ? '・' + yen(item.price) : ''}</small></span>
     <span>${item.quantity}点</span>${icon('chevron-right')}</button></li>`).join('')}</ul>` : '<p class="muted">食材を押すと、ここに追加されます。</p>'}
    <button class="primary" ${manualEntries.length ? '' : 'disabled'}>冷蔵庫に入れる（${manualEntries.length}品）</button>`;
}

function manualScreen() {
  const item = manualEntries.find(entry => entry.id === manualEditId);
  return `<a class="back" href="#stock">${icon('chevron-left')}冷蔵庫</a>` + title('手で入れる') +
    `<label class="surface manual-search">${icon('search')}<input type="search" aria-label="食材を検索"
      autocomplete="off" maxlength="100" placeholder="食材を検索" value="${e(manualQuery)}"></label>
    <div class="manual-categories chips" aria-label="食材の分類" role="group">${Object.entries({ favorite: 'よく買う', ...foodCategories }).map(([id,label]) =>
      `<button type="button" data-action="manual-category" data-id="${id}" aria-pressed="${id === manualCategory}">${label}</button>`).join('')}</div>
    <section id="manual-matches" class="manual-section">${manualMatches()}</section>
    <form data-form="manual-batch" id="manual-queue" class="screen-section manual-section">${manualQueue()}</form>
    ${item ? stockSheet(item, true) : ''}`;
}

function addManual(key) {
  const name = named(key, manualQuery.trim());
  if (!name) return;
  const existing = manualEntries.find(item => key ? item.key === key : !item.key && normalized(item.name) === normalized(name));
  if (existing) existing.quantity = Math.min(existing.quantity + 1, 999);
  else manualEntries.push(createManualItem({ id: crypto.randomUUID(), key: key || '', name, date: today(), rules: shelf.rows }));
  if (key) {
    const count = app.querySelector(`[data-action="add-manual"][data-id="${CSS.escape(key)}"] .tile-count`);
    count.textContent = existing?.quantity ?? 1;
  }
  manualBatchId ??= crypto.randomUUID();
  app.querySelector('#manual-queue').innerHTML = manualQueue();
}

function stockSheet(current, manual = false) {
  const rule = current && currentRule(current);
  const actions = current && !manual && stockMode === 'actions';
  const canFreeze = current && itemPlace(current) !== 'frozen' && !rule.avoidFreeze &&
    !(current.expiry && current.expiry < today());
  return `<dialog class="sheet stock-sheet" aria-labelledby="stock-sheet-title"><div class="sheet-head">
    <h2 id="stock-sheet-title">${e(current?.name || '食材を追加')}</h2>
    <button class="icon-button" type="button" aria-label="閉じる" data-action="${manual ? 'cancel-manual' : 'cancel-stock'}">${icon('x')}</button></div>
    <div class="stock-sheet-body">
    ${actions ? `<div class="surface"><p class="list-row"><span>賞味期限（目安）</span><span>${e(current.expiry || '要確認')}</span></p>
      <button class="list-row" data-action="edit-stock">量を直す${icon('chevron-right')}</button>
      ${canFreeze ? `<button class="list-row" data-action="freeze-stock"><span>冷凍した</span>${icon('chevron-right')}</button>` : ''}
      <button class="list-row" data-action="finish-stock"><span>使い切った</span>${icon('chevron-right')}</button>
      ${rule.note ? `<p class="muted list-row">${e(rule.note)}</p>` : ''}</div>${stockRecipes(current)}` :
      `<form class="surface settings-form" data-form="${manual ? 'manual-item' : 'stock'}" data-manual-expiry="${manual ? Boolean(current.expiryEdited) : Boolean(current?.expiry)}">
      ${field('食材名', input('name', current?.name, 'required maxlength="100"'))}
      ${field('食材の種類', select('key', ingredientOptions(), current?.key))}
      ${field('保存場所', select('storage', places, current ? itemPlace(current) : storageTab))}
      ${field('買った日', input('boughtOn', current ? current.boughtOn : today(), 'type="date"'))}
      ${field('点数', input('quantity', current?.quantity ?? 1, `type="number" min="${manual ? 1 : 0}" max="999" required`))}
      ${field('量（g）', input('grams', current?.grams, 'type="number" min="0" max="999999" step="0.1"'))}
      ${field('賞味期限（目安）', input('expiry', current?.expiry, 'type="date"'))}
      ${manual ? field('値段（円・任意）', input('price', current.price, 'type="number" min="0" max="9999999"')) : ''}
      <div class="actions"><button class="primary">${manual ? 'この食材を更新' : '保存する'}</button>
      ${manual ? '<button type="button" class="quiet" data-action="remove-manual">一覧から外す</button>' : ''}</div></form>`}
    </div></dialog>`;
}

function receiptScreen() {
  const entry = captureOpen ? `<dialog class="sheet" aria-labelledby="capture-title"><div class="sheet-head">
    <h2 id="capture-title">入れ方を選ぶ</h2><button type="button" aria-label="閉じる"
    class="icon-button" data-action="close-capture">${icon('x')}</button></div>
    <div class="stack"><button type="button" class="primary" data-action="take-photo" ${scanInProgress ? 'disabled' : ''}>
    ${icon('camera')} レシートを撮る</button><a class="quiet" href="#stock/add">手で入れる</a></div></dialog>` : '';
  if (draft) return draftScreen() + entry;
  const pending = queuedJobs();
  const processing = scanInProgress || pending.some(job => job.status === 'queued' || job.status === 'running');
  return title('レシート') + `<div id="scan-status">${scanStatus(processing, pending)}</div>
    <section class="surface">
    <button class="list-row" data-action="take-photo" ${scanInProgress ? 'disabled' : ''}>${icon('camera')}<span>レシートを撮る</span>${icon('chevron-right')}</button>
    <a class="list-row" href="#stock/add">${icon('plus')}<span>手で入れる</span>${icon('chevron-right')}</a>
    ${repository.unqueued ? '<button class="list-row" data-action="requeue">画像をもう一度読み取る</button>' : ''}</section>
    <div id="job-list">${jobsMarkup(pending)}</div>` + entry;
}

function scanStatus(processing, pending) {
  const delayed = delayedReceipt(pending, receiptWorkerDelayed);
  return processing ? `<section class="surface scan-status" role="status">
    ${previewUrl ? `<img class="preview" alt="撮ったレシート" src="${e(previewUrl)}">` : icon('clock')}
    <div>${delayed ? `<h2>受付済み・読み取りが遅れています</h2>
      <button class="quiet" type="button" data-action="edit-waiting-receipt" data-id="${e(delayed.id)}">手で入力する</button>` :
      '<h2>読み取り中（1分ほど）</h2><p class="muted">読み取りが終わるまで、ほかの画面を使えます。</p>'}</div></section>` : '';
}

function jobsMarkup(pending) {
  const paused = [...pausedDrafts.values()].filter(item => !pending.some(job => job.id === item.id));
  if (!pending.length && !paused.length) return '';
  return `<section class="screen-section"><h2>撮ったレシート</h2><ul class="surface plain">${pending.map(job =>
    `<li>${(pausedDrafts.has(job.id) || ['ready','failed'].includes(job.status)) ? `<button class="list-row" data-action="open-job" data-id="${e(job.id)}">
      <span>${pausedDrafts.has(job.id) ? '入力途中のレシート' : job.status === 'ready' ? '内容を確認' : '読み取れなかったレシートを手入力'}
      <small class="block muted">${e(displayDateTime(job.created_at))}</small></span>${icon('chevron-right')}</button>` :
      `<div class="list-row"><span>${e(displayDateTime(job.created_at))}</span><small>${delayedReceipt([job],receiptWorkerDelayed) ? '受付済み' : e(states[job.status])}</small></div>`}</li>`).join('')}
    ${paused.map(item => `<li><button class="list-row" data-action="open-job" data-id="${e(item.id)}">
      <span>${e(item.store || '入力途中のレシート')}<small class="block muted">内容を確認</small></span>${icon('chevron-right')}</button></li>`).join('')}
    </ul></section>`;
}

function receiptKinds() {
  const extras = shelf.rows.filter(row => row.id !== 'other' && !row.keys.some(key => named(key) === row.label))
    .map(row => ['shelf:' + row.id, row.label]);
  return { ...ingredientOptions(), ...Object.fromEntries(extras) };
}

function receiptRow(item, index) {
  const rule = currentRule(item);
  const opened = activeLine === index;
  const low = !item.name.trim() || !item.category || item.amount == null ||
    (typeof item.confidence === 'number' && item.confidence < .8) ||
    (item.category === 'food' && (!item.key || !item.expiry));
  const canFreeze = !rule.avoidFreeze && !(item.expiry && item.expiry < today());
  return `<div class="receipt-line ${low ? 'needs-review' : ''}" data-item="${index}">
    <div class="line-summary">
      <button type="button" class="line-name" data-action="toggle-line" data-id="${index}" aria-expanded="${opened}" aria-controls="line-${index}">
        <span>${e(item.name || '品名を入力')}${low ? '<small>要確認</small>' : ''}</span>
        <span>${item.amount == null ? '—' : yen(item.amount)}</span></button>
      <button type="button" class="category" data-action="toggle-category" data-id="${index}"
        aria-label="${e(item.name || '品名未入力')}の分類を切り替える" title="押すと切り替わります">${{food:'食費',other:'日用品'}[item.category] || '分類'}</button>
      <button type="button" class="icon-button" data-action="remove-line" data-id="${index}" aria-label="${e(item.name || '入力行')}を削除">${icon('x')}</button>
    </div>
    <div id="line-${index}" class="receipt-details settings-form" ${opened ? '' : 'hidden'}>
      ${field('品名', input('name', item.name, 'required maxlength="150"'))}
      ${field('値段（円）', input('amount', item.amount, 'type="number" min="-999999" max="999999" required'))}
      ${field('点数', input('quantity', item.quantity, 'type="number" min="1" max="999" required'))}
      ${draft.price_basis === 'tax_excluded' ? field('税率', select('tax_rate',
        { '': '要確認', 8: '8%（軽減税率）', 10: '10%' }, item.tax_rate ?? '')) : ''}
      ${item.category === 'food' ? `
        ${field('食材の種類', select('kind', receiptKinds(), item.key || (rule.id === 'other' ? '' : 'shelf:' + rule.id)))}
      ${field('保存場所', select('storage', item.storage === 'frozen' ? places : {cold: places.cold, room: places.room}, item.storage))}
        ${field('量（g）', input('grams', item.grams, 'type="number" min="0" max="999999" step="0.1" placeholder="要確認"'))}
        ${field('賞味期限（目安）', input('expiry', item.expiry, 'type="date"'))}
        ${item.storage === 'frozen' ? `<span class="frozen-label">${icon('snowflake')}冷凍する</span>` :
        canFreeze ? `<button type="button" class="quiet" data-action="freeze-line" data-id="${index}">${icon('snowflake')} 冷凍する</button>` : ''}
        ${rule.note ? `<p class="muted">${e(rule.note)}</p>` : ''}` : ''}
      </div></div>`;
}

function draftScreen() {
  return title('レシートを確認') + `<form data-form="receipt" novalidate>
    <section class="surface settings-form">
    ${field('店名', input('store', draft.store, 'required maxlength="100"'))}
    ${field('買った日', input('date', draft.date, 'type="date" required'))}
    ${field('合計（円）', input('total', draft.total, 'type="number" min="0" max="9999999" required'))}
    <div class="receipt-pricing ${draft.price_basis === 'unknown' ? 'unknown-pricing' : ''}">
    ${field('税込／税抜', select('price_basis', { unknown: '不明', tax_included: '税込', tax_excluded: '税抜' }, draft.price_basis))}</div>
    </section>
    <section class="screen-section"><h2>買ったもの</h2><div id="receipt-items" class="surface">${draft.items.map(receiptRow).join('')}</div>
    <button type="button" class="quiet" data-action="add-line">${icon('plus')} 買ったものを追加</button></section>
    <section class="surface receipt-total">
    <p id="receipt-total" class="total-check"></p><p id="allocation" class="muted"></p>
    <div id="adjustment-field" hidden>${field('差額のうち食費に含める額（円）',
      input('foodAdjustment', draft.foodAdjustment, 'type="number" max="9999999" min="-9999999"'))}
      <small></small></div>
    <div class="actions"><button class="primary">保存する</button>
    <button class="quiet" type="button" data-action="cancel-receipt">あとで</button></div>
    </section></form>`;
}

function budgetScreen() {
  if (selection() === 'add') return expenseScreen();
  const ledger = monthSummary(getState(), month);
  const [year, number] = month.split('-').map(Number);
  return `<header class="page-head title-action"><h1>家計簿</h1>
    <a class="quiet" href="#budget/add">${icon('plus')}支出を追加</a></header><section class="surface budget">
    <div class="month-picker">
      <button class="icon-button" data-action="month" data-id="-1" aria-label="前の月">${icon('chevron-left')}</button>
      <span>${year}年${number}月</span>
      <button class="icon-button" data-action="month" data-id="1" aria-label="次の月">${icon('chevron-right')}</button>
    </div>
    <p>食費</p><p class="reading">${yen(ledger.food)}</p>
    <p class="muted">日用品　${yen(ledger.daily)}</p>
    ${ledger.dining ? `<p class="muted">外食　${yen(ledger.dining)}</p>` : ''}
    ${ledger.misc ? `<p class="muted">その他　${yen(ledger.misc)}</p>` : ''}
    <p class="budget-total"><span>${month === today().slice(0, 7) ? '今月' : 'この月'}の合計</span> <strong>${yen(ledger.total)}</strong></p>
    <details>${sectionRow('1食あたりの食費')}
      <p>${ledger.average == null ? '食事回数を入れると計算できます。' : yen(ledger.average)}</p>
      <form class="actions" data-form="meals">${field('この月の家族の食事回数',
        input('count', ledger.count, 'type="number" min="0" max="500" required'))}<button class="quiet">保存する</button></form></details>
    </section><section class="screen-section"><h2>支出</h2>
    ${ledger.receipts.length ? `<ul class="plain surface">${[...ledger.receipts].sort((a,b) => b.date.localeCompare(a.date)).map(receipt =>
      `<li class="list-row"><span><strong>${e(receipt.store || expenseCategories[receipt.expenseCategory] || 'レシート')}</strong><small class="block muted">
      ${e(receipt.date)}${receipt.expenseCategory ? '・' + expenseCategories[receipt.expenseCategory] : ''}</small></span>
      <strong>${yen(receipt.total)}</strong></li>`).join('')}</ul>` : empty('この月のレシートはまだありません。')}</section>`;
}

function expenseScreen() {
  return `<a class="back" href="#budget">${icon('chevron-left')}家計簿</a>` + title('支出を追加') +
    `<form class="surface settings-form" data-form="expense">
      ${field('金額（円）', input('amount', '', 'type="number" inputmode="numeric" min="1" max="9999999" required'))}
      ${field('日付', input('date', today(), 'type="date" required'))}
      ${field('分類', select('category', expenseCategories, 'food'))}
      ${field('店名（任意）', input('store', '', 'maxlength="100"'))}
      <div class="actions"><button class="primary">保存する</button></div>
    </form>`;
}

const camera = document.querySelector('#receipt-camera');
let stockMode = '';
const screens = { menu: menuScreen, family: familyScreen, settings: settingsScreen, receipt: receiptScreen,
  stock: stockScreen, budget: budgetScreen };

function render(focus = false) {
  nav.hidden = !home || Boolean(recoveryInfo) || legalRequired;
  const current = path() === 'family' ? 'settings' : path();
  for (const link of nav.querySelectorAll('a')) {
    if (link.hash === '#' + current) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  editing = false;
  const route = path();
  const recipeSearch = !focus && document.activeElement?.name === 'recipe-search' && selection() === 'recipes'
    ? [document.activeElement.selectionStart,document.activeElement.selectionEnd] : null;
  app.innerHTML = Object.hasOwn(legalNames,route) && (route !== 'about' || home) ? legalScreen(route) :
    home && !recoveryInfo && !legalRequired ? (Object.hasOwn(screens,route) ? screens[route] : menuScreen)() : authScreen();
  if (home && sharedAction) app.insertAdjacentHTML('beforeend',sharedUi.dialog(sharedAction));
  if (home && pendingWithdrawal) app.insertAdjacentHTML('beforeend',feedbackUi.withdraw());
  syncChoices(app);
  if (home && path() === 'receipt' && draft) updateAllocation();
  if (focus) app.focus({ preventScroll: true });
  else if (recipeSearch) {
    const field = app.querySelector('[name=recipe-search]');
    field?.focus({preventScroll:true});
    field?.setSelectionRange(...recipeSearch);
  }
  const sheet = app.querySelector('dialog');
  if (sheet) {
    sheet.addEventListener('close', () => {
      if (!sheet.isConnected) return;
      stockId = null;
      manualEditId = null;
      captureOpen = false;
      familySheet = null;
      selectedMember = null;
      sharedAction = null;
      pendingWithdrawal = null;
      closeMealEditor();
      render();
    });
    sheet.showModal();
  }
  updateGallery();
  if (cloud) {
    wireSharedPhotos();
    updateFeedbackPreview();
    showFeedbackImages();
  }
  applyPhotoUrls();
}

function syncChoices(container) {
  for (const trigger of container.querySelectorAll('.choice-trigger')) {
    trigger.firstElementChild.textContent = trigger.previousElementSibling.selectedOptions[0]?.textContent ?? '選んでください';
  }
}

function choose(trigger) {
  const select = trigger.previousElementSibling;
  const dialog = document.createElement('dialog');
  dialog.className = 'sheet choice-sheet';
  dialog.setAttribute('aria-label', trigger.getAttribute('aria-label'));
  dialog.innerHTML = `<div class="sheet-head"><h2>${e(dialog.getAttribute('aria-label'))}</h2>
    <button class="icon-button" type="button" aria-label="閉じる">${icon('x')}</button></div>
    ${select.options.length > 15 ? '<label class="field"><span>絞り込み</span><input type="search" placeholder="食材名"></label>' : ''}
    <div class="surface">${[...select.options].map(option => `<button type="button" class="list-row" data-choice="${e(option.value)}">
      <span>${e(option.textContent)}</span>${option.selected ? icon('check') : ''}</button>`).join('')}</div>`;
  dialog.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-choice')) {
      select.value = button.dataset.choice;
      select.dispatchEvent(new Event('input', { bubbles: true }));
      select.dispatchEvent(new Event('change', { bubbles: true }));
      if (trigger.isConnected) syncChoices(trigger.parentElement);
    }
    dialog.close();
  });
  dialog.querySelector('input')?.addEventListener('input', event => {
    const query = event.target.value.normalize('NFKC').trim();
    for (const button of dialog.querySelectorAll('[data-choice]')) button.hidden = !button.textContent.normalize('NFKC').includes(query);
  });
  dialog.addEventListener('close', () => {
    dialog.remove();
    if (trigger.isConnected) trigger.focus({ preventScroll: true });
  }, { once: true });
  document.body.append(dialog);
  dialog.showModal();
}

const numberOrNull = value => value === '' || value == null ? null : Number(value);
const fieldsWith = (name, scope) => scope.querySelector('[name="' + name + '"]');

function setDraftExpiry(item) {
  if (!item.expiryEdited) item.expiry = estimateExpiry(currentRule(item), item.storage, draft.date, item.frozenOn);
}

function updateStockEstimate(form, fieldName) {
  if (fieldName === 'storage') form.dataset.manualExpiry = 'false';
  if (form.dataset.manualExpiry === 'true') return;
  const read = name => fieldsWith(name, form).value;
  const key = read('key') || ingredientKey(read('name'), catalog);
  const isManual = form.dataset.form === 'manual-item';
  const rule = isManual && !key ? shelf.rows.find(row => row.id === 'other') : storageRule(shelf.rows, key, read('name'));
  const old = isManual ? manualEntries.find(item => item.id === manualEditId) : getState().stock.find(item => item.id === stockId);
  const frozenOn = old?.storage === 'frozen' ? old.frozenOn : today();
  fieldsWith('expiry', form).value = estimateExpiry(rule, read('storage'), read('boughtOn'), frozenOn);
}

function updateAllocation() {
  const subtotal = draft.items.reduce((sum, item) => sum + (item.amount ?? 0), 0);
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
    '税率から計算した候補額です。レシートと照合してください。' :
    '食費に割り当てなかった差額は、日用品に入ります。';
  const taxToFood = difference === 0 ? 0 : draft.foodAdjustment;
  const food = draft.items.filter(item => item.category === 'food').reduce((sum, item) => sum + (item.amount ?? 0), 0)
    + (taxToFood ?? 0);
  const total = document.querySelector('#receipt-total');
  const complete = draft.total != null && draft.items.length > 0 && draft.items.every(item => item.amount != null);
  total.classList.toggle('urgent', Boolean(complete && difference));
  total.innerHTML = complete ? `合計 ${yen(draft.total)} ${difference ? '' : icon('check')}` : '合計を確認';
  document.querySelector('#allocation').textContent = complete && difference ?
    `買ったものと合計の差額 ${yen(difference)}。食費 ${yen(food)} ／ 日用品 ${yen(draft.total - food)}` :
    `食費 ${yen(food)} ／ 日用品 ${yen((draft.total ?? 0) - food)}`;
  return difference;
}

function newItem(item = {}, store = '') {
  const printedName = item.name?.trim() ?? '';
  const printedJan = String(item.jan ?? '').normalize('NFKC').trim();
  const jan = validJan(printedJan) ? printedJan : '';
  const learned = item.category !== 'other' && knownReceiptItem(getState(), store, printedName, jan);
  const key = learned?.key ?? (Object.hasOwn(catalog, item.key) ? item.key : receiptIngredientKey(printedName, catalog));
  const rule = storageRule(shelf.rows, key, printedName);
  const category = learned ? 'food' : item.category === 'unknown' ? '' : item.category ?? 'food';
  const quantity = item.quantity || 1;
  const next = { amount: null, expiry: '', ...item, quantity, printedName, key, category, jan,
    name: learned?.name ?? printedName, shelfId: rule.id, storage: rule.default,
    grams: item.grams ?? printedWeight(printedName, quantity),
    expiryEdited: Boolean(item.expiry), gramsEdited: item.grams != null };
  setDraftExpiry(next);
  return next;
}

function flushReceiptDrafts() {
  if (!home) return;
  saveReceiptDrafts(localStorage,home.id ?? 'local',actorId() ?? 'local',pausedDrafts);
}

function rememberReceiptDraft() {
  if (!draft || !home) return;
  pausedDrafts.set(draft.id,draft);
  flushReceiptDrafts();
}

function openDraft(id = crypto.randomUUID(), base = {}) {
  activeLine = -1;
  if (pausedDrafts.has(id)) {
    draft = pausedDrafts.get(id);
  } else {
    draft = { id, store: '', date: base.items ? '' : today(), total: null, price_basis: 'unknown',
      ...base, foodAdjustment: null };
    draft.items = base.items?.length ? base.items.map(item => newItem(item, base.store)) : [newItem()];
    const allocation = suggestedFoodTax(draft);
    draft.foodAdjustment = allocation;
    draft.foodAdjustmentProposed = allocation != null;
  }
  render();
  app.scrollTop = 0;
}

function patchJobs() {
  const menu = document.querySelector('#receipt-notice');
  if (menu) menu.innerHTML = receiptsNotice();
  const list = document.querySelector('#job-list');
  if (list) {
    const pending = queuedJobs();
    list.innerHTML = jobsMarkup(pending);
    const processing = scanInProgress || pending.some(job => job.status === 'queued' || job.status === 'running');
    document.querySelector('#scan-status').innerHTML = scanStatus(processing, pending);
  }
}

function releasePreview() {
  if (previewUrl) URL.revokeObjectURL(previewUrl);
  previewUrl = '';
  previewId = '';
}

async function refreshJobs() {
  if (repository.mode !== 'supabase' || !home || loadingList) return;
  loadingList = true;
  const epoch = jobEpoch;
  try {
    const [updated,delayed] = await Promise.all([repository.jobs(),repository.receiptWorkerDelayed().catch(() => false)]);
    if (epoch !== jobEpoch) return;
    jobs = updated;
    receiptWorkerDelayed = delayed;
    if (previewId && jobs.some(job => job.id === previewId && ['ready','failed'].includes(job.status))) releasePreview();
    patchJobs();
  } finally {
    loadingList = false;
  }
}

function updateStock(id, transform) {
  return work(async () => {
    const state = getState();
    await save({ ...state, stock: state.stock.map(item => item.id === id ? transform(item) : item) });
    stockId = null;
    render();
  });
}

function shiftMonth(direction) {
  const date = new Date(month + '-01T12:00:00Z');
  date.setUTCMonth(date.getUTCMonth() + direction);
  month = date.toISOString().slice(0, 7);
  render();
}

function renderLine(index, focusName) {
  const line = app.querySelector('[data-item="' + index + '"]');
  line.outerHTML = receiptRow(draft.items[index], index);
  const next = app.querySelector('[data-item="' + index + '"]');
  syncChoices(next);
  if (focusName) next.querySelector('[name="name"]').focus();
}

function toggleLine(index, next) {
  const previous = activeLine;
  activeLine = next;
  if (previous >= 0 && previous !== index) renderLine(previous);
  renderLine(index);
  app.querySelector('[data-item="' + index + '"] .line-name').focus({preventScroll:true});
}

app.addEventListener('click', event => {
  const button = event.target.closest('[data-action]');
  if (!button || busy) return;
  const { action, id } = button.dataset;
  const index = Number(id);
  const actions = {
    'private-open': () => { familySheet = 'add'; render(); },
    'private-close': () => { familySheet = null; renderFamilyEditor(); },
    'private-filter': () => {
      familyFilter = id;
      if (id === 'mine') {
        myRecipesView = 'all';
        if (favoriteState?.takeRetirementNotice()) showRetirement = true;
      } else showRetirement = false;
      render();
    },
    'my-recipes-view': () => { myRecipesView = id; render(); },
    'toggle-favorite': () => toggleFavorite(index),
    'private-camera': () => go('menu/scan-recipe'),
    'private-retry-scan': () => work(async () => {
      try { await repository.queueRecipeScan(Number(selection().slice(7))); }
      catch { throw new Error('写真の送信を確認できませんでした。レシピ集から写真を選び直してください。'); }
      await refreshFamilyRecipes(true);
      render();
    }),
    'private-pick': () => document.getElementById(id)?.click(),
    'private-next-prediction': nextRecipePrediction,
    'private-use-ingredient': () => {
      const row = button.closest('.private-ingredient');
      const input = row.querySelector('[name="ingredient"]');
      input.value = catalog[id][1];
      updateEditedPrediction(input);
      row.querySelector('.recipe-candidates').hidden = true;
      row.querySelector('.recipe-warning').hidden = true;
      row.querySelector('[name="amount"]').focus();
    },
    'private-add-item': () => modifyFamilyRows('ingredients'),
    'private-add-step': () => modifyFamilyRows('steps'),
    'private-drop-item': () => modifyFamilyRows('ingredients', index),
    'private-drop-step': () => modifyFamilyRows('steps', index),
    'private-clear-photo': () => {
      captureFamilyEditor();
      if (familyEditor.upload?.url) URL.revokeObjectURL(familyEditor.upload.url);
      familyEditor.upload = null;
      familyEditor.removePhoto = true;
      renderFamilyEditor();
    },
    'private-ask-delete': () => {
      captureFamilyEditor();
      familySheet = 'delete';
      renderFamilyEditor();
    },
    'private-delete': () => work(async () => {
      const row = familyRows.find(row => row.id === index);
      if (!row) return;
      await repository.deleteRecipe(row);
      if (row.photo_path) await repository.deletePhoto(row.photo_path).catch(() => {});
      familyRows = familyRows.filter(item => item.id !== index);
      try { favoriteState?.removeRecipe(index); } catch {}
      familyFilter = 'mine';
      myRecipesView = 'family';
      familySheet = null;
      go('menu/recipes');
      alertUser(row.status === 'saved' ? 'レシピを削除しました。' : '取り込みを破棄しました。');
    }),
    'remove-restriction': () => {
      const form = button.form;
      const key = button.dataset.kind;
      const name = key === 'allergies' ? 'allergy-choice' : 'dislike-choice';
      for (const box of form.querySelectorAll(`[name="${name}"]`)) {
        if (box.value === id) box.checked = false;
      }
      const text = form.elements.namedItem(key);
      text.value = tokens(text.value).filter(word => word !== id).join('、');
      document.activeElement?.blur();
      updateRestrictionSummary(form);
      (form.querySelector('[data-action=remove-restriction]') ?? form.querySelector('.restriction-selection h2'))
        .focus({preventScroll:true});
      editing = true;
    },
    'dismiss-personal-review': () => { localStorage.setItem(reviewDismissal(), '1'); render(); },
    'link-person': () => work(async () => {
      const people = linkProfile(getState().people, actorId(), id);
      if (people === getState().people) return;
      await save({ ...getState(), people });
      render();
    }),
    'add-person': () => { profileId = 'new'; render(); },
    'edit-person': () => { profileId = id; render(); },
    'cancel-person': () => {
      profileId = null;
      editing = false;
      if (location.hash === '#settings/family/add') go(allergyRoute);
      else if (location.hash.split('/')[2]) go('settings/family');
      else render();
    },
    'finish-guide': () => work(async () => { await save({ ...getState(), onboardingDone: true }); render(); }),
    'storage-tab': () => { storageTab = id; stockId = null; render(); },
    'add-stock': () => go('stock/add'),
    'open-stock': () => { stockId = id; stockMode = 'actions'; render(); },
    'edit-stock': () => { stockMode = 'edit'; render(); },
    'cancel-stock': () => { stockId = null; render(); },
    'finish-stock': () => updateStock(stockId, item => ({...item, quantity: 0 })),
    'freeze-stock': () => {
      const current = getState().stock.find(item => item.id === stockId);
      const frozen = freezeStock(current, currentRule(current), today());
      if (!frozen) return;
      storageTab = 'frozen';
      return updateStock(stockId, () => frozen);
    },
    'take-photo': () => {
      if (captureOpen) { captureOpen = false; render(); }
      if (path() !== 'receipt') go('receipt');
      camera.click();
    },
    'close-capture': () => { captureOpen = false; render(); },
    'manual-category': () => {
      manualCategory = id;
      button.closest('.manual-categories').querySelectorAll('button').forEach(chip =>
        chip.setAttribute('aria-pressed', String(chip === button)));
      app.querySelector('#manual-matches').innerHTML = manualMatches();
    },
    'add-manual': () => addManual(id),
    'edit-manual': () => { manualEditId = id; render(); },
    'cancel-manual': () => { manualEditId = null; render(); },
    'remove-manual': () => { manualEntries = manualEntries.filter(item => item.id !== manualEditId); manualEditId = null; render(); },
    choose: () => choose(button),
    'add-line': () => {
      if (draft.items.length >= 150) return;
      draft.items.push(newItem());
      activeLine = draft.items.length - 1;
      render();
      fieldsWith('name', app.querySelector('[data-item="' + activeLine + '"]')).focus();
    },
    'remove-line': () => {
      draft.items.splice(index, 1);
      if (activeLine === index) activeLine = -1;
      else if (activeLine > index) activeLine--;
      render();
    },
    'toggle-line': () => toggleLine(index, activeLine === index ? -1 : index),
    'toggle-category': () => {
      const item = draft.items[index];
      item.category = item.category === 'food' ? 'other' : 'food';
      renderLine(index);
      app.querySelector('[data-item="' + index + '"] .category').focus({ preventScroll: true });
      updateAllocation();
    },
    'freeze-line': () => {
      const item = draft.items[index];
      const frozen = freezeStock(item, currentRule(item), today());
      if (!frozen) return;
      draft.items[index] = { ...frozen, expiryEdited: false };
      renderLine(index);
    },
    'cancel-receipt': () => { rememberReceiptDraft(); draft = null; render(); },
    requeue: () => work(async () => { await repository.finishEnqueue(); render(); await refreshJobs(); }),
    'edit-waiting-receipt': () => {
      const job = queuedJobs().find(job=>job.id===id);
      if (job) openDraft(id,job.draft ?? {});
    },
    'open-job': () => {
      const job = jobs.find(item => item.id === id);
      if (job || pausedDrafts.has(id)) openDraft(id, job?.draft ?? {});
    },
    'issue-new-household-invite': () => work(async () => {
      if (role !== 'owner') return;
      const epoch = jobEpoch;
      const issued = await repository.issueNewHouseholdInvite();
      if (epoch !== jobEpoch || role !== 'owner' || path() !== 'settings' || selection() !== 'usage') return;
      newHouseholdInvite = issued;
      render();
      app.querySelector('.invite-code')?.scrollIntoView({block:'nearest'});
    }),
    'copy-new-household-invite': () => {
      if (newHouseholdInvite && role === 'owner') return copyInvite(inviteLink(newHouseholdInvite.code),'#new-household-share-link');
    },
    'issue-invite': () => work(async () => { issuedInvite = await repository.issueInvite(); render(); }),
    'copy-invite': () => copyInvite(inviteLink(issuedInvite.code)),
    'copy-code': () => copyInvite(issuedInvite.code),
    'share-invite': () => {
      const url = inviteLink(issuedInvite.code);
      if (!navigator.share) return copyInvite(url);
      return work(async () => {
        try { await navigator.share({ title: 'おうち献立の招待', url }); }
        catch (error) { if (error.name !== 'AbortError') throw new Error('共有できませんでした。リンクをコピーしてください。'); }
      });
    },
    'confirm-member': () => { selectedMember = members.find(member => member.user_id === id); render(); },
    'close-member': () => { selectedMember = null; render(); },
    'remove-member': () => work(async () => {
      const removedSelf = selectedMember?.is_self;
      const result = await repository.removeMember(id);
      if (result === 'last_member') throw new Error('最後の1人は家族から抜けられません。');
      if (result !== 'removed') throw new Error('メンバーを外せませんでした。家族の一覧を確認してください。');
      selectedMember = null;
      if (removedSelf) { await loadHome(); go('household'); render(); }
      else { members = await repository.members(); render(); }
    }),
    'open-meal': () => { mealEditor = { recipe: Number(id), photoOnly: false, share:false }; render(); },
    'account-delete-next': () => { accountDeleteStep = 2; render(); },
    'account-delete-back': () => { accountDeleteStep = 1; render(); },
    'feedback-pick': () => app.querySelector('#feedback-attachment').click(),
    'feedback-clear': () => {
      clearFeedbackUpload();
      app.querySelector('#feedback-attachment').value = '';
      updateFeedbackPreview();
    },
    'feedback-ask-withdraw': () => {
      pendingWithdrawal = id;
      const dialog = document.createElement('template');
      dialog.innerHTML = feedbackUi.withdraw();
      const modal = dialog.content.firstElementChild;
      app.append(modal);
      modal.addEventListener('close',()=>{ pendingWithdrawal=null; modal.remove(); },{once:true});
      modal.showModal();
    },
    'feedback-close': () => app.querySelector('dialog[open]')?.close(),
    'feedback-page': () => work(async () => {
      feedbackPage = Math.max(0,feedbackPage + index);
      await loadFeedbackRoute(true);
      app.scrollTop = 0;
    }),
    'feedback-export': () => work(downloadFeedbackCsv),
    'shared-report': () => { sharedAction = {id,kind:'report'}; render(); },
    'shared-remove': () => { sharedAction = {id,kind:'remove'}; render(); },
    'shared-delete': () => { if (role !== 'owner') return; sharedAction = {id,kind:'delete'}; render(); },
    'remove-moderator': () => { sharedAction = {id,kind:'remove-moderator'}; render(); },
    'close-shared-dialog': () => { sharedAction = null; render(); },
    'shared-review-filter': () => work(async () => {
      sharedReviewActive = id === 'active'; sharedReviewPage = 0; await refreshPhotoReview();
    }),
    'shared-review-page': () => work(async () => {
      sharedReviewPage = Math.max(0,sharedReviewPage + index); await refreshPhotoReview();
    }),
    'shared-hide': () => work(async () => {
      await repository.hideSharedPhoto(id); await refreshPhotoReview();
    }),
    'shared-restore': () => work(async () => {
      await repository.restoreSharedPhoto(id); await refreshPhotoReview();
    }),
    'edit-meal': () => { mealEditor = { recipe: Number(id), photoOnly: true }; render(); },
    'close-meal': () => { closeMealEditor(); render(); },
    'pick-meal': () => document.querySelector('#meal-gallery').click(),
    'take-meal': () => document.querySelector('#meal-camera').click(),
    'confirm-photo-delete': () => { mealEditor.deleting = true; render(); },
    'delete-photo': () => work(() => changeMealPhoto(mealEditor, true)),
    month: () => shiftMonth(index),
    logout: () => work(async () => {
      await repository.logout();
      legalRequired = false;
      consentReturn = '';
      home = null;
      account = null;
      rememberInvite('');
      clearSharedData();
      go('login');
      render();
    }),
  };
  actions[action]?.();
  if (['add-line','remove-line','toggle-category','freeze-line'].includes(action)) rememberReceiptDraft();
});

nav.querySelector('[href="#receipt"]').addEventListener('click', event => {
  if (!home || busy) return;
  event.preventDefault();
  captureOpen = true;
  if (path() === 'receipt') render();
  else go('receipt');
});

camera.addEventListener('change', async () => {
  const picked = camera.files[0];
  camera.value = '';
  if (!picked || !home || scanInProgress) return;
  const extension = picked.name.split('.').at(-1).toLowerCase();
  const mime = picked.type || ({ heic: 'image/heic', heif: 'image/heif' })[extension];
  if (!Object.hasOwn(formats, mime) || !picked.size || picked.size > maxImage) {
    alertUser('12 MB以下のJPEG・PNG・WebP・HEIC画像を選んでください。', true);
    return;
  }
  const file = picked.type === mime ? picked : new File([picked], picked.name, { type: mime });
  const epoch = jobEpoch;
  scanInProgress = true;
  releasePreview();
  previewUrl = URL.createObjectURL(file);
  go('receipt');
  if (path() === 'receipt' && !draft) render();
  try {
    if (repository.mode === 'local') {
      const scan = await repository.scan(file);
      jobs = [{ id: scan.id, status: 'ready', created_at: new Date().toISOString(), draft: scan.draft }, ...jobs];
      releasePreview();
    } else {
      const upload = await resizeMealPhoto(file, 'receipt');
      if (epoch !== jobEpoch) return;
      previewId = await repository.enqueue(upload);
      if (epoch === jobEpoch) await refreshJobs();
    }
  } catch (error) {
    releasePreview();
    if (epoch === jobEpoch) alertUser(error.message || '読み取れませんでした。', true);
  } finally {
    scanInProgress = false;
    if (epoch === jobEpoch && home) {
      if (path() === 'receipt' && !draft) render();
      else patchJobs();
    }
  }
});

app.addEventListener('error', event => {
  if (event.target.matches?.('.preview')) event.target.hidden = true;
}, true);

app.addEventListener('pointerdown', event => {
  if (event.target.closest('[data-action="private-use-ingredient"]')) event.preventDefault();
});
app.addEventListener('focusout', event => {
  const row = event.target.closest('.private-ingredient');
  if (row && event.relatedTarget && !row.contains(event.relatedTarget)) {
    row.querySelector('.recipe-candidates').hidden = true;
    const input = row.querySelector('[name="ingredient"]');
    row.querySelector('.recipe-warning').hidden = !(familyEditor?.row && familyEditor.row.status !== 'saved' &&
      input.value.trim() && !ingredientKey(input.value,catalog));
  }
});
app.addEventListener('input', event => {
  updateEditedPrediction(event.target);
  if (event.target.matches('.private-recipe-form [name="ingredient"]')) {
    updateRecipeCandidates(event.target);
    return;
  }
  const target = event.target;
  if (target.matches('.manual-search input')) {
    manualQuery = target.value;
    app.querySelector('#manual-matches').innerHTML = manualMatches();
    return;
  }
  const stockForm = target.closest('form:is([data-form="stock"], [data-form="manual-item"])');
  if (stockForm && target.name === 'expiry') stockForm.dataset.manualExpiry = 'true';
  const form = target.closest('form[data-form="receipt"]');
  if (!form || !draft) return;
  const { name, value } = target;
  const row = target.closest('[data-item]');
  if (row) {
    const item = draft.items[Number(row.dataset.item)];
    if (name !== 'kind') item[name] = ['amount','quantity','grams','tax_rate'].includes(name) ? numberOrNull(value) : value;
    if (name === 'expiry') item.expiryEdited = Boolean(value);
    if (name === 'grams') item.gramsEdited = value !== '';
  } else {
    draft[name] = ['total','foodAdjustment'].includes(name) ? numberOrNull(value) : value;
    if (name === 'foodAdjustment') {
      draft.foodAdjustmentEdited = true;
      draft.foodAdjustmentProposed = false;
    }
  }
  updateAllocation();
  rememberReceiptDraft();
});

app.addEventListener('change', event => {
  const chosen = event.target;
  if (chosen.id === 'feedback-attachment' && chosen.files[0]) {
    const file = chosen.files[0];
    chosen.value = '';
    return work(async()=>{
      const resized = await resizeMealPhoto(file,'shared');
      if (!chosen.isConnected) return;
      clearFeedbackUpload();
      feedbackUpload = {file:resized,url:URL.createObjectURL(resized)};
      editing = true;
      updateFeedbackPreview();
    });
  }
  if (chosen.name === 'share-meal' && mealEditor) {
    mealEditor.share = chosen.checked;
    app.querySelector('#meal-share-guidance').hidden = !chosen.checked;
  }
  updateEditedPrediction(chosen);
  if (['recipe-camera','recipe-file','recipe-meal-file'].includes(chosen.id)) {
    const file = chosen.files?.[0];
    if (!file) return;
    return work(async () => {
      if (chosen.id === 'recipe-meal-file') {
        captureFamilyEditor();
        const editor = familyEditor;
        const resized = await resizeMealPhoto(file);
        if (!editor || editor !== familyEditor) return;
        if (editor.upload?.url) URL.revokeObjectURL(editor.upload.url);
        editor.upload = { file: resized, url: URL.createObjectURL(resized) };
        editor.removePhoto = false;
        renderFamilyEditor();
        return;
      }
      const epoch = jobEpoch;
      const resized = await resizeMealPhoto(file, true);
      if (epoch !== jobEpoch) return;
      try {
        go('menu/scan-wait');
        const id = await repository.scanRecipe(resized);
        if (epoch !== jobEpoch) return;
        familyRows = [{ id, status: 'queued' }, ...familyRows.filter(row => row.id !== id)];
        if (path() === 'menu' && selection() === 'scan-wait') go('menu/import-' + id);
      } catch (error) {
        if (path() === 'menu' && selection() === 'scan-wait') go('menu/recipes');
        throw new Error('写真を送れませんでした。レシピ集で取り込みの状況を確認してください。', { cause:error });
      }
    });
  }
  const target = event.target;
  if (target.matches('#meal-camera, #meal-gallery')) {
    const editor = mealEditor;
    const file = target.files[0];
    if (file && editor) work(async () => {
      const image = await resizeMealPhoto(file);
      if (mealEditor !== editor) return;
      if (editor.preview) URL.revokeObjectURL(editor.preview);
      editor.file = image;
      editor.original = file;
      editor.preview = URL.createObjectURL(image);
      editor.deleting = false;
      render();
    });
    return;
  }
  const { name, value } = target;
  const stockForm = target.closest('form:is([data-form="stock"], [data-form="manual-item"])');
  if (stockForm && ['storage','name','key','boughtOn'].includes(name)) updateStockEstimate(stockForm, name);
  if (!target.closest('form[data-form="receipt"]') || !draft) return;
  if (name === 'price_basis') { draft.price_basis = value; rememberReceiptDraft(); render(); return; }
  if (name === 'date') {
    for (const [index, item] of draft.items.entries()) {
      setDraftExpiry(item);
      const input = fieldsWith('expiry', app.querySelector('[data-item="' + index + '"]'));
      if (input) input.value = item.expiry;
    }
    rememberReceiptDraft();
    return;
  }
  const row = target.closest('[data-item]');
  if (!row) return;
  const index = Number(row.dataset.item);
  const item = draft.items[index];
  if (name === 'name') {
    const learned = knownReceiptItem(getState(), draft.store, item.name, item.jan);
    item.key = learned?.key ?? receiptIngredientKey(item.name, catalog);
  }
  if (name === 'kind') item.key = value.startsWith('shelf:') ? '' : value;
  if (name === 'name' || name === 'kind') {
    const picked = name === 'kind' && value.startsWith('shelf:') ? value.slice(6) : '';
    const rule = shelf.rows.find(row => row.id === picked) ?? storageRule(shelf.rows, item.key, item.name);
    item.shelfId = rule.id;
    if (item.storage !== 'frozen') item.storage = rule.default;
  }
  if (name === 'storage') {
    item.frozenOn = value === 'frozen' ? today() : '';
    item.expiryEdited = false;
  }
  if (['name','kind'].includes(name) && currentRule(item).avoidFreeze && item.storage === 'frozen') {
    item.storage = currentRule(item).default;
    item.frozenOn = '';
    item.expiryEdited = false;
  }
  if (!item.gramsEdited) item.grams = printedWeight(item.printedName || item.name, item.quantity || 1);
  setDraftExpiry(item);
  const title = row.querySelector('.line-name');
  const summary = document.createElement('template');
  summary.innerHTML = receiptRow(item, index);
  const updated = summary.content.firstElementChild;
  row.className = updated.className;
  title.replaceWith(updated.querySelector('.line-name'));
  for (const fieldName of ['name','kind','storage','expiry','grams']) {
    const control = fieldsWith(fieldName, row);
    if (control) control.value = fieldName === 'kind' ? fieldsWith('kind', updated).value : item[fieldName] ?? '';
  }
  // A new kind or storage place can replace the freezing action.
  if (['storage','name','kind'].includes(name)) {
    const details = row.querySelector('.receipt-details');
    const nextDetails = updated.querySelector('.receipt-details');
    const currentAction = details.querySelector('[data-action="freeze-line"], .frozen-label');
    const nextAction = nextDetails.querySelector('[data-action="freeze-line"], .frozen-label');
    if (currentAction) {
      if (nextAction) currentAction.replaceWith(nextAction);
      else currentAction.remove();
    } else if (nextAction) fieldsWith('expiry', details).closest('.field').after(nextAction);
    const note = details.querySelector(':scope > p.muted');
    const nextNote = nextDetails.querySelector(':scope > p.muted');
    if (note) {
      if (nextNote) note.replaceWith(nextNote);
      else note.remove();
    } else if (nextNote) details.append(nextNote);
    const storage = fieldsWith('storage', details);
    const nextStorage = fieldsWith('storage', nextDetails);
    if (storage && nextStorage && storage.options.length !== nextStorage.options.length) {
      storage.replaceChildren(...nextStorage.options);
      storage.value = item.storage;
    }
  }
  syncChoices(row);
  updateAllocation();
  rememberReceiptDraft();
});

function requireValidReceipt(form) {
  for (const input of form.querySelectorAll('input')) {
    if (input.checkValidity()) continue;
    const row = input.closest('[data-item]');
    if (row) {
      const index = Number(row.dataset.item);
      const fieldName = input.name;
      toggleLine(index, index);
      app.querySelector(`[data-item="${index}"] [name="${fieldName}"]`).reportValidity();
    } else input.reportValidity();
    return false;
  }
  const missing = draft.items.findIndex(item => !item.name.trim() || !item.category);
  if (!draft.store.trim() || !draft.items.length || missing !== -1) {
    if (missing !== -1) toggleLine(missing, missing);
    throw new Error('店名と買ったものの品名・分類を確認してください。');
  }
  return true;
}

app.addEventListener('submit', event => {
  event.preventDefault();
  const form = event.target;
  const fields = new FormData(form);
  const value = name => fields.get(name);
  const action = form.dataset.form;
  work(async () => {
    if (action === 'private-recipe' && familyEditor) {
      const editor = familyEditor;
      const body = editorBody(form);
      const predictedFields = Object.keys(remainingRecipePredictions(editor.predictions,editor.body,body));
      if (predictedFields.length) body.predictedFields = predictedFields;
      const review = editor.row && editor.row.status !== 'saved';
      if (review && value('confirmed') !== 'on') throw new Error('読み取った内容を確認してください。');
      if (!body.name || body.ingredients.some(row => !row.name || !row.amount) || body.steps.some(step => !step)) {
        throw new Error('料理名・材料・量・作り方を確認してください。');
      }
      const omitted = omittedAllergenIngredients(body.ingredients,body.steps,catalog);
      if (!await confirmMissingRecipeIngredients(omitted) || !form.isConnected || editor !== familyEditor) return;
      const replacement = editor.upload ? await repository.uploadPhoto(editor.upload.file) : null;
      const previous = editor.row?.photo_path ?? null;
      const photo = replacement ?? (editor.removePhoto ? null : previous);
      let id;
      try { id = await repository.saveRecipe(editor.row, body, photo, Boolean(review && value('confirmed') === 'on')); }
      catch (error) {
        if (replacement && error.status && error.status < 500) await repository.deletePhoto(replacement).catch(() => {});
        if (error.code === '40001') throw new Error('家族がレシピを更新しました。開き直してから保存してください。');
        throw error;
      }
      if (previous && photo !== previous) await repository.deletePhoto(previous).catch(() => {});
      familyRows = [{ id, body, photo_path:photo, status:'saved', revision:(editor.row?.revision ?? 0)+1 },
        ...familyRows.filter(row => row.id !== id)];
      closeFamilyEditor();
      familyFilter = 'mine';
      myRecipesView = 'family';
      go('menu/' + id);
      alertUser('家族のレシピに保存しました。');
      return;
    } else if (action === 'login') {
      await repository.login(value('email'), value('password'));
      await completeSignIn();
    } else if (action === 'change-password' && cloud) {
      await repository.changePassword(value('current'), value('password'), value('confirm'));
      form.reset();
      go('settings');
      alertUser('パスワードを変更しました。');
    } else if (action === 'accept-legal' && repository.session && legalRequired) {
      if (!fields.has('legal-consent')) throw new Error('内容を確認して同意してください。');
      await repository.acceptLegal(legalVersion);
      const destination = consentReturn;
      consentReturn = '';
      if (destination && !pendingInvite && await checkLegalConsent()) {
        await loadHome();
        go(home ? destination : 'household');
      } else await completeSignIn();
    } else if (action === 'signup') {
      if (!fields.has('legal-consent')) throw new Error('内容を確認して同意してください。');
      if (value('password') !== value('confirm')) throw new Error('確認用のパスワードが一致しません。');
      const inviteCode = normalizeSignupInvite(value('invite'));
      if (!inviteCode) throw new Error(signupInviteError);
      let signedIn;
      try { signedIn = await repository.signup(value('email'),value('password'),inviteCode); }
      catch (error) {
        if (error.code === 'unexpected_failure' || error.code === '42501') throw new Error(signupInviteError);
        throw error;
      }
      rememberInvite('');
      if (signedIn) {
        await repository.acceptLegal(legalVersion);
        await completeSignIn();
      } else {
        go('login');
        alertUser('ログイン画面からお試しください。ログインできない場合は家族の管理者に連絡してください。');
      }
    } else if (action === 'forgot') {
      if (recoveryWait()) return;
      recoveryDeadline = Date.now()+60_000;
      try { localStorage.setItem(recoveryCooldownKey,String(recoveryDeadline)); } catch { /* Keep the in-memory deadline. */ }
      updateRecoveryButton();
      try { await repository.recover(value('email'), publishedHome); }
      catch (error) {
        if (error.status === 429) throw new Error('時間をおいてから、もう一度お試しください。');
        if (!error.status || error.status >= 500) throw new Error('再設定に接続できませんでした。時間をおいてお試しください。');
      }
      alertUser('手続き可能なアカウントには再設定メールが送られます。届かないときは時間をおいてからお試しください。');
      return;
    } else if (action === 'reset') {
      if (value('password') !== value('confirm')) throw new Error('確認用のパスワードが一致しません。');
      await repository.updateRecoveredPassword(recoveryInfo.token, value('password'));
      await repository.endRecovery(recoveryInfo.token).catch(() => {});
      recoveryInfo = null;
      repository.clearSession();
      home = null;
      clearSharedData();
      go('login');
      alertUser('新しいパスワードでログインしてください。');
    } else if (action === 'create') {
      await repository.create(value('name'));
      await loadHome();
      rememberInvite('');
      go('menu');
    } else if (action === 'join') {
      const result = await attemptJoin(value('code'));
      if (result !== 'joined') throw new Error(inviteJoinError[result] || '家族に参加できませんでした。');
    } else if (action === 'delete-account' && cloud && accountDeleteDetails && accountDeleteStep === 2) {
      const email = value('email').trim().toLowerCase();
      if (email !== accountDeleteDetails.email.toLowerCase()) throw new Error('メールアドレスが一致しません。');
      if (form.elements.successor && !value('successor')) throw new Error('引き継ぐ人を選んでください。');
      await repository.deleteAccount(email,value('successor'));
      home = null;
      account = null;
      accountDeleteDetails = null;
      legalRequired = false;
      clearSharedData();
      rememberInvite('');
      go('login');
      alertUser('アカウントを削除しました。');
    } else if (action === 'feedback-send') {
      const details = { kind:value('kind'),screen:value('screen'),message:value('message').trim(),attachment:feedbackUpload?.file };
      if (!details.kind || !details.message) throw new Error('種類と本文を入力してください。');
      const key = [details.kind,details.screen,details.message,feedbackUpload?.url].join('\u0000');
      if (feedbackAttempt?.key !== key) feedbackAttempt = {key,id:crypto.randomUUID()};
      if (!await repository.sendFeedback(feedbackAttempt.id,details)) {
        throw new Error('意見を送れるのは1日20件までです。');
      }
      feedbackAttempt = null;
      clearFeedbackUpload();
      form.reset();
      syncChoices(form);
      await loadFeedbackRoute(true);
      alertUser('ありがとうございます。届きました。');
    } else if (action === 'feedback-withdraw' && pendingWithdrawal) {
      await repository.withdrawFeedback(pendingWithdrawal);
      pendingWithdrawal = null;
      form.closest('dialog')?.close();
      const draft = app.querySelector('[data-form=feedback-send]');
      if (draft && (draft.elements.message.value || feedbackUpload)) {
        const list = await repository.myFeedback();
        const own = app.querySelector('.feedback-list');
        if (own) {
          const replacement = document.createElement('template');
          replacement.innerHTML = feedbackUi.member(list);
          own.parentElement.replaceWith(replacement.content.querySelector('.screen-section'));
        }
        myFeedback = list;
        pruneFeedbackImages();
        showFeedbackImages();
        alertUser('意見を取り消しました。');
        return;
      }
      await loadFeedbackRoute(true);
      alertUser('意見を取り消しました。');
    } else if (action === 'feedback-filter' && role === 'owner') {
      feedbackFilter = { kind:value('kind'), status:value('status') };
      feedbackPage = 0;
      await loadFeedbackRoute(true);
    } else if (action === 'feedback-update' && role === 'owner') {
      if (!await repository.updateFeedback(feedbackItem(),value('status'),value('reply'))) throw new Error('この意見を更新できませんでした。');
      await loadFeedbackRoute(true);
      alertUser('状態と返事を保存しました。');
    } else if (action === 'feedback-find' && role === 'owner') {
      feedbackQuery = value('query').trim();
      if (!feedbackQuery) throw new Error('検索したい言葉を入力してください。');
      feedbackMatches = (await repository.ownerFeedback('','',0,feedbackQuery)).filter(row=>row.id!==feedbackItem());
    } else if (action === 'feedback-merge' && role === 'owner') {
      const destination = value('destination');
      if (!destination) throw new Error('まとめ先を選んでください。');
      if (!await repository.mergeFeedback(feedbackItem(),destination)) throw new Error('意見をまとめられませんでした。');
      go('settings/feedback-inbox/'+destination);
      alertUser('同じ内容の意見をまとめました。');
    } else if (action === 'moderator' && role === 'owner') {
      const result = await repository.addModerator(value('email'));
      if (result === 'unregistered') throw new Error('先にアプリに登録してもらってください。');
      if (result === 'owner') throw new Error('このアカウントはオーナーです。');
      moderators = await repository.moderators();
      alertUser('モデレーターを追加しました。');
    } else if (action === 'shared-photo-action' && sharedAction) {
      const { id, kind } = sharedAction;
      if (kind === 'remove-moderator') {
        await repository.removeModerator(id);
        moderators = await repository.moderators();
      } else if (kind === 'report') {
        await repository.reportSharedPhoto(id,value('reason'));
        alertUser('写真を報告しました。');
      } else {
        if (kind === 'delete' && role !== 'owner') return;
        if (!await repository.removeSharedPhoto(id)) throw new Error('この写真を外せませんでした。');
        alertUser(kind === 'delete' ? '写真を削除しました。' : 'みんなの写真から外しました。');
      }
      sharedAction = null;
      if (selection() === 'photo-review') await refreshPhotoReview();
      else await refreshSharedPhotos().catch(() => {});
    } else if (action === 'meal' && mealEditor) {
      await changeMealPhoto(mealEditor);
      return;
    } else if (action === 'allergies' || action === 'profile') {
      const restrictions = restrictionsFromForm(fields);
      if (!await confirmUnmatchedAllergies(restrictions.allergies) || !form.isConnected) return;
      if (action === 'allergies') {
        const id = form.dataset.person;
        const people = getState().people.map(person=>person.id===id?{...person,...restrictions,allergiesConfirmed: true}:person);
        await save({ ...getState(), people });
        go(allergyRoute);
        alertUser('アレルギー・苦手な食材を保存しました。');
        return;
      }
      const id = profileId === 'new' ? crypto.randomUUID() : profileId;
      const previous = getState().people.find(item => item.id === id);
      const person = { ...previous, id, name: value('name').trim(), age: numberOrNull(value('age')),
        ...(previous?.accountId ? { temporaryName: false, allergiesConfirmed: true } : {}),
        sex: value('sex'), height: numberOrNull(value('height')), weight: numberOrNull(value('weight')),
        activity: value('activity'), goals: fields.getAll('goals'),
        ...restrictions,
        inMenu: profileId === 'new' || fields.has('inMenu') };
      if (!person.name) throw new Error('名前を入力してください。');
      const people = getState().people.some(item => item.id === id) ?
        getState().people.map(item => item.id === id ? person : item) : [...getState().people, person];
      await save({ ...getState(), people });
      profileId = null;
      if (location.hash === '#settings/family/add') go(allergyRoute);
      else if (location.hash.split('/')[2]) go('settings/family');
      alertUser('家族の設定を保存しました。');
    } else if (action === 'stock') {
      const id = stockId === 'new' ? crypto.randomUUID() : stockId;
      const old = getState().stock.find(item => item.id === id);
      const item = { ...old, id, name: value('name').trim(), key: value('key') || ingredientKey(value('name'), catalog),
        grams: numberOrNull(value('grams')), quantity: Number(value('quantity')), expiry: value('expiry'),
        storage: value('storage'), boughtOn: value('boughtOn') };
      if (!item.name) throw new Error('食材名を入力してください。');
      const rule = item.key !== old?.key || item.name !== old?.name ? storageRule(shelf.rows, item.key, item.name) : currentRule(item);
      item.shelfId = rule.id;
      if (item.storage === 'frozen' && old?.storage !== 'frozen') {
        if (rule.avoidFreeze) throw new Error('冷凍に不向きな食材です。保存場所を確認してください。');
        if (old) {
          const frozen = freezeStock({...item, storage: itemPlace(old), expiry: old.expiry}, rule, today());
          if (!frozen) throw new Error('賞味期限（目安）を過ぎた食材は冷凍に切り替えられません。');
          Object.assign(item, frozen);
        } else item.frozenOn = today();
      }
      if (item.storage !== 'frozen') delete item.frozenOn;
      const stock = old ? getState().stock.map(entry => entry.id === id ? item : entry) : [...getState().stock, item];
      await save({ ...getState(), stock });
      storageTab = item.storage;
      stockId = null;
      alertUser('冷蔵庫に保存しました。');
    } else if (action === 'manual-item') {
      const item = manualEntries.find(entry => entry.id === manualEditId);
      if (!item) return;
      const updated = editedManualItem(item, { ...Object.fromEntries(fields), date: value('boughtOn'),
        expiryEdited: form.dataset.manualExpiry === 'true' }, { catalog, rules: shelf.rows, today: today() });
      manualEntries = manualEntries.map(entry => entry.id === item.id ? updated : entry);
      manualEditId = null;
    } else if (action === 'manual-batch') {
      if (!manualEntries.length) return;
      const count = manualEntries.length;
      const storages = new Set(manualEntries.map(item => item.storage));
      await save(saveManualBatch(getState(), manualEntries, manualBatchId));
      storageTab = storages.has('cold') ? 'cold' : storages.has('frozen') ? 'frozen' : 'room';
      clearManual();
      go('stock');
      alertUser('冷蔵庫に' + count + '品入れました。');
    } else if (action === 'expense') {
      expenseId ??= crypto.randomUUID();
      await save(addExpense(getState(), { id: expenseId, amount: Number(value('amount')),
        date: value('date'), category: value('category'), store: value('store') }));
      expenseId = null;
      month = value('date').slice(0, 7);
      go('budget');
      alertUser('支出を保存しました。');
    } else if (action === 'receipt') {
      if (!requireValidReceipt(form)) return;
      const difference = updateAllocation();
      const foodAdjustment = difference ? draft.foodAdjustment : 0;
      if (foodAdjustment == null || (difference >= 0 && (foodAdjustment < 0 || foodAdjustment > difference)) ||
          (difference < 0 && (foodAdjustment > 0 || foodAdjustment < difference))) {
        throw new Error('差額の範囲内で食費に含める額を入力してください。');
      }
      const items = draft.items.map(({ expiryEdited, gramsEdited, ...item }) => ({ ...item, name: item.name.trim(),
        jan: item.category === 'food' && item.jan ? item.jan : undefined }));
      const { foodAdjustmentEdited, foodAdjustmentProposed, ...receipt } = draft;
      await save(registerReceipt(getState(), { ...receipt, items, foodAdjustment }));
      pausedDrafts.delete(draft.id);
      flushReceiptDrafts();
      draft = null;
      go('stock');
      alertUser('冷蔵庫と家計簿に保存しました。');
    } else if (action === 'staples') {
      const selected = new Set(fields.getAll('staple'));
      const staplesToCheck = Object.keys(PANTRY_STAPLES).filter(key => !selected.has(key));
      await save({ ...getState(), staplesToCheck });
      alertUser('いつもある調味料を保存しました。');
    } else if (action === 'meals') {
      await save({ ...getState(), meals: { ...getState().meals, [month]: Number(value('count')) } });
      alertUser('食事回数を保存しました。');
    }
    render();
    if (action === 'meals' && path() === 'budget') app.querySelector('.budget details').open = true;
  });
});

addEventListener('hashchange', async () => {
  clearUsage();
  familySheet = null;
  if (familyEditor?.route !== selection() || path() !== 'menu') closeFamilyEditor();
  stockId = null;
  manualEditId = null;
  if (path() !== 'receipt') {
    captureOpen = false;
    draft = null;
  }
  if (path() !== 'budget' || selection() !== 'add') expenseId = null;
  profileId = null;
  selectedMember = null;
  closeMealEditor();
  sharedAction = null;
  pendingWithdrawal = null;
  if (selection() !== 'recipes' || path() !== 'menu') showRetirement = false;
  accountDeleteDetails = null;
  accountDeleteStep = 1;
  feedbackDetail = undefined;
  feedbackMatches = null;
  feedbackQuery = '';
  if (selection() !== 'feedback') { clearFeedbackUpload(); feedbackAttempt = null; }
  if (await consumeAuthLink() && repository.session && !recoveryInfo) await completeSignIn().catch(error => alertUser(error.message, true));
  render(true);
  app.scrollTop = 0;
  refreshShared().catch(() => {});
  refreshSharedPhotos().catch(() => {});
  loadSettingsRoute().catch(() => {});
});
addEventListener('storage', event => {
  if (favoriteState?.belongsTo(event.key)) updateFavoritesScreen();
});
addEventListener('online', () => {
  syncFavorites().catch(() => {});
  refreshShared().catch(() => {});
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refreshShared().catch(() => {});
});

try {
  [catalog, master, recipes, shelf, assetSources, categoryMap, measures, retiredRecipeIds] = await Promise.all(
    ['ingredients', 'foods', 'recipes', 'shelf-life', 'asset-sources', 'ingredient-categories', 'recipe-measures', 'retired-recipe-ids'].map(async file => {
    const response = await fetch(new URL('./data/' + file + '.json', import.meta.url));
    if (!response.ok) throw new Error('データを読み取れませんでした。');
    return response.json();
  }));
  master = master.foods;
  const incoming = await consumeAuthLink();
  if (!recoveryInfo) {
    if (incoming && repository.session) await completeSignIn();
    else if (await checkLegalConsent()) await loadHome();
    else {
      consentReturn = path() === 'accept-legal' ? '' : location.hash.slice(1);
      if (!Object.hasOwn(legalNames,path())) go('accept-legal');
    }
  }
  render();
  refreshShared().catch(() => {});
  refreshSharedPhotos().catch(() => {});
  loadSettingsRoute().catch(() => {});
  setInterval(updateRecoveryButton,1000);
  setInterval(() => refreshShared().catch(() => {}), 12_000);
  setInterval(() => refreshSharedPhotos().catch(() => {}), 3000);
  setInterval(() => refreshRole().catch(() => {}), 5000);
  setInterval(() => {
    if (cloud && home && role === 'owner' && path() === 'settings' && selection() === 'usage' &&
        (usageStats || usageFailed) && !document.hidden) loadUsage(true).catch(() => {});
  }, 60_000);
  setInterval(() => {
    if (cloud && home && !busy && path() === 'menu' && selection().startsWith('import-') && !familyEditor) {
      refreshFamilyRecipes().catch(() => {});
    }
  }, 3500);
  if ('serviceWorker' in navigator) {
    const serviceWorker = navigator.serviceWorker;
    let controlled = Boolean(serviceWorker.controller);
    let pendingReload = false;
    serviceWorker.addEventListener('controllerchange', () => {
      if (!controlled) { controlled = true; return; }
      // 使っている途中で画面を読み直さない。新しい版は、アプリを閉じた（裏に回した）ときに切り替える
      if (document.hidden && !hasOpenInput()) location.reload();
      else { updateBanner.hidden = false; pendingReload = true; }
    });
    addEventListener("visibilitychange", () => { if (pendingReload && document.hidden && !hasOpenInput()) location.reload(); });
    serviceWorker.register(new URL('./sw.js', import.meta.url), { updateViaCache: 'none' })
      .then(registration => {
        const check = () => { if (!document.hidden) registration.update().catch(() => {}); };
        document.addEventListener('visibilitychange', check);
        addEventListener('pageshow', check);
      }).catch(() => {});
  }
} catch {
  if (catalog && !repository.session && repository.mode === 'supabase') render();
  else app.innerHTML = '<p class="empty" role="alert">読み込めませんでした。ページを再読み込みしてください。</p>';
}
