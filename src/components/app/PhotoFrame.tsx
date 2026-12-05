// Fits the photo (and its overlay) inside whatever space the sheet gives it, never past the sheet's edge.
// PhotoOverlay sizes its image with max-height: inherit, so a measured pixel max-height is passed down.
// The photo multiplies onto the paper, so a doodle on white card reads as if it were drawn on the sheet.
import { PhotoOverlay, type PhotoOverlayProps } from '@/components/PhotoOverlay'
import { useElementSize } from '@/hooks/use-element-size'

export function PhotoFrame(props: Omit<PhotoOverlayProps, 'className'>) {
  const [ref, size] = useElementSize<HTMLDivElement>()
  return (
    <div ref={ref} className="flex min-h-[50svh] flex-1 items-center justify-center overflow-hidden py-3 md:min-h-0">
      {size.height > 0 && (
        <div className="flex max-w-full justify-center [&_img]:mix-blend-multiply" style={{ maxHeight: size.height }}>
          <PhotoOverlay {...props} className="max-h-[inherit] rounded-[3px]" />
        </div>
      )}
    </div>
  )
}
