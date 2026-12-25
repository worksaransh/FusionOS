import type { HTMLAttributes } from 'react';
import clsx from 'clsx';

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  /** Adds hover lift for cards that act as links or buttons. */
  interactive?: boolean;
  /** Removes the default padding (e.g. for cards that hold a table or list). */
  flush?: boolean;
}

export function Card({ className, interactive, flush, ...props }: CardProps) {
  return (
    <div
      className={clsx(
        'rounded-card border border-border bg-surface shadow-card',
        !flush && 'p-4 sm:p-5',
        interactive && 'transition-[box-shadow,border-color,transform] duration-200 hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-raised',
        className,
      )}
      {...props}
    />
  );
}
