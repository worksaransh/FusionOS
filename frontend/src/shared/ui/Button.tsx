import { type ButtonHTMLAttributes, forwardRef } from 'react';
import clsx from 'clsx';
import { Loader2 } from 'lucide-react';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg' | 'icon';

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  /** Shows a spinner, disables the button and sets aria-busy. */
  loading?: boolean;
}

const variantClasses: Record<Variant, string> = {
  primary: 'bg-primary text-primary-foreground shadow-card hover:bg-primary-hover',
  secondary: 'bg-surface text-text border border-border shadow-card hover:bg-surface-muted hover:border-border-strong',
  ghost: 'text-text-secondary hover:bg-surface-muted hover:text-text',
  danger: 'bg-danger-solid text-white shadow-card hover:brightness-110',
};

// Touch screens get 44px targets; mouse users keep the denser desktop sizes.
const sizeClasses: Record<Size, string> = {
  sm: 'h-8 px-2.5 text-xs gap-1.5 pointer-coarse:h-11',
  md: 'h-9 px-3.5 text-sm gap-2 pointer-coarse:h-11',
  lg: 'h-11 px-5 text-sm gap-2',
  icon: 'h-9 w-9 pointer-coarse:h-11 pointer-coarse:w-11',
};

/**
 * Base button from the shared @fusionos/ui component set (06_UI_UX_DESIGN_SYSTEM.md §2).
 * Feature code composes this rather than styling raw <button> elements.
 */
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'primary', size = 'md', loading = false, disabled, className, children, ...props }, ref) => (
    <button
      ref={ref}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={clsx(
        'press inline-flex select-none items-center justify-center whitespace-nowrap rounded-control font-medium transition-[background-color,border-color,color,box-shadow,filter] duration-150',
        'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
        'disabled:pointer-events-none disabled:opacity-50',
        variantClasses[variant],
        sizeClasses[size],
        className,
      )}
      {...props}
    >
      {loading && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
      {children}
    </button>
  ),
);
Button.displayName = 'Button';
