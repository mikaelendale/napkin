import { cn } from "cn"

function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="skeleton"
      className={cn("rounded-md bg-[linear-gradient(180deg,#e7e7e3,#dadad6)]", className)}
      {...props}
    />
  )
}

export { Skeleton }
