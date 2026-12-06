export function myRecipes(builtIn, saved, favorites, view) {
  if (view === 'family') return saved;
  const recipes = new Map([...builtIn, ...saved].map(recipe => [recipe.id, recipe]));
  const favoriteRecipes = [...favorites].sort((a,b) => Date.parse(b[1])-Date.parse(a[1]))
    .map(([id]) => recipes.get(id)).filter(Boolean);
  return view === 'favorite' ? favoriteRecipes : [
    ...favoriteRecipes, ...saved.filter(recipe => !favorites.has(recipe.id)),
  ];
}

export function preferFavoriteRecipes(recipes, favorites) {
  if (!favorites.size) return recipes;
  return [...recipes].sort((a,b) => Number(a.recent)-Number(b.recent) ||
    b.soonCount-a.soonCount || b.using.length-a.using.length || b.goalMatches-a.goalMatches ||
    Number(favorites.has(b.id))-Number(favorites.has(a.id)));
}

export class Favorites {
  constructor(api, storage, actor, householdId) {
    this.api = api;
    this.storage = storage;
    this.householdId = householdId;
    this.actor = actor;
    this.key = 'kondate.favorites.v1.' + actor + '.' + householdId;
    this.pendingPrefix = this.key + '.pending.';
    this.active = true;
  }

  read(key) {
    try { return JSON.parse(this.storage.getItem(key)); } catch { return null; }
  }

  get saved() {
    const cache = this.read(this.key);
    return Array.isArray(cache) ? cache : [];
  }

  get pending() {
    const changes = [];
    for (let index=0; index<this.storage.length; index++) {
      const key = this.storage.key(index);
      if (key?.startsWith(this.pendingPrefix)) {
        const item = this.read(key);
        if (item) changes.push(item);
      }
    }
    return changes.sort((a,b) => a.time-b.time);
  }

  get entries() {
    const applied = new Map(this.saved);
    for (const {id, favorite, time} of this.pending) {
      applied.delete(id);
      if (favorite) applied.set(id,new Date(time).toISOString());
    }
    return applied;
  }

  store(rows) {
    this.storage.setItem(this.key,JSON.stringify(rows));
  }

  toggle(id) {
    const favorite = !this.entries.has(id);
    this.storage.setItem(this.pendingPrefix + id,JSON.stringify({
      id,favorite,time:Date.now(),token:crypto.randomUUID(),
    }));
    return favorite;
  }

  removeRecipe(id) {
    this.storage.removeItem(this.pendingPrefix + id);
    this.store(this.saved.filter(row => row[0] !== id));
  }

  retireRecipes(ids) {
    const entries = this.entries;
    const retired = ids.filter(id=>entries.has(id));
    if (!retired.length) return false;
    const key = this.key + '.retired';
    const notice = this.read(key) ?? {seen:[],pending:false};
    const seen = new Set(notice.seen);
    const pending = notice.pending || retired.some(id=>!seen.has(id));
    for (const id of retired) {
      this.toggle(id);
      seen.add(id);
    }
    this.storage.setItem(key,JSON.stringify({seen:[...seen],pending}));
    return true;
  }

  takeRetirementNotice() {
    const key = this.key + '.retired';
    const notice = this.read(key);
    if (!notice?.pending) return false;
    this.storage.setItem(key,JSON.stringify({...notice,pending:false}));
    return true;
  }

  belongsTo(key) { return key === this.key || key?.startsWith(this.pendingPrefix); }

  close() { this.active = false; }

  sync() {
    if (!this.active) return Promise.resolve([]);
    if (this.inProgress) return this.inProgress;
    const locks = globalThis.navigator?.locks;
    const request = () => this.syncPending();
    this.inProgress = (locks ? locks.request(this.key,request) : request())
      .finally(() => { this.inProgress = null; });
    return this.inProgress;
  }

  async syncPending() {
    const rejected = [];
    do {
      for (let change; this.active && (change = this.pending[0]);) {
        let addedAt;
        try {
          addedAt = await this.api.setRecipeFavorite(this.householdId,change.id,change.favorite);
        } catch (error) {
          if (!this.active) return rejected;
          if (!['P0002','42501','22023'].includes(error.code)) throw error;
          rejected.push(change.id);
        }
        if (!this.active) return rejected;
        const updated = this.saved.filter(row => row[0] !== change.id);
        if (addedAt) updated.push([change.id,addedAt]);
        this.store(updated);
        const key = this.pendingPrefix + change.id;
        if (this.read(key)?.token === change.token) this.storage.removeItem(key);
      }
      if (!this.active) return rejected;
      const rows = await this.api.recipeFavorites(this.householdId);
      if (!this.active) return rejected;
      this.store(rows.map(row => [row.recipe_id,row.added_at]));
    } while (this.pending.length);
    return rejected;
  }
}
