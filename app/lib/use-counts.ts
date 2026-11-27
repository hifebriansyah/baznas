import { create } from "zustand";
import { apiFetch } from "~/lib/api";

interface CountsState {
  /** permohonan per status, e.g. { aa: 3, ds: 1 } */
  counts: Record<string, number>;
  refresh: () => Promise<void>;
}

/** The numbers beside the status links in the sidebar. One copy shared by every page. */
export const usePermohonanCounts = create<CountsState>((set) => ({
  counts: {},
  refresh: async () => {
    try {
      const res = await apiFetch<{ by_status: Record<string, number> }>("/permohonan/counts");
      set({ counts: res.by_status });
    } catch {
      // the numbers are a convenience; keep the last ones
    }
  },
}));
