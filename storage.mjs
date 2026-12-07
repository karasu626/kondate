import { emptyState } from './model.mjs';

const key = 'kondate.local.v1';
const authKey = 'kondate.auth.v1';
const photoBucket = '/storage/v1/object/kondate-meal-photos';
const sharedPhotoBucket = '/storage/v1/object/kondate-shared-recipe-photos';
const sharedPhotoDownload = '/storage/v1/object/authenticated/kondate-shared-recipe-photos/';
const feedbackBucket = '/storage/v1/object/kondate-feedback-attachments';
const feedbackDownload = '/storage/v1/object/authenticated/kondate-feedback-attachments/';
const photoDownload = '/storage/v1/object/authenticated/kondate-meal-photos/';

const draftKey = (household,actor) => `kondate.receipt-drafts.v1.${household}.${actor}`;

export function loadReceiptDrafts(storage, household, actor) {
  try {
    const saved = JSON.parse(storage.getItem(draftKey(household,actor)) || '[]');
    if (Array.isArray(saved)) return saved.filter(item=>item && typeof item.id === 'string' && Array.isArray(item.items));
  } catch { /* Restoring the last in-memory draft is still possible if storage is unavailable. */ }
  return [];
}

export function saveReceiptDrafts(storage, household, actor, drafts) {
  try {
    const key = draftKey(household,actor);
    if (drafts.size) storage.setItem(key,JSON.stringify([...drafts.values()]));
    else storage.removeItem(key);
    return true;
  } catch { return false; }
}

export class Local {
  mode = 'local';
  home = { name: 'おうち', state: emptyState() };

  async open() {
    this.home.state = JSON.parse(localStorage.getItem(key) || 'null') ?? emptyState();
    return this.home;
  }

  async save(state) {
    localStorage.setItem(key, JSON.stringify(state));
    this.home.state = state;
  }

  async scan(file) {
    const response = await fetch(new URL('./api/ocr', import.meta.url), { method: 'POST',
      headers: { 'Content-Type': file.type }, body: file });
    if (!response.ok) throw new Error('読み取れませんでした。画像を撮り直すか、手入力してください。');
    return { id: crypto.randomUUID(), ...(await response.json()) };
  }
}

export class Supabase {
  mode = 'supabase';
  home = null;

  constructor(config) {
    this.url = config.supabaseUrl;
    this.key = config.publishableKey;
    const saved = JSON.parse(localStorage.getItem(authKey) || sessionStorage.getItem(authKey) || 'null');
    this.session = saved?.url === this.url ? saved.session : null;
  }

  async request(path, { method = 'GET', value, authenticated = true, binary, token, blob = false } = {}) {
    if (authenticated && !token) await this.refresh();
    const headers = { apikey: this.key };
    if (authenticated) headers.Authorization = 'Bearer ' + (token ?? this.session.access_token);
    if (value !== undefined) headers['Content-Type'] = 'application/json';
    if (binary) headers['Content-Type'] = binary.type;
    const body = binary ?? (value === undefined ? undefined : JSON.stringify(value));
    const response = await fetch(this.url + path, { method, headers, body, cache: 'no-store' });
    if (!response.ok) {
      const error = new Error(response.status === 401 ? 'ログイン情報を確認してください。' :
        '保存先と通信できませんでした。');
      const errorBody = await response.json().catch(() => ({}));
      error.status = response.status;
      error.code = errorBody.error_code ?? errorBody.code;
      throw error;
    }
    if (blob) return response.blob();
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  }

  storeSession(session) {
    this.session = session;
    localStorage.setItem(authKey, JSON.stringify({ url: this.url, session }));
  }

  async login(email, password) {
    const session = await this.request('/auth/v1/token?grant_type=password',
      { method: 'POST', value: { email, password }, authenticated: false });
    this.storeSession(session);
  }

  async changePassword(current, password, confirm) {
    if (!current) throw new Error('今のパスワードを入力してください。');
    if ([...password].length < 8) throw new Error('新しいパスワードは8文字以上で入力してください。');
    if (password !== confirm) throw new Error('新しいパスワードと確認が一致しません。');
    if (current === password) throw new Error('今のパスワードと異なるものを入力してください。');
    const account = await this.account();
    if (!account?.email || !account.id) throw new Error('ログインし直してからお試しください。');
    let verified;
    try {
      verified = await this.request('/auth/v1/token?grant_type=password', {
        method: 'POST', authenticated: false, value: { email: account.email, password: current },
      });
    } catch (error) {
      if (error.code === 'invalid_credentials' || error.status === 401) {
        throw new Error('今のパスワードが違います。');
      }
      throw error;
    }
    if (verified?.user?.id !== account.id || !verified.access_token || !verified.refresh_token) {
      throw new Error('アカウントを確認できませんでした。');
    }
    try {
      const user = await this.updateRecoveredPassword(verified.access_token, password);
      this.storeSession({ ...verified, user: user ?? verified.user });
    } catch (error) {
      if (['reauthentication_needed', 'reauthentication_not_valid', 'current_password_required'].includes(error.code)) {
        throw new Error('認証設定により追加の本人確認が必要です。パスワードは変更されていません。');
      }
      if (error.code === 'same_password') throw new Error('今のパスワードと異なるものを入力してください。');
      if (error.code === 'weak_password') throw new Error('別のパスワードを入力してください。新しいパスワードの強度が不足しています。');
      throw error;
    }
  }

  async legalConsent(version) {
    const [record] = await this.request('/rest/v1/kondate_legal_acceptance?select=agreed_at&version=eq.'+encodeURIComponent(version));
    return record?.agreed_at ?? null;
  }

  acceptLegal(version) { return this.rpc('accept_kondate_legal',{document_version:version}); }

  async signup(email, password, inviteCode) {
    const session = await this.request('/auth/v1/signup',
      { method: 'POST', value: { email, password, data:{kondate_invite_code:inviteCode} }, authenticated: false });
    if (!session?.access_token) return false;
    this.storeSession(session);
    return true;
  }

  recover(email, redirect) {
    return this.request('/auth/v1/recover?redirect_to=' + encodeURIComponent(redirect),
      { method: 'POST', value: { email }, authenticated: false });
  }

  recoveryUser(token) {
    return this.request('/auth/v1/user', { token });
  }

  updateRecoveredPassword(token, password) {
    return this.request('/auth/v1/user', { method: 'PUT', token, value: { password } });
  }

  endRecovery(token) {
    return this.request('/auth/v1/logout?scope=local', { method: 'POST', token });
  }

  async account() {
    if (this.session?.user) return this.session.user;
    return this.request('/auth/v1/user');
  }

  async refresh() {
    if (!this.session) throw new Error('ログインしてください。');
    if (this.session.expires_at > Date.now() / 1000 + 30) return;
    if (this.refreshing) return this.refreshing;
    this.refreshing = this.request('/auth/v1/token?grant_type=refresh_token',
      { method: 'POST', value: { refresh_token: this.session.refresh_token }, authenticated: false })
      .then(session => this.storeSession(session))
      .catch(error => { if (error.status === 401 || error.status === 400) this.clearSession(); throw error; })
      .finally(() => { this.refreshing = null; });
    return this.refreshing;
  }

  clearSession() {
    this.session = null;
    this.home = null;
    localStorage.removeItem(authKey);
    sessionStorage.removeItem(authKey);
  }

  async logout() {
    try {
      if (this.session) await this.request('/auth/v1/logout?scope=local', { method: 'POST' });
    } finally {
      this.clearSession();
    }
  }

  rpc(name, value) {
    return this.request('/rest/v1/rpc/' + name, { method: 'POST', value });
  }

  async open() {
    if (!this.session) return (this.home = null);
    const household = await this.readHousehold();
    this.home = household ?? null;
    return this.home;
  }

  async readHousehold() {
    const [household] = await this.request('/rest/v1/households?select=id,name,state,revision');
    return household ?? null;
  }

  async openWithPeople(reconcile, first, roster) {
    if (!this.session) return (this.home = null);
    for (let attempt = 0; attempt < 3; attempt++) {
      const household = attempt === 0 && first ? first : await this.readHousehold();
      if (!household) return (this.home = null);
      const people = reconcile(household.state.people ?? [], attempt === 0 && roster ? roster : await this.members());
      if (people === household.state.people) {
        if (this.home?.id === household.id && this.home.revision > household.revision) return this.home;
        return (this.home = household);
      }
      try {
        await this.save({ ...household.state, people }, household);
        return this.home;
      } catch (error) {
        if (error.code !== '40001' || attempt === 2) throw error;
      }
    }
  }

  async create(name) {
    await this.rpc('create_household', { household_name: name });
    return this.open();
  }

  join(code) { return this.rpc('join_household', { invite_code: code }); }
  issueInvite() { return this.rpc('issue_household_invite', {}); }
  issueNewHouseholdInvite() { return this.rpc('issue_kondate_new_household_invite', {}); }
  members() { return this.rpc('list_household_members', {}); }
  removeMember(id) { return this.rpc('remove_household_member', { member_id: id }); }
  memberships() { return this.request('/rest/v1/households?select=id'); }
  cookedRecipes() { return this.request('/rest/v1/cooked_recipes?select=recipe_id,cooked_at,photo_path'); }

  recipeFavorites(household) {
    return this.request('/rest/v1/recipe_favorites?select=recipe_id,added_at&household_id=eq.' + encodeURIComponent(household) +
      '&order=added_at.desc,recipe_id.desc');
  }

  setRecipeFavorite(household, recipe, favorite) {
    return this.rpc('set_recipe_favorite', { expected_home:household, recipe, favorite });
  }

  familyRecipes() {
    return this.request('/rest/v1/family_recipes?select=id,status,body,transcript,photo_path,revision&order=id.desc');
  }

  async scanRecipe(file) {
    const upload = crypto.randomUUID();
    const id = await this.rpc('reserve_family_recipe_scan', { upload });
    await this.request('/storage/v1/object/receipts-private/' + this.home.id + '/recipes/' + upload,
      { method: 'POST', binary: file });
    await this.queueRecipeScan(id);
    return id;
  }

  queueRecipeScan(id) { return this.rpc('queue_family_recipe_scan', { recipe: id }); }

  saveRecipe(row, body, photo, confirmed) {
    return this.rpc('save_family_recipe', { recipe: row?.id ?? null, expected: row?.revision ?? null,
      details: body, photo, confirmed });
  }

  deleteRecipe(row) {
    return this.rpc('delete_family_recipe', { recipe: row.id, expected: row.revision });
  }

  recordRecipe(id, changed = false, expected = null, next = null) {
    return this.rpc('record_cooked_recipe', { recipe: id, change_photo: changed,
      expected_photo: expected, next_photo: next });
  }

  async uploadPhoto(file) {
    const path = this.home.id + '/' + crypto.randomUUID() + '.jpg';
    await this.request(photoBucket + '/' + path, { method: 'POST', binary: file });
    return path;
  }

  downloadPhoto(path) { return this.request(photoDownload + path, { blob: true }); }
  deletePhoto(path) { return this.request(photoBucket, { method: 'DELETE', value: { prefixes: [path] } }); }

  sharedRecipePhotos(recipe = null) { return this.rpc('list_shared_recipe_photos', { recipe }); }
  role() { return this.rpc('my_kondate_role', {}); }
  usageStats() { return this.rpc('kondate_usage_stats', {}); }
  moderators() { return this.rpc('list_kondate_moderators', {}); }
  addModerator(email) { return this.rpc('add_kondate_moderator', { email }); }
  removeModerator(member) { return this.rpc('remove_kondate_moderator', { member }); }
  reviewRecipePhotos(showVisible,page) { return this.rpc('review_recipe_photos', { show_visible:showVisible, page }); }
  hideSharedPhoto(id) { return this.rpc('hide_shared_recipe_photo', { photo:id }); }

  downloadSharedPhoto(id) { return this.request(sharedPhotoDownload + encodeURIComponent(id) + '.jpg', { blob:true }); }

  async shareRecipePhoto(recipe, file) {
    const id = await this.rpc('reserve_shared_recipe_photo', { recipe });
    if (!id) return false;
    try {
      await this.request(sharedPhotoBucket + '/' + encodeURIComponent(id) + '.jpg', { method:'POST', binary:file });
      if (!await this.rpc('publish_shared_recipe_photo', { photo:id })) throw new Error('写真を共有できませんでした。');
      return true;
    } catch (error) {
      await this.removeSharedPhoto(id).catch(() => {});
      throw error;
    }
  }

  async removeSharedPhoto(id) {
    if (!await this.rpc('remove_shared_recipe_photo', { photo:id })) return false;
    await this.request(sharedPhotoBucket + '/' + encodeURIComponent(id) + '.jpg', { method:'DELETE' })
      .catch(error => { if (error.status !== 404) throw error; });
    return true;
  }

  reportSharedPhoto(id, reason) { return this.rpc('report_shared_recipe_photo', { photo:id, report_reason:reason }); }
  restoreSharedPhoto(id) { return this.rpc('restore_shared_recipe_photo', { photo:id }); }

  myFeedback() { return this.rpc('my_kondate_feedback', {}); }
  unreadFeedback() { return this.rpc('unread_kondate_feedback', {}); }
  ownerFeedback(kind = '', status = '', page = 0, query = '') {
    return this.rpc('owner_kondate_feedback', { category:kind, progress:status, page, query });
  }
  async openFeedback(item) { const [row] = await this.rpc('open_kondate_feedback', { item }); return row ?? null; }
  updateFeedback(item, status, reply) {
    return this.rpc('update_kondate_feedback', { item, progress:status, answer:reply });
  }
  mergeFeedback(item, destination) { return this.rpc('merge_kondate_feedback', { item, destination }); }

  async sendFeedback(item, { kind,screen,message,attachment }) {
    const state = await this.rpc('start_kondate_feedback', {
      item, category:kind, location:screen, message, with_attachment:Boolean(attachment),
    });
    if (state === 'limit') return false;
    if (state === 'withdrawn') throw new Error('この意見は取り消し済みです。');
    if (state !== 'draft') return true;
    let uploadError;
    try {
      await this.request(feedbackBucket + '/' + encodeURIComponent(item) + '.jpg', { method:'POST', binary:attachment });
    } catch (error) { uploadError = error; }
    if (!await this.rpc('finish_kondate_feedback', { item })) {
      throw uploadError ?? new Error('添付の送信を完了できませんでした。');
    }
    return true;
  }

  downloadFeedback(path) { return this.request(feedbackDownload + encodeURIComponent(path), { blob:true }); }

  async withdrawFeedback(item) {
    const path = await this.rpc('withdraw_kondate_feedback', { item });
    if (path) await this.request(feedbackBucket + '/' + encodeURIComponent(path), { method:'DELETE' })
      .catch(error => { if (error.status !== 404) throw error; });
  }

  async deleteAccount(email, successor) {
    await this.rpc('prepare_kondate_account_deletion',{confirmed_email:email,transfer_to:successor || null});
    while (true) {
      const files = await this.rpc('kondate_account_deletion_files',{});
      if (!files.length) break;
      const buckets = new Map();
      for (const file of files) {
        const names = buckets.get(file.bucket) ?? [];
        names.push(file.object_name);
        buckets.set(file.bucket,names);
      }
      for (const [bucket,prefixes] of buckets) {
        await this.request('/storage/v1/object/'+encodeURIComponent(bucket),{method:'DELETE',value:{prefixes}});
      }
      const remaining = await this.rpc('kondate_account_deletion_files',{});
      if (remaining.length === files.length && remaining.every((row,i)=>row.bucket === files[i].bucket &&
        row.object_name === files[i].object_name)) throw new Error('添付ファイルの削除を再試行してください。');
    }
    await this.rpc('finish_kondate_account_deletion',{});
    this.clearSession();
  }

  async save(state, current = this.home) {
    const revision = await this.rpc('save_household', { expected_revision: current.revision, next_state: state });
    if (this.home?.id !== current.id || this.home.revision <= revision) {
      this.home = { ...current, state, revision };
    }
  }

  async enqueue(file) {
    const id = crypto.randomUUID();
    await this.request('/storage/v1/object/receipts-private/' + this.home.id + '/' + id,
      { method: 'POST', binary: file });
    this.unqueued = id;
    await this.finishEnqueue();
    return id;
  }

  async finishEnqueue() {
    if (!this.unqueued) return;
    await this.rpc('queue_receipt', { job_id: this.unqueued });
    this.unqueued = null;
  }

  receiptWorkerDelayed() { return this.rpc('kondate_receipt_worker_delayed', {}); }

  async jobs() {
    const pending = [];
    let before = {};
    while (true) {
      const page = await this.rpc('kondate_pending_receipts',before);
      pending.push(...page);
      if (page.length < 75) return pending;
      const last = page.at(-1);
      before = {before_at:last.created_at,before_id:last.id};
    }
  }
}
