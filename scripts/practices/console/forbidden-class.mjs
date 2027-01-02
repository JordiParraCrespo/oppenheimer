/**
 * A class that Tailwind makes and the rules refuse. It draws something, so no
 * other tool says a word: a stock red is the same red in the dark, and reduced
 * motion turns the theme's own durations to nothing, but never an animation.
 *
 * What needs an eye is left to the reviewer: a gradient, a stripe on an edge, a
 * card that grows under the pointer. A class that does not exist is not a hit.
 */
import { isClient, isProduction } from '../support/paths.mjs';

const CONSOLE = /^(apps\/web|packages\/frontend\/web)\/src\//;
const WEB = /^(apps\/(web|extension)|packages\/frontend\/(web|design-system\/web))\/src\//;
const isConsole = (path) => CONSOLE.test(path);
const isOnTheWeb = (path) => WEB.test(path);

const HUES =
  'slate|gray|zinc|neutral|stone|mauve|olive|mist|taupe|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';

/** A class of this name under any variants, and one that is marked as important. */
const named = (name) => new RegExp(String.raw`(?:^|:)!?(?:${name})(?:/\S+)?!?$`);

const FORBIDDEN = [
  {
    is: named(String.raw`font-(?:bold|extrabold|black|\[[7-9]\d\d\])`),
    where: isClient,
    why: 'is heavier than the theme goes',
  },
  {
    is: named(String.raw`[a-z][a-z-]*-(?:${HUES})-\d{2,3}`),
    where: isClient,
    why: "is a colour of Tailwind's, not of the theme",
  },
  {
    is: named('text-muted-foreground|text-foreground|bg-muted'),
    where: isConsole,
    why: "is shadcn's name for a colour that has one of ours",
  },
  {
    // `[#1234]` alone names an issue in a sentence.
    is: /(?:-\[|\[[^\]&]*[:_])#[\da-f]{3,8}(?![\w-])/i,
    where: isConsole,
    why: 'is a colour by its number',
  },
  { is: /(?:^|:)dark:/, where: isConsole, why: 'changes what already inverts by itself' },
  { is: named('bg-clip-text'), where: isOnTheWeb, why: 'is gradient text' },
  { is: named('transition-all'), where: isOnTheWeb, why: 'does not name what it moves' },
  {
    is: named(String.raw`duration-(?:[1-9]\d*|\[[1-9]\S*\])`),
    where: isOnTheWeb,
    isMotion: true,
    why: 'is no duration of the theme, so it stays under reduced motion',
  },
  {
    is: named(String.raw`animate-(?!none\b)\S+`),
    where: isOnTheWeb,
    isMotion: true,
    why: 'also moves for a reader who asked for less motion',
  },
];

const UNDER_MOTION_SAFE = /(?:^|:)motion-safe:/;
/** The other way to say it, beside the class: the movement is on, and off for that reader. */
const STOPPED_BESIDE = /(?:^|\s)motion-reduce:(?:animate-none|transition-none|duration-0)(?:\s|$)/;

function hitForbidden(node, { path, hit }) {
  const isStopped = STOPPED_BESIDE.test(node.text);
  for (const className of node.text.split(/\s+/)) {
    const isGuarded = isStopped || UNDER_MOTION_SAFE.test(className);
    const row = FORBIDDEN.find(
      ({ is, where, isMotion }) => is.test(className) && where(path) && !(isMotion && isGuarded),
    );
    if (row) hit(node, `\`${className}\` ${row.why}`);
  }
}

export default {
  rule: '.agents/rules/frontend-ui.md#Weight, motion and decoration',
  fix: "Write the theme's own class: `font-semibold` at most, a colour by its meaning (`text-fg-muted`, `bg-success`), `transition-colors duration-fast ease-standard`, and `motion-safe:` before an animation. packages/frontend/design-system/web/src/components/launcher.tsx does it right.",
  reads: (path) => isProduction(path) && isClient(path),
  on: {
    StringLiteral: hitForbidden,
    NoSubstitutionTemplateLiteral: hitForbidden,
    TemplateHead: hitForbidden,
    TemplateMiddle: hitForbidden,
    TemplateTail: hitForbidden,
  },
};
