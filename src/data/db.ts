/**
 * Persistência local (IndexedDB) com esquema versionado, migrações e
 * instantâneo automático ANTES de qualquer migração (banco separado `forge-snapshots`).
 */

export const DB_NAME = 'forge';
export const SNAP_DB = 'forge-snapshots';

/** Stores e índices. Toda alteração de esquema exige nova entrada em MIGRATIONS. */
export const STORES = {
  profile: [],
  settings: [],
  nutritionGoals: ['from'],
  foods: ['barcode', 'source'],
  foodPortions: ['foodId'],
  meals: ['date'],
  mealEntries: ['date', 'mealId', 'foodId'],
  recipes: [],
  pantry: ['foodId'],
  shoppingLists: ['createdAt'],
  water: ['date'],
  weights: ['date'],
  measurements: ['date'],
  photos: ['date'],
  exercises: [],
  workoutPlans: [],
  workoutSessions: ['date'],
  exerciseSets: ['sessionId', 'date', 'exerciseId'],
  runningPlans: [],
  runningSessions: ['date'],
  runningRoutes: ['sessionId'],
  medications: [],
  medicationLogs: ['date', 'medicationId'],
  supplements: [],
  supplementLogs: ['date', 'supplementId'],
  sleep: ['date'],
  hunger: ['date'],
  mood: ['date'],
  activity: ['date'],
  habits: [],
  habitLogs: ['date', 'habitId'],
  achievements: ['key'],
  dailySummaries: ['date'],
  weeklyReports: ['weekStart'],
  memory: ['kind'],
  autopilotRuns: ['task', 'ts'],
  logs: ['ts'],
  syncRecords: ['kind'],
  kv: [],
} as const satisfies Record<string, readonly string[]>;

export type StoreName = keyof typeof STORES;
export const STORE_NAMES = Object.keys(STORES) as StoreName[];

/** Stores que nunca vão para exportação CSV/relatórios por conterem binários ou dados internos. */
export const INTERNAL_STORES: StoreName[] = ['logs', 'syncRecords', 'kv'];

type Migration = (db: IDBDatabase, tx: IDBTransaction, oldVersion: number) => void;

/** v1: esquema inicial completo. v2+: acrescente aqui (nunca edite migrações antigas). */
export const MIGRATIONS: Migration[] = [
  (db) => {
    for (const name of STORE_NAMES) {
      if (db.objectStoreNames.contains(name)) continue;
      const store = db.createObjectStore(name, { keyPath: 'id' });
      for (const idx of STORES[name]) store.createIndex(idx, idx, { unique: false });
    }
  },
];

export const DB_VERSION = MIGRATIONS.length;

function req<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Transação abortada'));
  });
}

async function currentVersion(name: string): Promise<number> {
  if (typeof indexedDB.databases === 'function') {
    const list = await indexedDB.databases();
    return list.find((d) => d.name === name)?.version ?? 0;
  }
  return new Promise((resolve) => {
    const r = indexedDB.open(name);
    r.onsuccess = () => {
      const v = r.result.version;
      r.result.close();
      resolve(v);
    };
    r.onupgradeneeded = () => {
      r.transaction?.abort();
    };
    r.onerror = () => resolve(0);
  });
}

export type ChangeListener = (store: StoreName, ids: string[], op: 'put' | 'delete' | 'clear') => void;

export class Database {
  private db!: IDBDatabase;
  private listeners = new Set<ChangeListener>();
  migratedFrom: number | null = null;

  constructor(private name = DB_NAME) {}

  async open(): Promise<void> {
    const existing = await currentVersion(this.name);
    if (existing > 0 && existing < DB_VERSION) {
      // backup pré-migração
      const old = await this.openRaw(existing);
      const dump = await dumpAll(old);
      old.close();
      await saveSnapshot(`pre-migracao-v${existing}-para-v${DB_VERSION}`, dump);
      this.migratedFrom = existing;
    }
    if (existing > DB_VERSION) throw new Error(`Banco de dados em versão mais nova (${existing}) que o app (${DB_VERSION}). Atualize o app; nenhum dado foi alterado.`);
    this.db = await this.openRaw(DB_VERSION);
    this.db.onversionchange = () => this.db.close();
  }

  private openRaw(version: number): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
      const r = indexedDB.open(this.name, version);
      r.onupgradeneeded = (ev) => {
        const db = r.result;
        const tx = r.transaction!;
        for (let v = ev.oldVersion; v < version; v++) MIGRATIONS[v](db, tx, ev.oldVersion);
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.onblocked = () => reject(new Error('Banco bloqueado por outra aba do FORGE. Feche-a e tente novamente.'));
    });
  }

  close(): void {
    this.db?.close();
  }

  onChange(fn: ChangeListener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(store: StoreName, ids: string[], op: 'put' | 'delete' | 'clear') {
    for (const l of this.listeners) {
      try {
        l(store, ids, op);
      } catch (e) {
        console.error('listener', e);
      }
    }
  }

  async get<T>(store: StoreName, id: string): Promise<T | undefined> {
    return req(this.db.transaction(store).objectStore(store).get(id)) as Promise<T | undefined>;
  }

  async getAll<T>(store: StoreName): Promise<T[]> {
    return req(this.db.transaction(store).objectStore(store).getAll()) as Promise<T[]>;
  }

  async byIndex<T>(store: StoreName, index: string, value: IDBValidKey | IDBKeyRange): Promise<T[]> {
    return req(this.db.transaction(store).objectStore(store).index(index).getAll(value)) as Promise<T[]>;
  }

  async range<T>(store: StoreName, index: string, from: IDBValidKey, to: IDBValidKey): Promise<T[]> {
    return this.byIndex<T>(store, index, IDBKeyRange.bound(from, to));
  }

  async count(store: StoreName): Promise<number> {
    return req(this.db.transaction(store).objectStore(store).count());
  }

  async put<T extends { id: string }>(store: StoreName, value: T, opts: { silent?: boolean } = {}): Promise<T> {
    const now = Date.now();
    const v = { ...value, createdAt: (value as any).createdAt ?? now, updatedAt: now };
    const tx = this.db.transaction(store, 'readwrite');
    tx.objectStore(store).put(v);
    await txDone(tx);
    if (!opts.silent) this.emit(store, [value.id], 'put');
    return v;
  }

  async putMany<T extends { id: string }>(store: StoreName, values: T[], opts: { silent?: boolean; keepTimestamps?: boolean } = {}): Promise<void> {
    if (!values.length) return;
    const now = Date.now();
    const tx = this.db.transaction(store, 'readwrite');
    const os = tx.objectStore(store);
    for (const v of values) os.put(opts.keepTimestamps ? v : { ...v, createdAt: (v as any).createdAt ?? now, updatedAt: now });
    await txDone(tx);
    if (!opts.silent) this.emit(store, values.map((v) => v.id), 'put');
  }

  async delete(store: StoreName, id: string): Promise<void> {
    const tx = this.db.transaction(store, 'readwrite');
    tx.objectStore(store).delete(id);
    await txDone(tx);
    this.emit(store, [id], 'delete');
  }

  async deleteMany(store: StoreName, ids: string[]): Promise<void> {
    if (!ids.length) return;
    const tx = this.db.transaction(store, 'readwrite');
    for (const id of ids) tx.objectStore(store).delete(id);
    await txDone(tx);
    this.emit(store, ids, 'delete');
  }

  async clear(store: StoreName): Promise<void> {
    const tx = this.db.transaction(store, 'readwrite');
    tx.objectStore(store).clear();
    await txDone(tx);
    this.emit(store, [], 'clear');
  }

  async dump(): Promise<Record<string, unknown[]>> {
    return dumpAll(this.db);
  }

  /** Substitui todo o conteúdo (restauração). Atômico: uma única transação. */
  async restore(data: Record<string, unknown[]>): Promise<void> {
    const names = STORE_NAMES;
    const tx = this.db.transaction(names, 'readwrite');
    for (const n of names) {
      const os = tx.objectStore(n);
      os.clear();
      for (const v of (data[n] ?? []) as any[]) if (v && typeof v.id === 'string') os.put(v);
    }
    await txDone(tx);
    for (const n of names) this.emit(n, [], 'clear');
  }

  async wipe(): Promise<void> {
    const tx = this.db.transaction(STORE_NAMES, 'readwrite');
    for (const n of STORE_NAMES) tx.objectStore(n).clear();
    await txDone(tx);
    for (const n of STORE_NAMES) this.emit(n, [], 'clear');
  }
}

async function dumpAll(db: IDBDatabase): Promise<Record<string, unknown[]>> {
  const names = Array.from(db.objectStoreNames);
  const tx = db.transaction(names);
  const out: Record<string, unknown[]> = {};
  await Promise.all(names.map(async (n) => (out[n] = await req(tx.objectStore(n).getAll()))));
  return out;
}

// ---------- Instantâneos locais (backup pré-migração e diário) ----------
function openSnapDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(SNAP_DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('snapshots', { keyPath: 'id' });
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export interface Snapshot {
  id: string;
  label: string;
  ts: number;
  schema: number;
  data: Record<string, unknown[]>;
}

export async function saveSnapshot(label: string, data: Record<string, unknown[]>, keep = 3): Promise<string> {
  const db = await openSnapDb();
  const id = `${Date.now()}`;
  const tx = db.transaction('snapshots', 'readwrite');
  const os = tx.objectStore('snapshots');
  os.put({ id, label, ts: Date.now(), schema: DB_VERSION, data } satisfies Snapshot);
  await txDone(tx);
  // poda: mantém `keep` instantâneos diários + todos os pré-migração
  const all = await listSnapshots();
  const daily = all.filter((s) => !s.label.startsWith('pre-migracao')).sort((a, b) => b.ts - a.ts);
  const remove = daily.slice(keep);
  if (remove.length) {
    const t2 = db.transaction('snapshots', 'readwrite');
    for (const s of remove) t2.objectStore('snapshots').delete(s.id);
    await txDone(t2);
  }
  db.close();
  return id;
}

export async function listSnapshots(): Promise<Omit<Snapshot, 'data'>[]> {
  const db = await openSnapDb();
  const all = (await req(db.transaction('snapshots').objectStore('snapshots').getAll())) as Snapshot[];
  db.close();
  return all.map(({ data: _d, ...rest }) => rest).sort((a, b) => b.ts - a.ts);
}

export async function loadSnapshot(id: string): Promise<Snapshot | undefined> {
  const db = await openSnapDb();
  const s = (await req(db.transaction('snapshots').objectStore('snapshots').get(id))) as Snapshot | undefined;
  db.close();
  return s;
}

export async function deleteAllSnapshots(): Promise<void> {
  const db = await openSnapDb();
  const tx = db.transaction('snapshots', 'readwrite');
  tx.objectStore('snapshots').clear();
  await txDone(tx);
  db.close();
}
