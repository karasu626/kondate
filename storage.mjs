import { emptyState } from './model.mjs';

const key = 'kondate.local.v1';
const authKey = 'kondate.auth.v1';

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
    const saved = JSON.parse(sessionStorage.getItem(authKey) || 'null');
    this.session = saved?.url === this.url ? saved.session : null;
  }

  async request(path, { method = 'GET', value, authenticated = true, binary } = {}) {
    if (authenticated) await this.refresh();
    const headers = { apikey: this.key };
    if (authenticated) headers.Authorization = 'Bearer ' + this.session.access_token;
    if (value !== undefined) headers['Content-Type'] = 'application/json';
    if (binary) headers['Content-Type'] = binary.type;
    const body = binary ?? (value === undefined ? undefined : JSON.stringify(value));
    const response = await fetch(this.url + path, { method, headers, body, cache: 'no-store' });
    if (!response.ok) {
      const error = new Error(response.status === 401 ? 'ログイン情報を確認してください。' :
        '保存先と通信できませんでした。');
      error.status = response.status;
      throw error;
    }
    const text = await response.text();
    return text ? JSON.parse(text) : null;
  }

  storeSession(session) {
    this.session = session;
    sessionStorage.setItem(authKey, JSON.stringify({ url: this.url, session }));
  }

  async login(email, password) {
    const session = await this.request('/auth/v1/token?grant_type=password',
      { method: 'POST', value: { email, password }, authenticated: false });
    this.storeSession(session);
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
    this.home = null;
    if (!this.session) return null;
    const [household] = await this.request('/rest/v1/households?select=id,name,state,revision');
    this.home = household ?? null;
    return this.home;
  }

  async create(name) {
    await this.rpc('create_household', { household_name: name });
    return this.open();
  }

  async save(state) {
    const revision = await this.rpc('save_household', { expected_revision: this.home.revision, next_state: state });
    this.home = { ...this.home, state, revision };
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
