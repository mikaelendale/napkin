// SVG to PNG on the server (resvg, a native module). Loaded lazily and optional: if it can't load on some host, a
// design round still runs, just without its picture.
type ResvgModule = typeof import('@resvg/resvg-js')

let loaded: Promise<ResvgModule | null> | undefined
const load = () =>
  (loaded ??= import('@resvg/resvg-js')
    .then((m) => ((m as { Resvg?: unknown }).Resvg ? m : ((m as unknown as { default: ResvgModule }).default ?? null)))
    .catch((err) => {
      console.error('[render-png] resvg unavailable, rounds go without pictures:', err instanceof Error ? err.message : err)
      return null
    }))

/** A PNG of the SVG, or null if resvg isn't available. No system fonts: the pictures have no text. */
export async function svgToPng(svg: string): Promise<Uint8Array | null> {
  const m = await load()
  if (!m) return null
  try {
    return new m.Resvg(svg, { font: { loadSystemFonts: false }, imageRendering: 0, shapeRendering: 2 }).render().asPng()
  } catch (err) {
    console.error('[render-png] render failed:', err instanceof Error ? err.message : err)
    return null
  }
}

export const toBase64 = (png: Uint8Array) => Buffer.from(png).toString('base64')
