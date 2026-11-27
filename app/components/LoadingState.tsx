import { Loader2 } from "lucide-react";

/** Shown while a page's data is still on its way (revision: "adakan loading state ketika data belum terbuka"). */
export function LoadingState({ className = "py-20" }: { className?: string }) {
  return (
    <div role="status" aria-live="polite" className={`flex items-center justify-center gap-3 text-sm text-slate-500 ${className}`}>
      <Loader2 className="h-5 w-5 animate-spin text-emerald-600" />
      <span>Memuat…</span>
    </div>
  );
}

/** A card-shaped placeholder, for pages whose layout is known before the data arrives. */
export function SkeletonBlock({ className = "h-36" }: { className?: string }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-xl border border-slate-200 bg-white ${className}`} />;
}
