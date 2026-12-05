// Saved sessions: one per drawing, with everything needed to put it back on screen as it was (the photo and its
// marks, the plan with the user's edits, the board, the look, the conversation). The pure parts live here, so the
// tests can load them in Node; sessions-db.ts stores them in IndexedDB.
// The record is generic over the app's board and traced drawing (use-napkin.ts's Board, trace-photo.ts's Drawing),
// which it stores as they are; this module stays free of browser imports.
import type { IntentSpec, LedColor } from '../../core/schema.js'
import type { ChatTurn } from './chat.js'
import type { Step, TimedEvent } from './live-events.js'

/** The same shapes as use-napkin.ts's Stage and Look, and photo.ts's Photo without its id. */
export type SessionStage = 'draw' | 'understand' | 'board'
export type SessionLook = { cutToDrawing: boolean; printDrawing: boolean }
export type SavedPhoto = { src: string; width: number; height: number; name: string; bytes?: number }

export type Session<Board = unknown, Drawing = unknown> = {
  version: 1
  id: string
  title: string
  createdAt: number
  updatedAt: number
  /** Where the photo came from. A sample keeps its id, so a retry can still fall back to its saved run. */
  source: { kind: 'upload' } | { kind: 'sample'; sampleId: string } | { kind: 'replay' }
  photo: SavedPhoto
  /** A small JPEG of the photo for the list (data URL), made once. */
  thumb?: string
  stage: SessionStage
  spec?: IntentSpec
  agentMs?: number
  board?: Board
  drawing?: Drawing
  look: SessionLook
  /** The first read's steps and timed events. */
  steps: Step[]
  events?: TimedEvent[]
  chat: ChatTurn[]
}

/** What the list shows, kept in its own store so opening the list never loads photos and boards. */
export type SessionMeta = Pick<Session, 'id' | 'title' | 'createdAt' | 'updatedAt' | 'thumb' | 'stage'> & { colors: LedColor[] }

export const KEEP_SESSIONS = 30

/** "cat badge" -> "Cat badge"; no plan yet -> "Untitled drawing". */
export function sessionTitle(spec?: Pick<IntentSpec, 'theme'>): string {
  const theme = spec?.theme?.trim()
  return theme ? theme.charAt(0).toUpperCase() + theme.slice(1) : 'Untitled drawing'
}

export function toMeta(s: Session<unknown, unknown>): SessionMeta {
  return {
    id: s.id,
    title: s.title,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    thumb: s.thumb,
    stage: s.stage,
    colors: (s.spec?.lights ?? []).map((l) => l.color),
  }
}

/** Newest first. */
export const byRecent = (a: Pick<SessionMeta, 'updatedAt'>, b: Pick<SessionMeta, 'updatedAt'>) => b.updatedAt - a.updatedAt

/** The ids to delete so only the `keep` most recently used sessions stay. */
export function pruneIds(metas: Pick<SessionMeta, 'id' | 'updatedAt'>[], keep = KEEP_SESSIONS): string[] {
  return [...metas]
    .sort(byRecent)
    .slice(keep)
    .map((m) => m.id)
}

/** The thumbnail's size: the photo scaled so its longer side is `max`, never scaled up. */
export function thumbSize(width: number, height: number, max = 160): { width: number; height: number } {
  const k = Math.min(1, max / Math.max(width, height, 1))
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) }
}

/** "Just now", "5 min ago", "3 h ago", "Yesterday", "4 days ago", then the date ("28 Nov"). */
export function relativeTime(then: number, now = Date.now()): string {
  const s = Math.max(0, now - then) / 1000
  if (s < 60) return 'Just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  const startOfDay = (t: number) => new Date(new Date(t).toDateString()).getTime()
  const days = Math.round((startOfDay(now) - startOfDay(then)) / 86_400_000)
  if (days === 0) return `${Math.floor(s / 3600)} h ago`
  if (days === 1) return 'Yesterday'
  if (days < 7) return `${days} days ago`
  const d = new Date(then)
  const month = d.toLocaleString('en-GB', { month: 'short' })
  return new Date(now).getFullYear() === d.getFullYear() ? `${d.getDate()} ${month}` : `${d.getDate()} ${month} ${d.getFullYear()}`
}

/** A new session id: short, sortable by time, safe in a URL hash. */
export function newSessionId(now = Date.now()): string {
  return `${now.toString(36)}${Math.random().toString(36).slice(2, 7)}`
}

/** The session id in a URL hash ("#s=abc"), if any. */
export function sessionIdFromHash(hash: string): string | undefined {
  const m = /(?:^#|&)s=([a-z0-9]+)/i.exec(hash)
  return m?.[1]
}

/** The part of the page state (use-napkin.ts's NapkinState) a session is made from. */
type OnScreen = {
  photo?: SavedPhoto & { id: number }
  source?: { kind: 'upload' } | { kind: 'sample'; sample: { id: string } } | { kind: 'replay' }
  stage: SessionStage
  spec?: IntentSpec
  agentMs?: number
  look: SessionLook
  steps: Step[]
  chat: ChatTurn[]
}

/**
 * The session to save for what is on screen. `board` is the board on screen, or the saved board for this plan while
 * its build log plays back; `drawing` is the traced doodle, once traced. The first read's steps and events come from
 * the conversation's first turn (a change replaces the steps on screen).
 */
export function toSession<Board, Drawing>(
  s: OnScreen,
  meta: { id: string; createdAt: number; thumb?: string },
  extra: { board?: Board; drawing?: Drawing } = {},
  now = Date.now(),
): Session<Board, Drawing> | undefined {
  if (!s.photo) return undefined
  const { id: _photoId, ...photo } = s.photo
  const first = s.chat[0]?.ask.kind === 'photo' ? s.chat[0] : undefined
  const source: Session['source'] =
    s.source?.kind === 'sample' ? { kind: 'sample', sampleId: s.source.sample.id } : { kind: s.source?.kind === 'replay' ? 'replay' : 'upload' }
  return {
    version: 1,
    id: meta.id,
    title: sessionTitle(s.spec),
    createdAt: meta.createdAt,
    updatedAt: now,
    source,
    photo,
    ...(meta.thumb ? { thumb: meta.thumb } : {}),
    stage: s.stage,
    ...(s.spec ? { spec: s.spec, agentMs: s.agentMs } : {}),
    ...(extra.board ? { board: extra.board } : {}),
    ...(extra.drawing ? { drawing: extra.drawing } : {}),
    look: s.look,
    steps: first?.reply.steps.length ? first.reply.steps : s.stage === 'understand' ? s.steps : [],
    ...(first?.reply.events?.length ? { events: first.reply.events } : {}),
    chat: s.chat,
  }
}

/** Is this a session record this version can open? Old or broken records are skipped, never thrown on. */
export function isSession(x: unknown): x is Session {
  const s = x as Session | undefined
  return Boolean(s && s.version === 1 && typeof s.id === 'string' && s.photo?.src && Array.isArray(s.chat) && s.look)
}
