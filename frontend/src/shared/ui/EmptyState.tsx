import { type ReactNode } from 'react';
import { Inbox } from 'lucide-react';
import clsx from 'clsx';
import { Button } from './Button';

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  /** Smaller version for use inside tables and cards. */
  compact?: boolean;
}

export function EmptyState({ icon, title, description, actionLabel, onAction, compact }: EmptyStateProps) {
  return (
    <div
      className={clsx(
        'flex animate-fade-in flex-col items-center justify-center text-center',
        compact ? 'px-4 py-8' : 'rounded-card border border-dashed border-border bg-surface/60 p-8 sm:p-12',
      )}
    >
      <div
        className={clsx(
          'mb-3 flex items-center justify-center rounded-2xl bg-gradient-to-br from-primary/15 to-accent/10 text-primary',
          compact ? 'h-11 w-11' : 'h-14 w-14',
        )}
        aria-hidden="true"
      >
        {icon || <Inbox size={compact ? 20 : 26} />}
      </div>
      <p className={clsx('font-semibold text-text', compact ? 'text-sm' : 'text-base')}>{title}</p>
      {description && <p className="mt-1 max-w-sm text-sm text-text-muted">{description}</p>}
      {actionLabel && onAction && (
        <div className="mt-4">
          <Button type="button" onClick={onAction}>
            {actionLabel}
          </Button>
        </div>
      )}
    </div>
  );
}
