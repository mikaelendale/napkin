// Photos: resize in the browser and keep the size, so boxes and rounded boards keep the photo's aspect.
import { photoToDataUrl } from './design-client'

/** bytes = size of the original file (samples only), used to match a hero sample to its saved run. */
export type Photo = { id: number; src: string; width: number; height: number; name: string; bytes?: number }

let nextId = 1

const MAX_UPLOAD_BYTES = 40 * 1024 * 1024

function imageSize(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight })
    img.onerror = () => reject(new Error("That file isn't a photo we can read."))
    img.src = src
  })
}

/** Resize to <= 1280 px JPEG (keeps uploads under Vercel's 4.5 MB body limit) and read its size. */
export async function loadPhoto(file: Blob, name = 'photo'): Promise<Photo> {
  if (file.type && !file.type.startsWith('image/')) throw new Error("That file isn't a photo we can read.")
  if (file.size > MAX_UPLOAD_BYTES) throw new Error('That photo is too large.')
  let src: string
  try {
    src = await photoToDataUrl(file)
  } catch {
    throw new Error("That file isn't a photo we can read.")
  }
  const { width, height } = await imageSize(src)
  return { id: nextId++, src, width, height, name }
}

/** Load a bundled sample by URL, through the same resize path as an upload. */
export async function loadPhotoFromUrl(url: string, name: string): Promise<Photo> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Couldn't load the sample (HTTP ${res.status}).`)
  const blob = await res.blob()
  return { ...(await loadPhoto(blob, name)), bytes: blob.size }
}

/** A photo from a saved run gets a fresh id, so its boxes reveal again. */
export function revivePhoto(p: Omit<Photo, 'id'>): Photo {
  return { ...p, id: nextId++ }
}
