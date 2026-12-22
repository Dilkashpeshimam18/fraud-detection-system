/** In-memory stand-in for useDetailParam (no Next router in unit tests). */
import { useState } from "react";

export function useDetailParamMock(): [number | null, (id: number) => void, () => void] {
  const [id, setId] = useState<number | null>(null);
  return [id, setId, () => setId(null)];
}
