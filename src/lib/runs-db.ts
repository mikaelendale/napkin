// "Last good run" in IndexedDB (photos and circuit JSON are too big for localStorage). No library.
import type { SavedRun } from './saved-run'

const DB = 'napkin'
const STORE = 'runs'
const LAST_GOOD = 'last-good'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function tx<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(STORE, mode)
      const req = fn(t.objectStore(STORE))
      t.oncomplete = () => resolve(req.result)
      t.onerror = () => reject(t.error)
      t.onabort = () => reject(t.error)
    })
  } finally {
    db.close()
  }
}

export async function saveLastGoodRun(run: SavedRun): Promise<void> {
  await tx('readwrite', (s) => s.put(run, LAST_GOOD))
}

export async function loadLastGoodRun(): Promise<SavedRun | undefined> {
  try {
    const run = (await tx('readonly', (s) => s.get(LAST_GOOD))) as SavedRun | undefined
    return run?.version === 1 ? run : undefined
  } catch {
    return undefined
  }
}
