import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

const buttonVariants = cva(
  "group/button touch-target relative inline-flex shrink-0 items-center justify-center rounded-[9px] border border-transparent bg-clip-padding text-[13.5px] font-medium whitespace-nowrap transition-[color,background-color,border-color,box-shadow,opacity,scale,translate] duration-150 ease-[cubic-bezier(0.32,0.72,0,1)] outline-none select-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40 motion-safe:active:not-aria-[haspopup]:scale-[0.98] disabled:pointer-events-none disabled:opacity-45 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/35 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          "bg-primary text-primary-foreground shadow-[0_1px_2px_rgba(0,104,214,0.28),inset_0_1px_0_rgba(255,255,255,0.22)] hover:bg-[color-mix(in_oklch,var(--primary),black_6%)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.4),inset_0_1px_0_rgba(255,255,255,0.18)]",
        outline:
          "border-border bg-card text-foreground shadow-[0_1px_2px_rgba(15,23,42,0.04)] hover:bg-secondary/70 aria-expanded:bg-secondary aria-expanded:text-foreground dark:bg-white/[0.05] dark:shadow-none dark:hover:bg-white/[0.09] dark:aria-expanded:bg-white/[0.1]",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-[color-mix(in_oklch,var(--secondary),var(--foreground)_5%)] aria-expanded:bg-secondary aria-expanded:text-secondary-foreground",
        ghost:
          "text-foreground hover:bg-accent hover:text-foreground aria-expanded:bg-accent aria-expanded:text-foreground",
        destructive:
          "bg-destructive/10 text-destructive hover:bg-destructive/18 focus-visible:border-destructive/40 focus-visible:ring-destructive/20 dark:bg-destructive/15 dark:hover:bg-destructive/25 dark:focus-visible:ring-destructive/35",
        link: "text-primary-text underline-offset-4 hover:underline",
      },
      size: {
        default:
          "h-8 gap-1.5 px-3 pointer-coarse:h-9.5 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2.5",
        xs: "h-6 pointer-coarse:h-8 gap-1 rounded-[7px] px-2 text-xs in-data-[slot=button-group]:rounded-[9px] has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-7.5 pointer-coarse:h-9 gap-1.5 rounded-[8px] px-2.5 text-[12.5px] in-data-[slot=button-group]:rounded-[9px] has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-9.5 gap-1.5 rounded-[10px] px-3.5 text-[14px] has-data-[icon=inline-end]:pr-2.5 has-data-[icon=inline-start]:pl-3",
        icon: "size-8 pointer-coarse:size-9.5",
        "icon-xs":
          "size-6 pointer-coarse:size-8 rounded-[7px] in-data-[slot=button-group]:rounded-[9px] [&_svg:not([class*='size-'])]:size-3.5",
        "icon-sm":
          "size-7.5 pointer-coarse:size-9 rounded-[8px] in-data-[slot=button-group]:rounded-[9px] [&_svg:not([class*='size-'])]:size-4",
        "icon-lg": "size-9 rounded-[10px]",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
