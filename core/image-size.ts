// The pixel size of a base64 photo (JPEG, PNG or WebP) from its header, without decoding it. check_design needs the
// photo's width / height to measure a designed outline in mm. Pure: works in Node and the browser.

/** Width and height of a base64 image (or data URL), or null if the header isn't one we know. */
export function imageSize(base64OrDataUrl: string): { width: number; height: number } | null {
  const b64 = base64OrDataUrl.replace(/^data:[^,]*,/, '')
  // Headers sit near the start, but a JPEG's size marker can follow a large EXIF block: read up to 256 KB.
  let bytes: Uint8Array
  try {
    const head = b64.slice(0, 349_528).replace(/[^A-Za-z0-9+/]/g, '')
    bytes = Uint8Array.from(atob(head.slice(0, head.length - (head.length % 4))), (c) => c.charCodeAt(0))
  } catch {
    return null
  }
  const u16be = (i: number) => (bytes[i] << 8) | bytes[i + 1]
  const u32be = (i: number) => ((bytes[i] << 24) | (bytes[i + 1] << 16) | (bytes[i + 2] << 8) | bytes[i + 3]) >>> 0
  const u16le = (i: number) => bytes[i] | (bytes[i + 1] << 8)
  const u24le = (i: number) => bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16)
  const ok = (width: number, height: number) => (width > 0 && height > 0 ? { width, height } : null)

  // PNG: IHDR right after the signature
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return ok(u32be(16), u32be(20))
  // JPEG: walk the markers to the first start-of-frame
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    let i = 2
    while (i + 9 < bytes.length) {
      if (bytes[i] !== 0xff) return null
      const marker = bytes[i + 1]
      if (marker === 0xff) {
        i += 1
        continue
      }
      const sof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
      if (sof) return ok(u16be(i + 7), u16be(i + 5))
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2
        continue
      }
      i += 2 + u16be(i + 2)
    }
    return null
  }
  // WebP: RIFF....WEBP, then VP8 / VP8L / VP8X
  if (u32be(0) === 0x52494646 && u32be(8) === 0x57454250) {
    const chunk = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15])
    if (chunk === 'VP8 ') return ok(u16le(26) & 0x3fff, u16le(28) & 0x3fff)
    if (chunk === 'VP8L') {
      const b = bytes.subarray(21, 25)
      return ok(1 + (((b[1] & 0x3f) << 8) | b[0]), 1 + (((b[3] & 0xf) << 10) | (b[2] << 2) | ((b[1] & 0xc0) >> 6)))
    }
    if (chunk === 'VP8X') return ok(1 + u24le(24), 1 + u24le(27))
  }
  return null
}

/** Photo width / height from a base64 image, or undefined. */
export function imageAspect(base64OrDataUrl: string | undefined): number | undefined {
  const size = base64OrDataUrl ? imageSize(base64OrDataUrl) : null
  return size ? size.width / size.height : undefined
}
