import { useEffect, useState } from "react";
import type { VaultSearchResult } from "@/data/types";

/** Full-text search across vault notes, debounced by 180ms while enabled. */
export function useVaultContentSearch(
  enabled: boolean,
  contentQuery: string,
  searchVaultContent: (query: string) => Promise<VaultSearchResult[]>
) {
  const [searchResults, setSearchResults] = useState<VaultSearchResult[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    const q = contentQuery.trim();
    if (!q) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(() => {
      void searchVaultContent(q)
        .then((res) => {
          if (!cancelled) {
            setSearchResults(res);
            setSearching(false);
          }
        })
        .catch(() => {
          if (!cancelled) setSearching(false);
        });
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [contentQuery, enabled, searchVaultContent]);

  return { searchResults, searching };
}
