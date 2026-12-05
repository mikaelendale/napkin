// Saved sessions in IndexedDB (photos and boards are too big for localStorage). No library.
// Its own database, so the "last good run" store (runs-db.ts) keeps its version. Two stores: the full sessions, and a
// small meta record per session for the list, so opening the list never loads photos and boards.
import { byRecent, isSession, KEEP_SESSIONS, pruneIds, toMeta, type Session, type SessionMeta } from './sessions'

const DB = 'napkin-sessions'
const SESSIONS = 'sessions'
const META = 'meta'

let dbPromise: Promise<IDBDatabase> | undefined

const hasStores = (db: IDBDatabase) => db.objectStoreNames.contains(SESSIONS) && db.objectStoreNames.contains(META)

function openAt(version?: number): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB, version)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(SESSIONS)) db.createObjectStore(SESSIONS, { keyPath: 'id' })
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META, { keyPath: 'id' })
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

function open(): Promise<IDBDatabase> {
  dbPromise ??= (async () => {
    let db = await openAt()
    // A database made without its stores (another script got there first): add them with a version bump.
    if (!hasStores(db)) {
      const next = db.version + 1
      db.close()
      db = await openAt(next)
    }
    // Another tab upgrading later: let it, and open again next time.
    db.onversionchange = () => {
      db.close()
      dbPromise = undefined
    }
    return db
  })().catch((err) => {
    dbPromise = undefined
    throw err
  })
  return dbPromise
}

function done(t: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    t.oncomplete = () => resolve()
    t.onerror = () => reject(t.error)
    t.onabort = () => reject(t.error)
  })
}

function read<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

/** Save (or replace) a session and its list entry; then keep only the most recent KEEP_SESSIONS. */
export async function saveSession(session: Session): Promise<void> {
  const db = await open()
  const t = db.transaction([SESSIONS, META], 'readwrite')
  t.objectStore(SESSIONS).put(session)
  const meta = t.objectStore(META)
  meta.put(toMeta(session))
  const all = (await read(meta.getAll())) as SessionMeta[]
  for (const id of pruneIds(all, KEEP_SESSIONS)) {
    t.objectStore(SESSIONS).delete(id)
    meta.delete(id)
  }
  await done(t)
}

export async function loadSession(id: string): Promise<Session | undefined> {
  try {
    const db = await open()
    const s = await read(db.transaction(SESSIONS, 'readonly').objectStore(SESSIONS).get(id))
    return isSession(s) ? s : undefined
  } catch {
    return undefined
  }
}

/** The list, newest first. Empty when storage isn't available (private mode). */
export async function listSessions(): Promise<SessionMeta[]> {
  try {
    const db = await open()
    const all = (await read(db.transaction(META, 'readonly').objectStore(META).getAll())) as SessionMeta[]
    return all.sort(byRecent)
  } catch {
    return []
  }
}

export async function deleteSession(id: string): Promise<void> {
  const db = await open()
  const t = db.transaction([SESSIONS, META], 'readwrite')
  t.objectStore(SESSIONS).delete(id)
  t.objectStore(META).delete(id)
  await done(t)
}
