import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { trackPointerFocus } from './pointer-focus';

const hidden = () => document.documentElement.hasAttribute('data-pointer-focus');
const press = (target: Element, key: string) =>
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));

describe('trackPointerFocus', () => {
  let button: HTMLButtonElement;
  let input: HTMLInputElement;

  beforeAll(() => trackPointerFocus());
  beforeEach(() => {
    document.documentElement.removeAttribute('data-pointer-focus');
    document.body.innerHTML = '<button>Project</button><input>';
    button = document.querySelector('button') as HTMLButtonElement;
    input = document.querySelector('input') as HTMLInputElement;
  });

  // Regression: a project searched for and clicked left a blue outline on its button.
  it('keeps the outline hidden while a picker opened with the mouse is typed in and closed', () => {
    button.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    for (const key of ['a', 'ArrowDown', 'Enter', 'Escape']) press(input, key);
    expect(hidden()).toBe(true);
  });

  it('shows the outline again for someone who moves with Tab or the arrows', () => {
    for (const [target, key] of [
      [input, 'Tab'],
      [button, 'ArrowDown'],
    ] as const) {
      button.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      press(target, key);
      expect(hidden()).toBe(false);
    }
  });

  it('shows the outline to someone who has not touched the pointer', () => {
    press(button, 'Enter');
    expect(hidden()).toBe(false);
  });
});
