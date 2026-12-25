import { type ReactNode } from 'react';
import { ArrowUpRight, ArrowDownRight, Minus, ChevronRight } from 'lucide-react';
import clsx from 'clsx';
import { Skeleton } from './Skeleton';

type Tone = 'primary' | 'success' | 'warning' | 'danger' | 'info' | 'purple';

interface StatsCardProps {
  title: string;
  value: string | number;
  change?: string | number;
  changeType?: 'positive' | 'negative' | 'neutral';
  description?: string;
  icon?: ReactNode;
  tone?: Tone;
  loading?: boolean;
  /** Makes the whole card a button (e.g. open the related screen). */
  onClick?: () => void;
}

const toneClasses: Record<Tone, string> = {
  primary: 'bg-primary/10 text-primary',
  success: 'bg-success/10 text-success',
  warning: 'bg-warning/15 text-warning',
  danger: 'bg-danger/10 text-danger',
  info: 'bg-info/10 text-info',
  purple: 'bg-purple/10 text-purple',
};

export function StatsCard({ title, value, change, changeType = 'neutral', description, icon, tone = 'primary', loading, onClick }: StatsCardProps) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={clsx(
        'group relative flex min-w-0 flex-col rounded-card border border-border bg-surface p-4 text-left shadow-card',
        onClick && 'press cursor-pointer transition-[box-shadow,border-color] duration-200 hover:border-primary/40 hover:shadow-raised',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium text-text-muted sm:text-[13px]">{title}</p>
        {icon && <div className={clsx('shrink-0 rounded-lg p-2', toneClasses[tone])} aria-hidden="true">{icon}</div>}
      </div>
      {loading ? (
        <Skeleton className="mt-1 h-7 w-24" />
      ) : (
        <p className="tabular mt-1 truncate text-xl font-bold tracking-tight text-text sm:text-2xl" title={String(value)}>
          {value}
        </p>
      )}

      {(change !== undefined || description) && (
        <div className="mt-2 flex items-center gap-2 text-xs">
          {change !== undefined && (
            <span
              className={clsx(
                'inline-flex items-center font-medium',
                changeType === 'positive' ? 'text-success' : changeType === 'negative' ? 'text-danger' : 'text-text-muted',
              )}
            >
              {changeType === 'positive' && <ArrowUpRight size={14} className="mr-0.5" />}
              {changeType === 'negative' && <ArrowDownRight size={14} className="mr-0.5" />}
              {changeType === 'neutral' && <Minus size={14} className="mr-0.5" />}
              {change}
            </span>
          )}
          {description && <span className="line-clamp-2 text-text-muted">{description}</span>}
        </div>
      )}
      {onClick && (
        <ChevronRight size={16} aria-hidden="true" className="absolute bottom-4 right-3 text-text-muted opacity-0 transition-opacity group-hover:opacity-100" />
      )}
    </Tag>
  );
}
