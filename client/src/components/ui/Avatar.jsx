import { cn } from "@/lib/cn";

const TONES = ["#1E4BD2", "#1D6FD1", "#0F8B8D", "#C2410C", "#B4235A", "#4F7A28", "#4338CA", "#0E7490"];

function toneFor(text = "") {
  let h = 0;
  for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return TONES[h % TONES.length];
}

export function initialsOf(name = "") {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? "") + (parts.length > 1 ? parts[parts.length - 1][0] : "")).toUpperCase() || "?";
}

/** Initials avatar with a stable colour per person. */
export function Avatar({ name, size = "md", className, solid = false }) {
  const sizes = {
    sm: "size-7 text-[0.6875rem]",
    md: "size-9 text-[0.75rem]",
    lg: "size-14 text-lg",
    xl: "size-20 text-2xl",
  };
  return (
    <span
      className={cn("inline-flex shrink-0 items-center justify-center rounded-full font-bold", !solid && "ring-1 ring-inset", sizes[size], className)}
      style={
        solid
          ? { backgroundColor: toneFor(name), color: "#fff" }
          : { backgroundColor: `${toneFor(name)}1a`, color: toneFor(name), "--tw-ring-color": `${toneFor(name)}26` }
      }
      aria-hidden
    >
      {initialsOf(name)}
    </span>
  );
}
