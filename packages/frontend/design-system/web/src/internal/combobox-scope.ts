import * as React from 'react';

/**
 * What a `ChipSelectCombobox` tells the parts inside it: that they draw as
 * its parts, where its list is, and what Enter does with nothing lit.
 */
type ComboboxScopeValue = {
  registerList: (list: HTMLElement | null) => void;
  list: HTMLElement | null;
  /** The pane opens on a choice to make (`autoHighlight="always"`). */
  firstOnEnter: boolean;
  /** The pane's own answer to Enter with nothing lit (the folder typed). */
  onEnterUnlit?: () => void;
  /** A pane with a way back: ← at the search's start, or Backspace in it empty. */
  onBack?: () => void;
  /** ← or → in an empty search that nothing else took (a tab strip's walk). */
  onSideArrow?: (direction: 'left' | 'right') => void;
};

const ComboboxScope = React.createContext<ComboboxScopeValue | null>(null);

/**
 * Enter with no row lit, which Base UI's own handler leaves alone in an inline
 * combobox. A pane that opens on a choice takes its first row: the combobox
 * lights it when it mounts, but not when the rows land later (a list still
 * loading when the popup opened, a search the API answers), and remounting
 * the field under the caret to light it would move the caret and drop what an
 * IME was composing. Any other pane gets its `onEnterUnlit`. Runs before Base
 * UI's handler, so it answers only the Enter that handler would ignore.
 */
function enterWithNothingLit(
  scope: ComboboxScopeValue | null,
  event: React.KeyboardEvent<HTMLInputElement>,
) {
  if (!scope || event.key !== 'Enter') return;
  // Base UI's own Enter ignores a modified one, and so does this.
  if (event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) return;
  // An IME confirming its text (Safari says so with 229 rather than isComposing).
  if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
  if (event.currentTarget.getAttribute('aria-activedescendant')) return;
  if (!scope.firstOnEnter) {
    if (!scope.onEnterUnlit) return;
    event.preventDefault();
    scope.onEnterUnlit();
    return;
  }
  const first = scope.list?.querySelector<HTMLElement>(
    '[role="option"]:not([aria-disabled="true"]):not([data-disabled])',
  );
  if (!first) return;
  event.preventDefault();
  first.click();
}

/**
 * The keys that walk between panes, beside ↑ ↓ Enter: → opens the lit row
 * when it leads to a pane (`ChipSelectItem`'s `drills`), as its click does,
 * and ← at the search's start or Backspace in it empty take the pane's
 * `onBack`; ← or → left over in an empty search go to `onSideArrow`, as a
 * tab strip walks. ← and → move the caret first: they act only with it at the
 * search's edge and nothing selected, and a modified or composing key is the
 * field's.
 */
function walkPanes(
  scope: ComboboxScopeValue | null,
  event: React.KeyboardEvent<HTMLInputElement>,
) {
  if (!scope || event.defaultPrevented) return;
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
  const input = event.currentTarget;
  const caret = input.selectionStart === input.selectionEnd ? input.selectionStart : null;
  if (event.key === 'ArrowRight' && caret === input.value.length) {
    const id = input.getAttribute('aria-activedescendant');
    const lit = id ? input.ownerDocument.getElementById(id) : null;
    if (lit?.hasAttribute('data-drill')) {
      event.preventDefault();
      lit.click();
      return;
    }
  }
  if (
    scope.onBack &&
    ((event.key === 'ArrowLeft' && caret === 0) || (event.key === 'Backspace' && input.value === ''))
  ) {
    event.preventDefault();
    scope.onBack();
    return;
  }
  if (scope.onSideArrow && input.value === '' && (event.key === 'ArrowLeft' || event.key === 'ArrowRight')) {
    event.preventDefault();
    scope.onSideArrow(event.key === 'ArrowLeft' ? 'left' : 'right');
  }
}

export { ComboboxScope, enterWithNothingLit, walkPanes };
export type { ComboboxScopeValue };
