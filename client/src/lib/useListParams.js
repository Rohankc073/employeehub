import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router-dom";

/**
 * List state (page, search, filters) lives in the URL, so it survives refresh,
 * the back button works, and a filtered list can be shared as a link.
 */
export function useListParams(defaults) {
  const [params, setParams] = useSearchParams();

  const values = useMemo(() => {
    const out = { ...defaults };
    for (const key of Object.keys(defaults)) {
      const v = params.get(key);
      if (v !== null) out[key] = typeof defaults[key] === "number" ? Number(v) || defaults[key] : v;
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  const update = useCallback(
    (patch) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          // Changing any filter sends you back to page 1.
          if (!("page" in patch)) next.delete("page");
          for (const [k, v] of Object.entries(patch)) {
            if (v === defaults[k] || v === "" || v == null) next.delete(k);
            else next.set(k, String(v));
          }
          return next;
        },
        { replace: true }
      );
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [setParams]
  );

  return [values, update, params, setParams];
}
