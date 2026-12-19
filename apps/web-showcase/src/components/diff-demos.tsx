'use client';

import { Card, CardContent } from '@oppenheimer/design-system-web/card';
import { DiffStat } from '@oppenheimer/design-system-web/diff-stat';
import { DiffView } from '@oppenheimer/design-system-web/diff-view';
import { FileIcon } from '@oppenheimer/design-system-web/file-icon';
import { Prose } from '@oppenheimer/design-system-web/prose';

import { useShowcaseTheme } from '@/lib/theme';

import { KEYCHAIN_PATCH, RECONNECT_PATCH } from './diff-fixtures';

const FILES = [
  { path: 'runner/internal/keychain/keychain.go', additions: 318, deletions: 40, patch: KEYCHAIN_PATCH },
  { path: 'web/src/session/reconnect.ts', additions: 58, deletions: 112, patch: RECONNECT_PATCH },
];

/** Two files' diffs as a session's chat shows an edit: the file's mark, its path and DiffStat over its lines. */
export function DiffDemo() {
  const { dark } = useShowcaseTheme();
  return (
    <div className="flex w-full flex-col gap-3">
      {FILES.map((file) => (
        <div key={file.path} className="flex flex-col gap-1.5">
          <div className="flex items-center gap-2 text-sm">
            <FileIcon path={file.path} />
            <span className="min-w-0 truncate font-mono text-fg">{file.path}</span>
            <DiffStat additions={file.additions} deletions={file.deletions} />
          </div>
          <DiffView
            patch={file.patch}
            colorScheme={dark ? 'dark' : 'light'}
            className="overflow-hidden rounded-lg border border-border-subtle"
          />
        </div>
      ))}
    </div>
  );
}

/** Markdown someone wrote, rendered on a Card. */
export function ProseDemo() {
  return (
    <Card className="w-full">
      <CardContent>
        <Prose>
          <h2>Summary</h2>
          <p>
            Replaces the token file with the macOS keychain on the runner and migrates existing tokens on first start. The migration runs once and is
            guarded by an epoch.
          </p>
          <h2>How to test</h2>
          <pre>
            <code>{'pnpm test\ngo test ./runner/...'}</code>
          </pre>
        </Prose>
      </CardContent>
    </Card>
  );
}
