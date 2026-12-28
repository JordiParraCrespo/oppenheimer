/** Where a right-click on a tab opened its menu: the point the menu is anchored at. */
export type TabMenuPoint = { x: number; y: number };

/** The menu's anchor at that point, or none before a menu first opened. */
export function tabMenuAnchor(at: TabMenuPoint | null) {
  return at
    ? { getBoundingClientRect: () => DOMRect.fromRect({ x: at.x, y: at.y, width: 0, height: 0 }) }
    : undefined;
}
