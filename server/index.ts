// Production server (Cloud Run): the built app from dist/ and the api/*.ts handlers, the same ones `pnpm dev` serves
// through Vite (dev/api-plugin.ts). Handlers take a web Request and return a Response; the design stream (NDJSON)
// is piped through as it is written. Every other path is a file from dist/, or index.html for the app's own routes.
// Run with tsx (the sources import each other as .js): `pnpm start`.
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import path from 'node:path'
import { Readable } from 'node:stream'
import { gzipSync } from 'node:zlib'
import * as design from '../api/design.js'
import * as health from '../api/health.js'
import * as transcribe from '../api/transcribe.js'

type Handler = (request: Request) => Response | Promise<Response>
const ROUTES: Record<string, Record<string, unknown>> = { design, health, transcribe }
const DIST = path.resolve(import.meta.dirname, '..', 'dist')
const PORT = Number(process.env.PORT) || 8080
/** The most one response sends of a file: 8 MiB. */
const RANGE_MAX = 8 * 1024 * 1024

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.txt': 'text/plain; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
}
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.txt', '.wasm', '.webmanifest'])

async function api(name: string, req: IncomingMessage, res: ServerResponse) {
  const handler = ROUTES[name]?.[req.method ?? 'GET'] as Handler | undefined
  if (typeof handler !== 'function') {
    res.writeHead(ROUTES[name] ? 405 : 404).end()
    return
  }
  const chunks: Buffer[] = []
  for await (const c of req) chunks.push(c as Buffer)
  const headers = new Headers()
  for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v)
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD'
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
  const response = await handler(new Request(url, { method: req.method, headers, body: hasBody ? Buffer.concat(chunks) : undefined }))
  const out: Record<string, string> = {}
  response.headers.forEach((v, k) => (out[k] = v))
  // The design stream must reach the page as it is written, not when it ends.
  if (/ndjson|event-stream/.test(out['content-type'] ?? '')) Object.assign(out, { 'cache-control': 'no-cache', 'x-accel-buffering': 'no' })
  res.writeHead(response.status, out)
  if (response.body) Readable.fromWeb(response.body as never).pipe(res)
  else res.end()
}

/** Gzipped copies of the text files, made once on first request. */
const gz = new Map<string, Buffer>()

function sendFile(file: string, req: IncomingMessage, res: ServerResponse) {
  const ext = path.extname(file).toLowerCase()
  const headers: Record<string, string> = {
    'content-type': TYPES[ext] ?? 'application/octet-stream',
    // Vite's hashed files never change; everything else (index.html, public files) is checked each time.
    'cache-control': file.startsWith(path.join(DIST, 'assets')) ? 'public, max-age=31536000, immutable' : 'no-cache',
  }
  if (COMPRESSIBLE.has(ext) && /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''))) {
    let body = gz.get(file)
    if (!body) {
      body = gzipSync(readFileSync(file), { level: 6 })
      gz.set(file, body)
    }
    res.writeHead(200, { ...headers, 'content-encoding': 'gzip', vary: 'accept-encoding', 'content-length': String(body.length) })
    res.end(req.method === 'HEAD' ? undefined : body)
    return
  }
  const size = statSync(file).size
  headers['accept-ranges'] = 'bytes'
  // Video players ask for parts (Safari will not play without them). A part is at most RANGE_MAX: Cloud Run will not
  // send one response over 32 MiB unless it streams, and players ask again for the rest.
  const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''))
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
    const end = Math.min(range[1] && range[2] ? Number(range[2]) : size - 1, start + RANGE_MAX - 1, size - 1)
    if (start >= size || start > end) {
      res.writeHead(416, { 'content-range': `bytes */${size}` }).end()
      return
    }
    res.writeHead(206, { ...headers, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': String(end - start + 1) })
    if (req.method === 'HEAD') res.end()
    else createReadStream(file, { start, end }).pipe(res)
    return
  }
  // A big file goes out chunked (no length), which Cloud Run streams instead of refusing.
  res.writeHead(200, size > RANGE_MAX ? headers : { ...headers, 'content-length': String(size) })
  if (req.method === 'HEAD') res.end()
  else createReadStream(file).pipe(res)
}

function serveStatic(pathname: string, req: IncomingMessage, res: ServerResponse) {
  let rel: string
  try {
    rel = path.normalize(decodeURIComponent(pathname))
  } catch {
    res.writeHead(400).end()
    return
  }
  const file = path.join(DIST, rel)
  if (file.startsWith(DIST + path.sep) && existsSync(file) && statSync(file).isFile()) return sendFile(file, req, res)
  // A missing file with an extension (an old hashed asset) is a 404; any other path is one of the app's own routes.
  if (path.extname(rel) && !rel.endsWith('.html')) {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found')
    return
  }
  sendFile(path.join(DIST, 'index.html'), req, res)
}

const server = createServer((req, res) => {
  const { pathname } = new URL(req.url ?? '/', 'http://localhost')
  const m = pathname.match(/^\/api\/([a-z0-9-]+)\/?$/)
  const work = m ? api(m[1], req, res) : Promise.resolve(serveStatic(pathname, req, res))
  work.catch((err) => {
    console.error('[server]', req.method, pathname, err)
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'application/json' })
    res.end(res.headersSent ? undefined : JSON.stringify({ error: 'Something went wrong on the server.' }))
  })
})
// The design stream can run about two minutes (api/design.ts): never cut it off here.
server.requestTimeout = 0
server.listen(PORT, () => console.log(`napkin listening on :${PORT} (designer ${process.env.DESIGNER ?? 'fake'})`))
