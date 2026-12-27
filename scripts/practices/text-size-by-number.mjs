/**
 * A size of the type scale brings its line height and its tracking, so the same
 * number of pixels typed in place reads as a different text, and stays behind
 * when the scale moves. `text-13` is no class at all: nothing sets the size.
 *
 * A number the scale has no name for is not a hit: that is a designer's question.
 */
import { isProduction } from './support/paths.mjs';

const THEME = 'packages/frontend/design-system/web/src/styles/globals.css';
const CONSOLE = /^(apps\/web|packages\/frontend\/web)\/src\/.*\.tsx?$/;

const SIZE = /--text-([a-z\d]+(?:-[a-z\d]+)*): (?:(\d+px)|var\(--text-([\w-]+)\));/g;
const BY_NUMBER = /(?<![\w-])text-(?:\[(\d+px)\]|(\d+))(?![\w-])/g;

/** The names of each size in pixels, from the theme; `compose` is the prompt box's alone. */
function namesBySize(css) {
  const sizes = [...css.matchAll(SIZE)];
  const pixels = new Map(sizes.filter(([, , px]) => px).map(([, name, px]) => [name, px]));
  const names = new Map();
  for (const [, name, px, other] of css.slice(css.indexOf('@theme inline {')).matchAll(SIZE)) {
    const size = px ?? pixels.get(other);
    if (name !== 'compose') names.set(size, [...(names.get(size) ?? []), `\`text-${name}\``]);
  }
  return names;
}

export default {
  rule: '.agents/rules/frontend-ui.md#Weight, motion and decoration',
  fix: 'Write the size by its name in the theme (`packages/frontend/design-system/web/src/styles/globals.css`), and a line height of its own beside it: `text-xs leading-normal`, as `apps/web/src/features/hosts/screens/onboarding-host.tsx` does.',
  reads: (path) => CONSOLE.test(path) && isProduction(path),
  prepare: (tree) => namesBySize(tree.read(THEME) ?? ''),
  file({ lines, facts, hit }) {
    lines.forEach((line, index) => {
      for (const [typed, pixels, number] of line.matchAll(BY_NUMBER)) {
        const names = facts.get(pixels ?? `${number}px`);
        if (names) hit(index + 1, `\`${typed}\` is ${names.join(' or ')}`);
      }
    });
  },
};
