// Photos: resize in the browser and keep the size, so boxes and rounded boards keep the photo's aspect.
import { photoToDataUrl } from './design-client'

export type Photo = { id: number; src: string; width: number; height: number; name: string }

let nextId = 1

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
  const src = await photoToDataUrl(file)
  const { width, height } = await imageSize(src)
  return { id: nextId++, src, width, height, name }
}

/** Load a bundled sample by URL, through the same resize path as an upload. */
export async function loadPhotoFromUrl(url: string, name: string): Promise<Photo> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`Couldn't load the sample (HTTP ${res.status}).`)
  return loadPhoto(await res.blob(), name)
}
