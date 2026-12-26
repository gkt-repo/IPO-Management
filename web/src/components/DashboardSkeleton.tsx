export function DashboardSkeleton({ view }: { view: 'grid' | 'table' }) {
  if (view === 'table') {
    return (
      <div className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
        <div className="space-y-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="skeleton-shimmer h-12 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="grid gap-3.5 md:grid-cols-2 xl:grid-cols-3">
      {Array.from({ length: 6 }).map((_, i) => (
        <div
          key={i}
          className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4"
        >
          <div className="flex items-start gap-3">
            <div className="skeleton-shimmer h-10 w-10 shrink-0 rounded-xl" />
            <div className="flex-1 space-y-2">
              <div className="skeleton-shimmer h-4 w-3/4 rounded" />
              <div className="skeleton-shimmer h-3 w-1/3 rounded" />
            </div>
          </div>
          <div className="skeleton-shimmer mt-3.5 h-5 w-2/3 rounded-full" />
          <div className="skeleton-shimmer mt-3 h-12 w-full rounded-xl" />
          <div className="mt-3 flex justify-between">
            <div className="skeleton-shimmer h-7 w-28 rounded-full" />
            <div className="skeleton-shimmer h-7 w-20 rounded-full" />
          </div>
        </div>
      ))}
    </div>
  );
}
