import { cn } from "@/lib/cn";

export const APP_NAME = "EmployeeHub";

// Paths taken from the "Search Human" artwork (5000-unit canvas), with the M redrawn as an E.
const PERSON =
  "M1186.46 1130.64C592.9 2209.84 1199.95 4300.79 3088.55 3693.74C754.781 3916.33 1171.7 1440.96 2818.75 1420.68C2208.53 1306.35 1741.23 1593.09 1314.62 1994C1184.32 1744.47 1143.76 1455.74 1186.46 1130.64Z" +
  "M1672.1 1461.15C1672.1 1561.73 1589.06 1643.26 1486.61 1643.26C1384.17 1643.26 1301.13 1561.73 1301.13 1461.15C1301.13 1360.57 1384.17 1279.03 1486.61 1279.03C1589.06 1279.03 1672.1 1360.57 1672.1 1461.15Z";
const LENS =
  "M4073.98 3738.24L3573.07 3237.33C3772.78 3018.27 3894.58 2726.93 3894.58 2407.14C3894.58 1726.63 3337.57 1171.86 2657.07 1174.49C2457.4 1175.26 2268.9 1223.53 2102.3 1308.57C2226.2 1263.79 2359.82 1239.37 2499.17 1239.37C3144.13 1239.37 3666.94 1762.24 3666.94 2407.13C3666.94 3052.02 3144.13 3574.9 2499.17 3574.9C2359.82 3574.9 2226.2 3550.48 2102.3 3505.69C2270.25 3591.42 2460.46 3639.78 2661.93 3639.78C2923.8 3639.78 3166.54 3558.06 3366.19 3418.82L3879.8 3932.43C3904.38 3957 3944.22 3957 3968.8 3932.43L4073.98 3827.25C4098.56 3802.67 4098.56 3762.82 4073.98 3738.24Z";
const LETTER_E = "M2160 1829.5H3040V2089H2454V2376H2930V2634H2454V2922H3040V3182H2160Z";

/** The EmployeeHub mark: a person holding up a magnifier around the E. `light` is for dark backgrounds. */
export function LogoMark({ className, light = false }) {
  const ink = light ? "#ffffff" : "#0f172a";
  const blue = light ? "#5b9bff" : "#1d71b8";
  return (
    <svg viewBox="520 1000 3640 3060" className={cn("h-8 w-auto shrink-0", className)} aria-hidden>
      <path d={PERSON} fill={ink} />
      <path d={LENS} fill={blue} />
      <path d={LETTER_E} fill={ink} />
    </svg>
  );
}

/** Mark + name. `light` is for dark backgrounds. */
export function Logo({ light = false, className, showName = true, nameClassName }) {
  return (
    <span className={cn("flex items-center gap-2", className)}>
      <LogoMark light={light} />
      {showName && (
        <span className={cn("text-[0.9375rem] font-semibold tracking-tight", light ? "text-white" : "text-ink", nameClassName)}>
          Employee<span className={light ? "text-nav-active" : "text-accent"}>Hub</span>
        </span>
      )}
    </span>
  );
}
