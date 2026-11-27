import { useEffect, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Search, SlidersHorizontal, X } from "lucide-react";

export interface FilterDef {
  key: string;
  label: string;
  options: { value: string; label: string }[];
}

interface SearchFilterBarProps {
  search: string;
  onSearch: (value: string) => void;
  placeholder?: string;
  filters?: FilterDef[];
  /** The chosen value per filter key; a missing key means "not filtering by it". */
  value: Record<string, string | undefined>;
  onChange: (value: Record<string, string | undefined>) => void;
}

/**
 * Search and filter in one card, as in the ECG web app: a wide search field and one filter button.
 * The button opens a small panel (pick a criterion, then a value); the active filters show below as chips.
 */
export function SearchFilterBar({ search, onSearch, placeholder = "Cari", filters = [], value, onChange }: SearchFilterBarProps) {
  const [open, setOpen] = useState(false);
  const [sub, setSub] = useState<FilterDef | null>(null);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) {
        setOpen(false);
        setSub(null);
      }
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const active = filters.filter((f) => value[f.key]);
  const choose = (f: FilterDef, v: string, on: boolean) => {
    onChange({ ...value, [f.key]: on ? undefined : v });
    setOpen(false);
    setSub(null);
  };

  return (
    <div className="mb-6 space-y-4 rounded-xl border border-slate-200 bg-white p-5 sm:p-6">
      <div className="flex items-center gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder={placeholder}
            aria-label="Cari"
            className="w-full rounded-lg border border-slate-300 bg-white py-2.5 pr-4 pl-11 text-sm text-slate-900 transition placeholder:text-slate-400 focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 focus:outline-none"
          />
        </div>

        {filters.length > 0 && (
          <div className="relative" ref={ref}>
            <button
              type="button"
              title="Filter"
              aria-label="Filter"
              aria-expanded={open}
              onClick={() => {
                setOpen((o) => !o);
                setSub(null);
              }}
              className="flex h-[42px] w-[42px] items-center justify-center rounded-lg border border-slate-300 text-slate-600 transition hover:bg-slate-50"
            >
              <SlidersHorizontal className="h-[18px] w-[18px]" />
            </button>

            {open && (
              <div className="absolute top-full right-0 z-30 mt-2 w-64 rounded-xl border border-slate-200 bg-white p-2 shadow-lg">
                {!sub ? (
                  <>
                    <p className="mb-1 border-b border-slate-100 px-3 py-2 text-xs font-medium text-slate-500">Filter</p>
                    {filters.map((f) => (
                      <button
                        key={f.key}
                        type="button"
                        onClick={() => setSub(f)}
                        className="block w-full rounded-lg px-3 py-2.5 text-left transition hover:bg-slate-50"
                      >
                        <span className="flex items-center justify-between text-sm font-medium text-slate-900">
                          {f.label}
                          <ChevronRight className="h-4 w-4 text-slate-400" />
                        </span>
                        <span className="mt-1 block truncate text-xs text-slate-500">
                          {f.options.slice(0, 3).map((o) => o.label).join(", ")}
                        </span>
                      </button>
                    ))}
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => setSub(null)}
                      className="mb-1 flex w-full items-center gap-1.5 border-b border-slate-100 px-3 py-2 text-xs font-medium text-slate-500"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      {sub.label}
                    </button>
                    <div className="max-h-72 overflow-y-auto">
                      {sub.options.map((o) => {
                        const on = value[sub.key] === o.value;
                        return (
                          <button
                            key={o.value}
                            type="button"
                            onClick={() => choose(sub, o.value, on)}
                            className="flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-left text-sm text-slate-800 transition hover:bg-slate-50"
                          >
                            {o.label}
                            {on && <Check className="h-4 w-4 text-emerald-600" />}
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {(active.length > 0 || search) && (
        <div className="flex flex-wrap items-center gap-2.5">
          {active.map((f) => (
            <span
              key={f.key}
              className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3.5 py-1.5 text-xs font-medium text-slate-800"
            >
              <span className="text-slate-500">{f.label}:</span>
              {f.options.find((o) => o.value === value[f.key])?.label ?? value[f.key]}
              <button
                type="button"
                title="Hapus filter"
                aria-label={`Hapus filter ${f.label}`}
                onClick={() => onChange({ ...value, [f.key]: undefined })}
                className="text-slate-400 hover:text-slate-800"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </span>
          ))}
          <button
            type="button"
            onClick={() => {
              onSearch("");
              onChange({});
            }}
            className="px-1 text-sm font-medium text-slate-600 hover:text-emerald-700"
          >
            Reset
          </button>
        </div>
      )}
    </div>
  );
}
