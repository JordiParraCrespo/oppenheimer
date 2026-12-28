import { type KeyboardEvent, useState } from 'react';
import { type PlacePane, type PlaceTab, ROOT_PANE } from '../lib/place-pane';

/**
 * Walking the place chip's popup: whether it is open, the pane and the tab
 * shown, and the search, which each pane starts empty and the tabs share. It
 * opens on `opensOn` and closes back to the root.
 */
export function usePlacePane(opensOn: PlaceTab) {
  const [open, setOpen] = useState(false);
  const [pane, setPane] = useState<PlacePane>(ROOT_PANE);
  const [tab, setTab] = useState<PlaceTab>('hosts');
  const [query, setQuery] = useState('');

  function show(next: PlacePane) {
    setPane(next);
    setQuery('');
  }

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (next) setTab(opensOn);
    else show(ROOT_PANE);
  }

  /** A step back, by the pane's back row or the keys: Environments to Start from, any other to the root. */
  function back() {
    if (pane.kind === 'environments') show({ kind: 'start-from', cloud: pane.cloud });
    else if (pane.kind !== 'root') show(ROOT_PANE);
  }

  /**
   * Tab walks Hosts → Cloud and Shift+Tab back; past either end it moves the
   * focus as it always does, so Add host… stays in reach. → and ← between the
   * panes are the combobox's (`drills`, `onBack`).
   */
  function onSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key !== 'Tab' || pane.kind !== 'root') return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const next = event.shiftKey ? 'hosts' : 'cloud';
    if (tab === next) return;
    event.preventDefault();
    setTab(next);
  }

  return {
    open,
    onOpenChange,
    pane,
    show,
    back,
    tab,
    pickTab: setTab,
    query,
    search: setQuery,
    onSearchKeyDown,
  };
}
