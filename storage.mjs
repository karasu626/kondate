import { emptyState } from './model.mjs';

const key = 'kondate.local.v1';
const authKey = 'kondate.auth.v1';
const photoBucket = '/storage/v1/object/kondate-meal-photos';
const photoDownload = '/storage/v1/object/authenticated/kondate-meal-photos/';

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
      error.code = errorBody.code ?? errorBody.error_code;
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

  async signup(email, password) {
    const session = await this.request('/auth/v1/signup',
      { method: 'POST', value: { email, password }, authenticated: false });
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

  async jobs() {
    return this.request('/rest/v1/receipt_jobs?select=id,status,created_at,draft,seconds&order=created_at.desc&limit=75');
  }
}
