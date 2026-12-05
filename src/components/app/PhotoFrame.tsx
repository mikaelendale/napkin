// Fits the photo (and its overlay) inside whatever space the card gives it, never past the card's edge.
// PhotoOverlay sizes its image with max-height: inherit, so a measured pixel max-height is passed down.
import { PhotoOverlay, type PhotoOverlayProps } from '@/components/PhotoOverlay'
import { useElementSize } from '@/hooks/use-element-size'

export function PhotoFrame(props: Omit<PhotoOverlayProps, 'className'>) {
  const [ref, size] = useElementSize<HTMLDivElement>()
  return (
    <div ref={ref} className="flex min-h-[50svh] flex-1 items-center justify-center overflow-hidden md:min-h-0">
      {size.height > 0 && (
        <div className="flex max-w-full justify-center" style={{ maxHeight: size.height }}>
          <PhotoOverlay {...props} className="max-h-[inherit] rounded-md" />
        </div>
      )}
    </div>
  )
}
