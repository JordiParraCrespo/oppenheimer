/** On `<html>` while the person works with the pointer; `globals.css` reads it. */
const ATTRIBUTE = 'data-pointer-focus';

/** The keys that move focus. Typing, Enter and Escape do not say the person navigates by keyboard. */
const MOVES = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End']);

/**
 * Tells the styles whether focus is being moved with the pointer or the keys.
 *
 * The browser's `:focus-visible` matches after any key press, so a picker
 * opened with the mouse drew the focus outline on its button once the person
 * typed in its search or pressed Escape. Here a press of the pointer hides the
 * outline until a key that moves focus: Tab, or an arrow outside a text field,
 * where it moves the caret. Before any press the outline shows.
 */
export function trackPointerFocus(doc: Document = document): void {
  const root = doc.documentElement;
  doc.addEventListener('pointerdown', () => root.setAttribute(ATTRIBUTE, ''), true);
  doc.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Tab' || (MOVES.has(event.key) && !isTextField(event.target))) {
        root.removeAttribute(ATTRIBUTE);
      }
    },
    true,
  );
}

function isTextField(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('input, textarea, [contenteditable]') !== null;
}
