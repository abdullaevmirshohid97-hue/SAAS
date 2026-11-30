import { useEffect, useState } from 'react';

/** Qiymat o'zgarishini kechiktirish (qidiruvda har harfga so'rov ketmasin). */
export function useDebounced<T>(v: T, ms = 300): T {
  const [d, setD] = useState(v);
  useEffect(() => {
    const t = setTimeout(() => setD(v), ms);
    return () => clearTimeout(t);
  }, [v, ms]);
  return d;
}
