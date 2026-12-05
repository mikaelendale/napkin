// Toasts are a small screen card (docs/DESIGN.md): ink glass, white text, grey icons, the blue accent only on success.
// The look lives in src/index.css (.napkin-toast): sonner injects unlayered CSS that layered utilities can't beat.
// Napkin is designed for paper, so the theme is fixed to light (no system dark mode).
import { CircleCheckIcon, InfoIcon, Loader2Icon, OctagonXIcon, TriangleAlertIcon } from "lucide-react"
import { Toaster as Sonner, type ToasterProps } from "sonner"

const Toaster = ({ ...props }: ToasterProps) => {
  return (
    <Sonner
      theme="light"
      className="toaster group"
      position="top-center"
      gap={10}
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      toastOptions={{ className: "napkin-toast" }}
      style={
        {
          "--normal-bg": "#141414",
          "--normal-text": "var(--screen-fg)",
          "--normal-border": "transparent",
          "--border-radius": "12px",
          "--width": "380px",
        } as React.CSSProperties
      }
      {...props}
    />
  )
}

export { Toaster }
