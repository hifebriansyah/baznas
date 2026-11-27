import { useEffect, useState } from "react";
import { apiFetch } from "~/lib/api";
import type { MasterItem } from "~/lib/types";

/** The names of a master list (`/asnaf`, `/program`), in the order they were set up. Empty until the list has loaded. */
function useMasterNames(path: string): string[] {
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    let active = true;
    apiFetch<MasterItem[]>(path)
      .then((items) => active && setNames(items.map((i) => i.nama)))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [path]);
  return names;
}

/** Master Data > Asnaf */
export const useAsnaf = () => useMasterNames("/asnaf");

/** Master Data > Program */
export const usePrograms = () => useMasterNames("/program");
