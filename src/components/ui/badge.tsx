import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"
import { Slot } from "radix-ui"

const badgeVariants = cva(
  "inline-flex w-fit shrink-0 items-center justify-center gap-1 overflow-hidden rounded-[5px] border border-transparent px-1.5 py-0.5 font-mono text-[11px] leading-4 tracking-[0.02em] whitespace-nowrap tabular-nums transition-[color,box-shadow] outline-none focus-visible:ring-2 focus-visible:ring-blue/50 aria-invalid:border-destructive [&>svg]:pointer-events-none [&>svg]:size-3",
  {
    variants: {
      variant: {
        default: "bg-blue text-white [a&]:hover:bg-blue-deep",
        secondary: "seg-alu text-ink/75",
        destructive: "bg-destructive text-white [a&]:hover:bg-destructive/90",
        outline: "border-ink/15 text-ink/70 shadow-[inset_0_1px_0_rgb(255_255_255/0.7)] [a&]:hover:border-ink/30 [a&]:hover:text-ink",
        ghost: "text-ink/70 [a&]:hover:bg-ink/[0.06] [a&]:hover:text-ink",
        link: "text-blue underline-offset-4 [a&]:hover:underline",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function Badge({
  className,
  variant = "default",
  asChild = false,
  ...props
}: React.ComponentProps<"span"> &
  VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "span"

  return (
    <Comp
      data-slot="badge"
      data-variant={variant}
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  )
}

export { Badge, badgeVariants }
