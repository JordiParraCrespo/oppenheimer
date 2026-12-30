'use client';

import { PatchDiff } from '@pierre/diffs/react';
import type * as React from 'react';

import { DIFF_THEME, useDiffHighlighter } from '../internal/use-diff-highlighter';
import { cn } from '../lib/utils';

/**
 * One file's diff, on @pierre/diffs (the library DiffsHub runs on): Shiki's
 * highlighting, long lines wrapped, hunks with their `@@` line and unchanged
 * runs folded behind a count. `patch` is the file's unified diff, as git
 * hands it over.
 *
 * The colours are the system's, set through the library's custom properties
 * (`DIFF_TOKENS`): the card is its ground (`--diffs-light-bg`,
 * `--diffs-dark-bg`), so every wash mixes from the card; additions and
 * deletions mix toward `--success` and `--danger`, with the library's bar in
 * the gutter (`diffIndicators: 'bars'`); the gutter numbers are
 * `--fg-subtle`; the hunk line is the card with a hint of `--info`.
 * `colorScheme` is the app's resolved theme (the kit's
 * `useTheme().resolvedTheme`), so the code follows the app's switch, not the
 * OS.
 */

/** The library's custom properties, pointed at the tokens. */
const DIFF_TOKENS = {
  '--diffs-light-bg': 'var(--card)',
  '--diffs-dark-bg': 'var(--card)',
  '--diffs-font-family': 'var(--font-mono)',
  '--diffs-header-font-family': 'var(--font-sans)',
  '--diffs-font-size': '12.5px',
  '--diffs-line-height': '20px',
  '--diffs-bg-context-override': 'var(--card)',
  // Split view hatches the side a hunk does not reach, in a faint tint of the text.
  '--diffs-bg-buffer-override': 'color-mix(in oklab, var(--card) 90%, var(--fg))',
  '--diffs-bg-separator-override': 'color-mix(in oklab, var(--card) 94%, var(--info))',
  // The hues lines mix toward; the library sets how far for each theme.
  '--diffs-bg-addition-override': 'var(--success)',
  '--diffs-bg-deletion-override': 'var(--danger)',
  '--diffs-addition-color-override': 'var(--success)',
  '--diffs-deletion-color-override': 'var(--danger)',
  '--diffs-fg-number-override': 'var(--fg-subtle)',
  '--diffs-bg-hover-override': 'var(--hover-surface)',
  '--diffs-bg-selection-override': 'var(--selected-surface)',
  '--diffs-annotation-bg': 'var(--card)',
} as React.CSSProperties;

function DiffView({
  patch,
  colorScheme,
  className,
}: {
  /** One file's unified diff (`diff --git …` or just its `@@` hunks). */
  patch: string;
  /** The app's resolved theme, from its theme owner, so the code's colours match it from the first paint. */
  colorScheme: 'light' | 'dark';
  className?: string;
}) {
  const ready = useDiffHighlighter();
  return (
    <div data-slot="diff-view" className={cn('min-w-0 bg-card', className)}>
      {ready ? (
        <PatchDiff
          patch={patch}
          style={DIFF_TOKENS}
          disableWorkerPool
          options={{
            diffStyle: 'unified',
            theme: DIFF_THEME,
            themeType: colorScheme,
            disableFileHeader: true,
            overflow: 'wrap',
            diffIndicators: 'bars',
            lineDiffType: 'word',
            hunkSeparators: 'line-info',
          }}
        />
      ) : null}
    </div>
  );
}

export { DiffView };
