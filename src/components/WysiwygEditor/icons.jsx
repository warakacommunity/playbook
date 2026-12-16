/** Small inline SVG icons (stroke = currentColor). Decorative: always aria-hidden. */
const P = {
  paragraph: <path d="M13 4v16M17 4v16M19 4H9.5a4.5 4.5 0 0 0 0 9H13" />,
  h2: <><path d="M4 6v12M12 6v12M4 12h8" /><path d="M16 10.5a2.5 2.5 0 1 1 4.2 1.8L16 18h5" /></>,
  h3: <><path d="M4 6v12M12 6v12M4 12h8" /><path d="M16.5 8.5h4l-2.5 3a2.5 2.5 0 1 1-2 4" /></>,
  h4: <><path d="M4 6v12M12 6v12M4 12h8" /><path d="M19 18V8l-4 6h6" /></>,
  heading: <path d="M6 4v16M18 4v16M6 12h12" />,
  bold: <path d="M7 5h6a3.5 3.5 0 0 1 0 7H7zM7 12h7a3.5 3.5 0 0 1 0 7H7z" />,
  italic: <path d="M19 4h-9M14 20H5M15 4 9 20" />,
  code: <path d="m16 18 6-6-6-6M8 6l-6 6 6 6" />,
  inlinecode: <><path d="m9 8-4 4 4 4M15 8l4 4-4 4" /></>,
  link: <><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" /><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" /></>,
  bullet: <><path d="M9 6h11M9 12h11M9 18h11" /><circle cx="4.5" cy="6" r="1" /><circle cx="4.5" cy="12" r="1" /><circle cx="4.5" cy="18" r="1" /></>,
  numbered: <><path d="M10 6h10M10 12h10M10 18h10M4 4h1v4M4 8h2M6 18H4l2-2.5A1 1 0 0 0 4 14.5" /></>,
  quote: <path d="M3 21c3 0 7-1 7-8V5H3v7h4c0 3-1 5-4 5zM14 21c3 0 7-1 7-8V5h-7v7h4c0 3-1 5-4 5z" />,
  undo: <><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></>,
  redo: <><path d="m15 14 5-5-5-5" /><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" /></>,
  clear: <><path d="M4 7V4h16v3M9 20h6M12 4v16" /><path d="m3 3 18 18" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  callout: <><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M12 8v5M12 16.5v.5" /></>,
  table: <><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 10h18M3 15h18M10 4v16" /></>,
  image: <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="9" cy="10" r="2" /><path d="m21 16-5-5-9 9" /></>,
  video: <><rect x="2" y="5" width="14" height="14" rx="2" /><path d="m16 10 6-3v10l-6-3" /></>,
  details: <><path d="m6 9 6 6 6-6" /><path d="M4 4h16M4 20h16" /></>,
  divider: <><path d="M3 12h18" /><path d="M8 7h8M8 17h8" opacity=".4" /></>,
  citation: <><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z" /><path d="M8 7h8M8 11h6" /></>,
  template: <><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M8 8h8M8 12h8M8 16h5" /></>,
  edit: <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></>,
  trash: <><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></>,
  close: <path d="M18 6 6 18M6 6l12 12" />,
  markdown: <><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M6 15V9l2.5 3L11 9v6M15 9v6M13 13l2 2 2-2" /></>,
  warn: <><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /><path d="M12 9v4M12 17h.01" /></>,
  check: <path d="M20 6 9 17l-5-5" />,
  upload: <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m17 8-5-5-5 5M12 3v12" /></>,
};

export function Icon({ name, size = 18 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {P[name] || P.paragraph}
    </svg>
  );
}
