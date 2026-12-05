// Turns raw errors into one plain sentence plus one action, for the agent, the build and photos.
export type Friendly = { message: string; action: string; detail?: string }

export type ErrorKind = 'agent' | 'build' | 'photo' | 'sample'

const offline = () => typeof navigator !== 'undefined' && navigator.onLine === false

export function friendlyError(raw: unknown, kind: ErrorKind): Friendly {
  const text = raw instanceof Error ? raw.message : String(raw ?? '')
  const t = text.toLowerCase()

  if (offline() || /failed to fetch|networkerror|network error|load failed|err_internet/.test(t)) {
    return kind === 'build'
      ? { message: "Couldn't download the part footprints. The board builder needs the internet.", action: 'Try again' }
      : { message: "Can't reach the server. Check the connection.", action: 'Try again' }
  }
  if (kind === 'photo' || kind === 'sample') {
    if (/too large|413/.test(t)) return { message: 'That photo is too big to send.', action: 'Upload another photo' }
    if (kind === 'sample') return { message: "Couldn't load that sample.", action: 'Try again', detail: text }
    return { message: "That file isn't a photo we can read. Use a JPEG or PNG.", action: 'Upload another photo' }
  }
  if (kind === 'build') {
    if (/timed out|timeout/.test(t)) return { message: 'Building the board took too long.', action: 'Try again' }
    return { message: "The board didn't build.", action: 'Try again', detail: text }
  }
  // agent
  if (/took too long|timed out|timeout|aborted/.test(t)) return { message: 'The agent took too long to answer.', action: 'Try again' }
  if (/429|rate limit|quota|resource_exhausted|too many requests/.test(t)) {
    return { message: 'Gemini is busy right now.', action: 'Try again in a few seconds' }
  }
  if (/413|too large/.test(t)) return { message: 'That photo is too big to send.', action: 'Upload another photo' }
  if (/http 5\d\d|internal|unavailable|overloaded|503/.test(t)) return { message: 'The server had a problem.', action: 'Try again' }
  if (/without a design/.test(t)) return { message: 'The agent stopped without a design.', action: 'Try again' }
  return { message: "The agent couldn't finish this one.", action: 'Try again', detail: text }
}
