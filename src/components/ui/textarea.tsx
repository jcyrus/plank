import * as React from "react"
import { cn } from "cn"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-16 w-full rounded-[9px] border border-input bg-card px-2.5 py-2 text-base shadow-[inset_0_1px_1px_rgba(15,23,42,0.04)] transition-[color,background-color,border-color,box-shadow] duration-150 outline-none placeholder:text-muted-foreground/80 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-55 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 md:text-[13.5px] dark:bg-white/[0.04] dark:shadow-[inset_0_1px_1px_rgba(0,0,0,0.25)] dark:disabled:bg-white/[0.03] dark:aria-invalid:border-destructive/60 dark:aria-invalid:ring-destructive/35",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
