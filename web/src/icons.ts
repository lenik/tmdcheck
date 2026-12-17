const svg = (body: string) =>
  `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const icons = {
  newFile: svg(
    '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/><path d="M12 12v6"/><path d="M9 15h6"/>',
  ),
  open: svg(
    '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  ),
  save: svg(
    '<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v6h8"/><path d="M8 20v-6h8v6"/>',
  ),
  saveAs: svg(
    '<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v6h8"/><path d="M14.5 14.5 19 19"/><path d="M13 19h6"/>',
  ),
  preview: svg('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  split: svg('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/>'),
  source: svg('<path d="m8 8-4 4 4 4"/><path d="m16 8 4 4-4 4"/><path d="m14 6-4 12"/>'),
  print: svg(
    '<path d="M7 8V4h10v4"/><rect x="5" y="8" width="14" height="8" rx="1.5"/><path d="M7 16h10v4H7z"/>',
  ),
  settings: svg(
    '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9c.3.6.9 1 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  ),
  autosave: svg('<path d="M5 4h11l3 3v13H5z"/><path d="M8 12h8"/><path d="m9 16 2 2 4-4"/>'),
  media: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9.2v5.6l5-2.8z"/>'),
  done: svg('<path d="M5 12.5 9.5 17 19 7"/>'),
  closed: svg('<rect x="5" y="5" width="14" height="14" rx="2"/><path d="M7 12h10"/>'),
  canceled: svg('<path d="M7 7l10 10"/><path d="M17 7 7 17"/>'),
  help: svg('<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.01"/><path d="M11 10h.01"/><path d="M15 10h.01"/><path d="M7 14h10"/>'),
  about: svg('<rect x="5" y="4" width="14" height="16" rx="2"/><path d="M9 9h6"/><path d="M9 13h6"/><path d="M9 17h3"/>'),
  design: svg('<path d="M4 20h4l10-10-4-4L4 16z"/><path d="m13 7 4 4"/>'),
  run: svg('<path d="M8 6.5v11l9-5.5z"/>'),
  history: svg('<path d="M4 12a8 8 0 1 0 2.2-5.5"/><path d="M4 5v4h4"/><path d="M12 8v5l3 2"/>'),
  quit: svg('<path d="M10 5H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h4"/><path d="M14 16l4-4-4-4"/><path d="M18 12H9"/>'),
  close: svg('<path d="M6 6l12 12"/><path d="M18 6 6 18"/>'),
  printSettings: svg(
    '<path d="M7 8V4h10v4"/><rect x="5" y="8" width="14" height="8" rx="1.5"/><path d="M7 16h10v4H7z"/><path d="M16 6h2"/>',
  ),
  check: svg('<path d="M5 12.5 9.5 17 19 7"/>'),
  rename: svg('<path d="M4 20h4l10-10-4-4L4 16z"/><path d="m13 7 4 4"/>'),
  locale: svg(
    '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 0 1 0 18"/><path d="M12 3a14 14 0 0 0 0 18"/>',
  ),
  indent: svg('<path d="M4 6h16"/><path d="M10 12h10"/><path d="M10 18h10"/><path d="M4 12h2"/><path d="M4 18h2"/>'),
  margin: svg('<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 8h8v8H8z"/>'),
  hide: svg('<path d="M3 12s4-7 9-7 9 7 9 7-4 7-9 7-9-7-9-7z"/><path d="M4 4l16 16"/>'),
  tabs: svg('<path d="M4 8h6l2 2h8v8H4z"/><path d="M4 8V6h6l2 2"/>'),
  font: svg('<path d="M5 19 12 5l7 14"/><path d="M8 14h8"/>'),
  size: svg('<path d="M3.5 18 8 6l4.5 12"/><path d="M5.2 14h5.6"/><path d="M14 18l2.4-7.2L18.8 18"/><path d="M15 15.4h2.8"/>'),
  list: svg(
    '<path d="M4 5.2h2.2"/><path d="M5.1 5.2v4.2"/><path d="M3.6 9.4h3"/><path d="M3.8 12.2c.4-1 2.6-1 2.6.4 0 1.2-2.4 1.4-2.6 2.8h2.8"/><path d="M3.8 17.4c.5-.8 2.4-.8 2.4.3 0 .7-.6 1-1.3 1 .8 0 1.5.4 1.5 1.2 0 1.1-2 1.2-2.6.3"/><path d="M10 7h10"/><path d="M10 12.4h10"/><path d="M10 17.8h10"/>',
  ),
  bullets: svg(
    '<rect x="3.2" y="5.4" width="3.4" height="3.4" rx="0.6" fill="currentColor" stroke="none"/><rect x="3.2" y="10.3" width="3.4" height="3.4" rx="0.6" fill="currentColor" stroke="none"/><rect x="3.2" y="15.2" width="3.4" height="3.4" rx="0.6" fill="currentColor" stroke="none"/><path d="M10 7.1h10"/><path d="M10 12h10"/><path d="M10 16.9h10"/>',
  ),
  table: svg('<rect x="4" y="5" width="16" height="14" rx="1"/><path d="M4 10h16"/><path d="M4 15h16"/><path d="M10 5v14"/><path d="M15 5v14"/>'),
  audio: svg('<path d="M9 18V6l10-2v12"/><circle cx="7" cy="18" r="2.2"/><circle cx="17" cy="16" r="2.2"/>'),
  record: svg('<rect x="9" y="4" width="6" height="10" rx="3"/><path d="M6.5 11a5.5 5.5 0 0 0 11 0"/><path d="M12 16.5V20"/><path d="M9 20h6"/>'),
  image: svg('<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="m21 16-5-5-8 8"/>'),
  video: svg('<rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3z"/>'),
  speech: svg('<path d="M5 6h14v9H9l-4 3z"/><path d="M9 10h6"/><path d="M9 13h4"/>'),
  navTree: svg('<path d="M6 4v16"/><path d="M6 8h6"/><path d="M6 14h8"/><path d="M12 8v3"/><path d="M14 14v3"/>'),
  navPlaces: svg('<path d="M12 21s6-5.2 6-10a6 6 0 1 0-12 0c0 4.8 6 10 6 10z"/><circle cx="12" cy="11" r="2"/>'),
  navHidden: svg('<path d="M3 12s4-7 9-7 9 7 9 7-4 7-9 7-9-7-9-7z"/><circle cx="12" cy="12" r="2.4"/>'),
  undo: svg('<path d="M8 8H4v4"/><path d="M4 12a8 8 0 1 0 2.2-5.5"/>'),
  redo: svg('<path d="M16 8h4v4"/><path d="M20 12a8 8 0 1 1-2.2-5.5"/>'),
  theme: svg(
    '<path d="M12 4.4c-4.2 0-7.6 3.2-7.6 7.1 0 4 3.3 7.3 7.3 7.3.8 0 1.4-.6 1.4-1.4v-.6c0-.7.6-1.3 1.3-1.3h1.4c2.3 0 4.2-1.9 4.2-4.2 0-3.7-3.3-6.9-8-6.9z"/><circle cx="8.3" cy="10.4" r=".85" fill="currentColor" stroke="none"/><circle cx="10.7" cy="8.5" r=".85" fill="currentColor" stroke="none"/><circle cx="13.4" cy="8.7" r=".85" fill="currentColor" stroke="none"/><circle cx="15.1" cy="10.8" r=".85" fill="currentColor" stroke="none"/><circle cx="14.4" cy="13.5" r="1.05"/>',
  ),
};
