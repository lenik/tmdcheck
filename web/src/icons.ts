const svg = (body: string) =>
  `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const icons = {
  newFile: svg('<path d="M5 3h9l5 5v13H5z"/><path d="M14 3v5h5"/>'),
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
  kanban: svg('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/><path d="M15 4v16"/><path d="M5.5 8h1"/><path d="M11.5 8h1"/><path d="M17.5 8h1"/><path d="M5.5 12h1"/><path d="M11.5 12h1"/>'),
  graph: svg('<circle cx="12" cy="12" r="2.4"/><circle cx="5" cy="6" r="1.8"/><circle cx="19" cy="6" r="1.8"/><circle cx="5" cy="18" r="1.8"/><circle cx="19" cy="18" r="1.8"/><path d="M6.5 7.3 10.2 10.5"/><path d="M17.5 7.3 13.8 10.5"/><path d="M6.5 16.7 10.2 13.5"/><path d="M17.5 16.7 13.8 13.5"/>'),
  share: svg('<path d="M15 5 21 11 15 17"/><path d="M21 11H11a7 7 0 0 0-7 7v1"/>'),
  shareApp: svg('<circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="m8.3 10.7 7.4-4.4"/><path d="m8.3 13.3 7.4 4.4"/>'),
  shareTask: svg('<path d="M21 11.5a8.5 8.5 0 0 1-8.5 8.5 8.6 8.6 0 0 1-3.8-.9L3 21l1.9-5.7A8.5 8.5 0 1 1 21 11.5z"/>'),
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
  fullscreen: svg('<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>'),
  lock: svg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
  clock: svg('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  calendar: svg('<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4"/><path d="M8 3v4"/><path d="M3 10h18"/>'),
  rowAbove: svg('<rect x="3" y="13" width="18" height="7" rx="1"/><path d="M12 4v6"/><path d="M9 7h6"/>'),
  rowBelow: svg('<rect x="3" y="4" width="18" height="7" rx="1"/><path d="M12 14v6"/><path d="M9 17h6"/>'),
  colLeft: svg('<rect x="13" y="3" width="7" height="18" rx="1"/><path d="M4 12h6"/><path d="M7 9v6"/>'),
  colRight: svg('<rect x="4" y="3" width="7" height="18" rx="1"/><path d="M14 12h6"/><path d="M17 9v6"/>'),
  about: svg('<circle cx="12" cy="12" r="9"/><path d="M12 16v-4"/><path d="M12 8h.01"/>'),
  design: svg('<path d="M4 20h4l10-10-4-4L4 16z"/><path d="m13 7 4 4"/>'),
  run: svg('<path d="M8 6.5v11l9-5.5z"/>'),
  typewriter: svg('<path d="M4 6h16" opacity="0.35"/><path d="M3 12h18"/><path d="M4 18h16" opacity="0.35"/><circle cx="12" cy="12" r="2" fill="currentColor" stroke="none"/>'),
  history: svg('<path d="M4 12a8 8 0 1 0 2.2-5.5"/><path d="M4 5v4h4"/><path d="M12 8v5l3 2"/>'),
  quit: svg('<path d="M10 5H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h4"/><path d="M14 16l4-4-4-4"/><path d="M18 12H9"/>'),
  close: svg('<path d="M6 6l12 12"/><path d="M18 6 6 18"/>'),
  trash: svg(
    '<path d="M4.5 7h15"/><path d="M9 7V4.8h6V7"/><path d="M6.5 7l.8 12.2h9.4L17.5 7"/><path d="M10 10.2v6.2"/><path d="M14 10.2v6.2"/>',
  ),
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
    '<path d="M4.6 5.6 6.4 4.4v8.4"/><path d="M4.8 12.8h3.2"/><circle cx="9.4" cy="12.2" r="0.75" fill="currentColor" stroke="none"/><path d="M12.4 7.2h7"/><path d="M12.4 12h7"/><path d="M12.4 16.8h7"/>',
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
  navIcloud: svg('<path d="M7.5 18h9.2a3.8 3.8 0 0 0 .4-7.58A5.2 5.2 0 0 0 7.2 9.2 3.6 3.6 0 0 0 7.5 18z"/>'),
  navProject: svg('<path d="M4 7h6l2 2h8v10H4z"/><path d="M4 7V5h5l2 2"/>'),
  navOutline: svg('<path d="M4 6h16"/><path d="M8 12h12"/><path d="M12 18h8"/><circle cx="5" cy="12" r="1"/><circle cx="9" cy="18" r="1"/>'),
  navMaxLevels: svg('<path d="M5 6h14"/><path d="M5 12h10"/><path d="M5 18h6"/><path d="M17 10v8"/><path d="M14 15h6"/>'),
  navExpandTo: svg('<path d="M4 6h10"/><path d="M4 12h7"/><path d="M4 18h4"/><path d="m15 9 4 4-4 4"/>'),
  navCollapseTo: svg('<path d="M4 6h10"/><path d="M4 12h7"/><path d="M4 18h4"/><path d="m19 9-4 4 4 4"/>'),
  navCompact: svg('<path d="M4 6h16"/><path d="M4 10h16"/><path d="M4 14h16"/><path d="M4 18h16"/>'),
  navWrap: svg('<path d="M3 6h18"/><path d="M3 12h15a3 3 0 0 1 0 6h-4"/><path d="m16 15-3 3 3 3"/>'),
  navNumbering: svg('<path d="M5 7h4"/><path d="M5 12h4"/><path d="M5 17h4"/><path d="M12 7h7"/><path d="M12 12h7"/><path d="M12 17h7"/>'),
  navHidden: svg('<path d="M3 12s4-7 9-7 9 7 9 7-4 7-9 7-9-7-9-7z"/><circle cx="12" cy="12" r="2.4"/>'),
  undo: svg('<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>'),
  redo: svg('<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>'),
  cut: svg('<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.12 15.88"/><path d="M14.47 14.48 20 20"/><path d="M8.12 8.12 12 12"/>'),
  copy: svg('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>'),
  paste: svg('<rect x="8" y="2" width="8" height="4" rx="1"/><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"/>'),
  revert: svg('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>'),
  search: svg('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>'),
  replace: svg('<path d="M4 7h11l-3-3"/><path d="M20 17H9l3 3"/><path d="M4 17h3"/><path d="M17 7h3"/>'),
  arrowDown: svg('<path d="M12 5v14"/><path d="m6 13 6 6 6-6"/>'),
  arrowUp: svg('<path d="M12 19V5"/><path d="m6 11 6-6 6 6"/>'),
  command: svg('<path d="m7 8 4 4-4 4"/><path d="M13 16h5"/><rect x="3" y="4" width="18" height="16" rx="2"/>'),
  exportDoc: svg('<path d="M12 3v12"/><path d="m8 7 4-4 4 4"/><path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>'),
  importDoc: svg('<path d="M12 15V3"/><path d="m8 11 4 4 4-4"/><path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>'),
  sync: svg('<path d="M21 12a9 9 0 0 0-15.5-6.3L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 15.5 6.3L21 16"/><path d="M16 16h5v5"/>'),
  unlock: svg('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 7.4-2"/>'),
  sort: svg('<path d="M4 6h11"/><path d="M4 12h7"/><path d="M4 18h4"/><path d="M17 6v12"/><path d="m14 15 3 3 3-3"/>'),
  group: svg('<rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/>'),
  folder: svg('<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>'),
  file: svg('<path d="M5 3h9l5 5v13H5z"/><path d="M14 3v5h5"/>'),
  text: svg('<path d="M5 3h9l5 5v13H5z"/><path d="M14 3v5h5"/><path d="M8.5 12h7"/><path d="M8.5 15.5h7"/><path d="M8.5 18.5h4.5"/>'),
  theme: svg(
    '<path d="M12 4.4c-4.2 0-7.6 3.2-7.6 7.1 0 4 3.3 7.3 7.3 7.3.8 0 1.4-.6 1.4-1.4v-.6c0-.7.6-1.3 1.3-1.3h1.4c2.3 0 4.2-1.9 4.2-4.2 0-3.7-3.3-6.9-8-6.9z"/><circle cx="8.3" cy="10.4" r=".85" fill="currentColor" stroke="none"/><circle cx="10.7" cy="8.5" r=".85" fill="currentColor" stroke="none"/><circle cx="13.4" cy="8.7" r=".85" fill="currentColor" stroke="none"/><circle cx="15.1" cy="10.8" r=".85" fill="currentColor" stroke="none"/><circle cx="14.4" cy="13.5" r="1.05"/>',
  ),
  look: svg(
    '<rect x="3" y="3" width="7.5" height="7.5" rx="1.5"/><path d="m4.8 6.8 1.4 1.4 2.6-2.7"/><circle cx="17.2" cy="6.8" r="3.8"/><path d="M6.8 13.5 10.5 17.2 6.8 21 3 17.2z"/><rect x="13.2" y="14.2" width="7.8" height="6" rx="3"/>',
  ),
  keyboard: svg(
    '<rect x="2.5" y="6" width="19" height="12" rx="2"/><path d="M6 10h.01M9.5 10h.01M13 10h.01M16.5 10h.01M7.5 13h.01M11 13h.01M14.5 13h.01M18 13h.01M8 15.5h8"/>',
  ),
};

const levelSvg = (body: string) =>
  `<svg class="nav-outline-level-svg" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

/** Theme-tinted outline icons for parent tasks at levels 1–6 (stroke uses currentColor). */
export const outlineLevelIcons: readonly string[] = [
  levelSvg('<rect x="3" y="2" width="10" height="12" rx="1.5"/><path d="M5.5 5.5h5M5.5 8h5M5.5 10.5h3"/>'),
  levelSvg('<path d="M2.5 5.8h4.1l1.2 1.4H13.5v5.8a1 1 0 0 1-1 1H3.5a1 1 0 0 1-1-1z"/><path d="M2.5 5.8V4.3a1 1 0 0 1 1-1H6.1L7.3 4.6"/>'),
  levelSvg('<path d="M4 4.5h8"/><path d="M4 8h8"/><path d="M4 11.5h5"/>'),
  levelSvg('<rect x="3.1" y="3.1" width="3.3" height="3.3" rx="0.4"/><path d="M8.2 4.75H13"/><rect x="3.1" y="9.5" width="3.3" height="3.3" rx="0.4"/><path d="M8.2 11.15H13"/>'),
  levelSvg('<circle cx="4.2" cy="8" r="1.15" fill="currentColor" stroke="none"/><path d="M7 8h5.2"/>'),
  levelSvg('<circle cx="8" cy="8" r="2.15"/>'),
];

export function outlineLevelIcon(level: number): string {
  const idx = Math.max(1, Math.min(6, Math.round(level) || 1)) - 1;
  return outlineLevelIcons[idx] ?? outlineLevelIcons[0];
}
