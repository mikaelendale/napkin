// Every drawing is a session, saved in this browser (IndexedDB) and put back as it was on reload: the photo and its
// marks, the plan with your edits, the board, the look and the conversation. The id sits in the URL hash (#s=…) and
// in localStorage, so a reload or a copied link in the same browser reopens it.
// Saves are debounced and only happen when something settles (a photo chosen, the plan, an edit, a build, a toggle,
// a change finishing or failing), never on each streamed token. An upload is a session at once; a sample or a
// replay only once you do something with it (edit it, build it, change it), so trying samples doesn't fill the list.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { IntentSpec } from '../../core/schema.js'
import type { Board, NapkinState, useNapkin } from './use-napkin'
import { sameSpec } from '@/lib/edit-spec'
import { deleteSession, listSessions, loadSession, saveSession } from '@/lib/sessions-db'
import { newSessionId, sessionIdFromHash, thumbSize, toSession, type Session, type SessionMeta } from '@/lib/sessions'
import type { Drawing } from '@/lib/trace-photo'

/** A saved session with the app's own board and traced drawing in it. */
type Saved = Session<Board, Drawing>

type Napkin = ReturnType<typeof useNapkin>

const LAST_KEY = 'napkin:session'
const SAVE_DELAY_MS = 600

/** The session for the photo on screen. `saved` once it is in the list; `readSpec` is the plan as the agent wrote it. */
type Current = { id: string; photoId: number; createdAt: number; saved: boolean; thumb?: string; readSpec?: IntentSpec }

/** Point the URL hash and localStorage at a session, or at none. replaceState: no history entry per save. */
function writeLocation(id: string | undefined) {
  try {
    if (id) localStorage.setItem(LAST_KEY, id)
    else localStorage.removeItem(LAST_KEY)
  } catch {
    // storage off: the hash still works for this tab
  }
  const url = `${location.pathname}${location.search}${id ? `#s=${id}` : ''}`
  if (url !== `${location.pathname}${location.search}${location.hash}`) history.replaceState(history.state, '', url)
}

function initialId(): string | undefined {
  const fromHash = sessionIdFromHash(location.hash)
  if (fromHash) return fromHash
  try {
    return localStorage.getItem(LAST_KEY) ?? undefined
  } catch {
    return undefined
  }
}

/** A small JPEG of the photo for the list. */
function makeThumb(src: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => {
      const { width, height } = thumbSize(img.naturalWidth, img.naturalHeight, 160)
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const ctx = canvas.getContext('2d')
      if (!ctx) return reject(new Error('no canvas'))
      ctx.drawImage(img, 0, 0, width, height)
      resolve(canvas.toDataURL('image/jpeg', 0.72))
    }
    img.onerror = () => reject(new Error('thumbnail'))
    img.src = src
  })
}

/** Worth keeping: an upload, anything already saved, or a sample or replay you edited, built or changed. */
function worthKeeping(s: NapkinState, c: Current): boolean {
  if (c.saved || s.source?.kind === 'upload') return true
  return s.stage === 'board' || s.chat.some((t) => t.ask.kind === 'change') || (c.readSpec !== undefined && s.spec !== c.readSpec)
}

export function useSession(napkin: Napkin) {
  const { state, restore, buildIt, reset, drawingNow } = napkin
  // The saved session and the photo it belongs to; it is the current one while that photo is on screen.
  const [saved, setSaved] = useState<{ id: string; photoId: number }>()
  const currentId = saved && saved.photoId === state.photo?.id ? saved.id : undefined
  const [sessions, setSessions] = useState<SessionMeta[]>([])
  // True while the session in the URL is loading on first paint, so the page doesn't flash the Draw step first.
  const [restoring, setRestoring] = useState(() => Boolean(initialId()))
  const cur = useRef<Current | null>(null)
  const stateRef = useRef(state)
  useLayoutEffect(() => {
    stateRef.current = state
  })
  const needsBuild = useRef(false)
  const pending = useRef(false)
  const chain = useRef<Promise<void>>(Promise.resolve())

  const refresh = useCallback(async () => setSessions(await listSessions()), [])

  /** Save what is on screen now. Saves run one after another, each with the latest state. */
  const saveNow = useCallback(() => {
    pending.current = false
    chain.current = chain.current.then(async () => {
      const c = cur.current
      const s0 = stateRef.current
      if (!c || !s0.photo || s0.photo.id !== c.photoId) return
      if (s0.change || s0.restyling) return // a change in flight is saved once it finishes or fails
      if (!c.thumb) c.thumb = await makeThumb(s0.photo.src).catch(() => undefined)
      const drawing = await drawingNow().catch(() => undefined)
      const s = stateRef.current
      if (cur.current !== c || s.photo?.id !== c.photoId || s.change || s.restyling) return
      // While a saved board's build log plays back, the board isn't on screen yet: keep the saved one.
      const board = s.board ?? (s.savedBoard && sameSpec(s.savedBoard.spec, s.spec) ? s.savedBoard.board : undefined)
      const session = toSession(s, c, { board, drawing })
      if (!session) return
      try {
        await saveSession(session)
      } catch {
        return // private mode or storage full: nothing is kept, the page still works
      }
      if (cur.current !== c) return
      c.saved = true
      setSaved({ id: c.id, photoId: c.photoId })
      writeLocation(c.id)
      await refresh()
    })
    return chain.current
  }, [drawingNow, refresh])

  /** Reopen a saved session. Resolves false if it is gone. */
  const open = useCallback(
    async (id: string): Promise<boolean> => {
      if (cur.current?.id === id && cur.current.saved) return true
      if (pending.current) await saveNow() // keep the one on screen first
      const session = (await loadSession(id)) as Saved | undefined
      if (!session) return false
      const photo = restore(session)
      cur.current = { id: session.id, photoId: photo.id, createdAt: session.createdAt, saved: true, thumb: session.thumb }
      setSaved({ id: session.id, photoId: photo.id })
      writeLocation(session.id)
      // Saved while the board was building: build it again from the plan.
      needsBuild.current = session.stage === 'board' && Boolean(session.spec) && !session.board
      return true
    },
    [restore, saveNow],
  )

  /** Delete a saved session. Deleting the one on screen also clears the screen (a new drawing). Resolves the record, for Undo. */
  const remove = useCallback(
    async (id: string): Promise<Saved | undefined> => {
      const session = (await loadSession(id)) as Saved | undefined
      await deleteSession(id).catch(() => undefined)
      if (cur.current?.id === id) {
        cur.current = null
        pending.current = false
        writeLocation(undefined)
        reset()
      }
      setSessions((list) => list.filter((m) => m.id !== id))
      return session
    },
    [reset],
  )

  /** Put a deleted session back in the list (Undo). */
  const undoRemove = useCallback(
    async (session: Saved) => {
      await saveSession(session).catch(() => undefined)
      await refresh()
    },
    [refresh],
  )

  // First paint: reopen the session in the URL (or the last one in this browser).
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    const id = initialId()
    if (!id) {
      void listSessions().then(setSessions)
      return
    }
    // open() sets state only after the saved session has loaded (async), never during this effect.
    // eslint-disable-next-line react/set-state-in-effect
    void open(id)
      .then((ok) => {
        if (!ok) writeLocation(undefined)
      })
      .finally(() => {
        setRestoring(false)
        void refresh()
      })
  }, [open, refresh])

  // Another session's id typed or pasted into the URL.
  useEffect(() => {
    const onHash = () => {
      const id = sessionIdFromHash(location.hash)
      if (id && id !== cur.current?.id) void open(id)
    }
    window.addEventListener('hashchange', onHash)
    return () => window.removeEventListener('hashchange', onHash)
  }, [open])

  // A new photo is a new session; no photo (New drawing) is none.
  const photoId = state.photo?.id
  useEffect(() => {
    if (photoId === undefined) {
      if (cur.current) {
        cur.current = null
        pending.current = false
        writeLocation(undefined)
      }
      return
    }
    if (cur.current?.photoId === photoId) return
    cur.current = { id: newSessionId(), photoId, createdAt: Date.now(), saved: false }
    pending.current = false
    writeLocation(undefined)
  }, [photoId])

  // Save when something settles: debounced, and only for these fields (streamed thoughts and drafts don't count).
  const { stage, spec, board, look, chat, agentError, change, restyling } = state
  useEffect(() => {
    const c = cur.current
    const s = stateRef.current
    if (!c || !s.photo || c.photoId !== s.photo.id) return
    if (c.readSpec === undefined && s.spec && !s.thinking) c.readSpec = s.spec
    if (!worthKeeping(s, c)) return
    pending.current = true
    const timer = window.setTimeout(() => void saveNow(), SAVE_DELAY_MS)
    return () => window.clearTimeout(timer)
  }, [photoId, stage, spec, board, look, chat, agentError, change, restyling, saveNow])

  // Leaving the page with a save still waiting: save now.
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === 'hidden' && pending.current) void saveNow()
    }
    const onHide = () => pending.current && void saveNow()
    document.addEventListener('visibilitychange', flush)
    window.addEventListener('pagehide', onHide)
    return () => {
      document.removeEventListener('visibilitychange', flush)
      window.removeEventListener('pagehide', onHide)
    }
  }, [saveNow])

  // A session saved mid-build comes back without its board: build it once the restored plan is on screen.
  useEffect(() => {
    if (!needsBuild.current) return
    if (state.stage === 'board' && state.spec && !state.board && !state.building) {
      needsBuild.current = false
      void buildIt()
    }
  }, [state.stage, state.spec, state.board, state.building, buildIt])

  return { currentId, sessions, restoring, open, remove, undoRemove, refresh }
}
