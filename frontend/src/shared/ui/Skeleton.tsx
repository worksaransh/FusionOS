interface SkeletonProps {
  className?: string;
  rows?: number;
}

export function Skeleton({ className = 'h-4 w-full', rows = 1 }: SkeletonProps) {
  if (rows > 1) {
    return (
      <div className="space-y-2" aria-hidden="true">
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className={`animate-skeleton rounded-md ${className}`} />
        ))}
      </div>
    );
  }
  return <div aria-hidden="true" className={`animate-skeleton rounded-md ${className}`} />;
}

export function TableSkeleton({ rows = 5, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <div role="status" aria-label="Loading" className="w-full space-y-3 rounded-card border border-border bg-surface p-4">
      <span className="sr-only">Loading...</span>
      <div className="hidden gap-4 border-b border-border pb-3 sm:flex">
        {Array.from({ length: cols }).map((_, i) => (
          <Skeleton key={i} className="h-3 flex-1" />
        ))}
      </div>
      {Array.from({ length: Math.min(rows, 8) }).map((_, r) => (
        <div key={r} className="flex flex-col gap-2 border-b border-border-subtle py-2 last:border-0 sm:flex-row sm:gap-4">
          {Array.from({ length: cols }).map((_, c) => (
            <Skeleton key={c} className={`h-4 sm:flex-1 ${c === 0 ? 'w-2/3' : 'w-1/2'} sm:w-auto`} />
          ))}
        </div>
      ))}
    </div>
  );
}
