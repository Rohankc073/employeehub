import { useEffect } from "react";
import { useSearchParams } from "react-router-dom";

/**
 * Deep links like `?open=give` open a sheet once, then the param is dropped so
 * closing the sheet and refreshing doesn't bring it back.
 */
export function useOpenParam(onOpen) {
  const [params, setParams] = useSearchParams();
  const value = params.get("open");
  useEffect(() => {
    if (!value) return;
    onOpen(value);
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete("open");
        return next;
      },
      { replace: true }
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
}
