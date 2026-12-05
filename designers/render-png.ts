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

/**
 * The one font for pictures with words in them (a built circuit's schematic: R1, 1kΩ, GND). Bundled, because a
 * server may have no fonts at all. Noto Sans, SIL Open Font License 1.1 (fonts/OFL.txt).
 */
let fontPath: string | null | undefined
async function textFont(): Promise<string | null> {
  if (fontPath !== undefined) return fontPath
  const { existsSync } = await import('node:fs')
  const { fileURLToPath } = await import('node:url')
  const { join } = await import('node:path')
  const here = (() => {
    try {
      return fileURLToPath(new URL('./fonts/NotoSans-Regular.ttf', import.meta.url))
    } catch {
      return ''
    }
  })()
  fontPath = [here, join(process.cwd(), 'designers/fonts/NotoSans-Regular.ttf')].find((p) => p && existsSync(p)) ?? null
  return fontPath
}

/**
 * A PNG of the SVG, or null if resvg isn't available. No system fonts: board pictures have no text; with `text`, the
 * bundled font draws any words (schematics). `width` scales the picture to that many pixels wide.
 */
export async function svgToPng(svg: string, opts: { text?: boolean; width?: number; background?: string } = {}): Promise<Uint8Array | null> {
  const m = await load()
  if (!m) return null
  try {
    const font = opts.text ? await textFont() : null
    return new m.Resvg(svg, {
      font: font
        ? { loadSystemFonts: false, fontFiles: [font], defaultFontFamily: 'Noto Sans', sansSerifFamily: 'Noto Sans', serifFamily: 'Noto Sans', monospaceFamily: 'Noto Sans' }
        : { loadSystemFonts: false },
      imageRendering: 0,
      shapeRendering: 2,
      ...(opts.width ? { fitTo: { mode: 'width' as const, value: opts.width } } : {}),
      ...(opts.background ? { background: opts.background } : {}),
    })
      .render()
      .asPng()
  } catch (err) {
    console.error('[render-png] render failed:', err instanceof Error ? err.message : err)
    return null
  }
}

export const toBase64 = (png: Uint8Array) => Buffer.from(png).toString('base64')
