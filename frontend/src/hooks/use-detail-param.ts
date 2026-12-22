"use client";

import { useCallback } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/** Parse a positive integer record id from a query-string value. */
export function parseRecordId(value: string | null): number | null {
  if (!value || !/^\d{1,10}$/.test(value)) return null;
  const id = Number(value);
  return id >= 1 && id <= 2_147_483_647 ? id : null;
}

/**
 * Keeps the open detail record in the URL (?id=42), so details can be linked
 * from other pages and survive a reload. Other query parameters are kept.
 */
export function useDetailParam(name = "id"): [number | null, (id: number) => void, () => void] {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const id = parseRecordId(searchParams.get(name));

  const setParam = useCallback(
    (value: number | null) => {
      const params = new URLSearchParams(searchParams.toString());
      if (value === null) params.delete(name);
      else params.set(name, String(value));
      const query = params.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [name, pathname, router, searchParams],
  );

  const open = useCallback((value: number) => setParam(value), [setParam]);
  const close = useCallback(() => setParam(null), [setParam]);
  return [id, open, close];
}
