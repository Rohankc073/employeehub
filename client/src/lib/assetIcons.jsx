// Asset type icons drawn for this app: two-tone (a soft fill plus a crisp outline), on the
// same 24×24 grid and stroke as the rest of the icons, so they read clearly even when small.
const base = {
  xmlns: "http://www.w3.org/2000/svg",
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.75,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
};
const soft = { fill: "currentColor", fillOpacity: 0.16 };

export function LaptopIcon({ className }) {
  return (
    <svg {...base} className={className}>
      <rect x="4" y="4.5" width="16" height="11" rx="1.6" {...soft} />
      <path d="M7.5 8h5" strokeOpacity="0.55" />
      <path d="M2 18.25h20a.75.75 0 0 1-.75.75H2.75A.75.75 0 0 1 2 18.25Z" fill="currentColor" />
      <path d="M10 18.25h4" stroke="#fff" strokeOpacity="0.9" strokeWidth="1.25" />
    </svg>
  );
}

export function PhoneIcon({ className }) {
  return (
    <svg {...base} className={className}>
      <rect x="6.25" y="2" width="11.5" height="20" rx="2.6" {...soft} />
      <path d="M10.5 4.75h3" strokeWidth="2" />
      <path d="M10.75 18.75h2.5" />
    </svg>
  );
}

export function SimIcon({ className }) {
  return (
    <svg {...base} className={className}>
      <path d="M8 2h7.25L19.5 6.25V20a2 2 0 0 1-2 2h-9.5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z" {...soft} />
      <rect x="9" y="10" width="7.5" height="8.5" rx="1.3" fill="currentColor" fillOpacity="0.85" stroke="none" />
      <path d="M9 14.25h7.5M12.75 10v4.25M11 18.5v-4.25M14.5 18.5v-4.25" stroke="#fff" strokeOpacity="0.85" strokeWidth="1.1" />
    </svg>
  );
}

export function IdCardIcon({ className }) {
  return (
    <svg {...base} className={className}>
      <rect x="2" y="5" width="20" height="14.5" rx="2.2" {...soft} />
      <path d="M10 5V3.25h4V5" />
      <circle cx="8" cy="11" r="2.1" fill="currentColor" fillOpacity="0.85" stroke="none" />
      <path d="M4.75 16.5c.55-1.5 1.75-2.25 3.25-2.25s2.7.75 3.25 2.25" />
      <path d="M14 10.5h4.5M14 13.5h4.5M14 16.5h2.75" />
    </svg>
  );
}

export function BoxIcon({ className }) {
  return (
    <svg {...base} className={className}>
      <path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5Z" {...soft} />
      <path d="M3.5 7.5 12 12l8.5-4.5M12 12v9" />
      <path d="m7.75 5.25 8.5 4.5" strokeOpacity="0.55" />
    </svg>
  );
}
