import type * as React from 'react';

import { cn } from '../lib/utils';

/**
 * FileEditor — one file open beside what it is about (a bot's SOUL.md beside
 * its chat). A bar names it and holds what is done with it, a toolbar styles
 * the text, and the paper under them is the only part that scrolls. The paper
 * keeps the same room at both edges for its scrollbar, so nothing moves as the file grows.
 *
 * - `FileEditorBar`: 56px. The state truncates; the file's name and the controls never do.
 * - `FileEditorToolbar`: one line; on a phone it scrolls sideways.
 * - `FileEditorPaper`: the text's measure, centred once the pane is wider.
 * - `FileEditorNote`: a card over the text that is not part of the file: what the
 *   file is for, or which earlier revision this is and what to do with it.
 */
function FileEditor({ className, ...props }: React.ComponentProps<'section'>) {
  return (
    <section
      data-slot="file-editor"
      className={cn(
        'flex min-h-0 min-w-0 flex-1 flex-col border-l border-border-subtle bg-card text-fg max-xl:border-l-0',
        className,
      )}
      {...props}
    />
  );
}

function FileEditorBar({ className, ...props }: React.ComponentProps<'header'>) {
  return (
    <header
      data-slot="file-editor-bar"
      className={cn('flex h-14 shrink-0 items-center gap-1.5 px-3 max-md:gap-0.5 max-md:px-1.5', className)}
      {...props}
    />
  );
}

/** Whether the file is saved. On a phone the bar has no room for it, so only a screen reader has it. */
function FileEditorState({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span className="flex min-w-0 flex-1 justify-end pr-1.5">
      <span
        data-slot="file-editor-state"
        aria-live="polite"
        className={cn('truncate text-sm text-fg-muted max-md:sr-only', className)}
        {...props}
      />
    </span>
  );
}

function FileEditorToolbar({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      role="toolbar"
      data-slot="file-editor-toolbar"
      className={cn(
        'no-scrollbar flex shrink-0 items-center gap-0.5 overflow-x-auto border-b border-border-subtle px-3 pt-1 pb-2.5 max-md:px-2 max-md:pb-2 [&>*]:shrink-0',
        className,
      )}
      {...props}
    />
  );
}

function FileEditorPaper({ className, children, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="file-editor-paper"
      className={cn(
        'flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-5 pt-4.5 pb-12 [scrollbar-gutter:stable_both-edges] [scrollbar-width:thin] md:px-10 md:pt-6 md:pb-15',
        className,
      )}
      {...props}
    >
      <div className="mx-auto flex w-full max-w-170 flex-1 flex-col">{children}</div>
    </div>
  );
}

function FileEditorNote({
  icon,
  title,
  action,
  className,
  children,
  ...props
}: Omit<React.ComponentProps<'div'>, 'title'> & {
  icon: React.ReactNode;
  title: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div
      data-slot="file-editor-note"
      className={cn(
        'mb-6.5 flex items-start gap-3 rounded-xl bg-hover-surface px-4 py-3.5 text-operate leading-normal text-fg-muted [&>svg]:mt-0.5 [&>svg]:size-4.5 [&>svg]:shrink-0',
        className,
      )}
      {...props}
    >
      {icon}
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="font-semibold text-fg">{title}</span>
        <span>{children}</span>
        {action ? <span className="mt-2.5 flex flex-wrap gap-2">{action}</span> : null}
      </div>
    </div>
  );
}

export { FileEditor, FileEditorBar, FileEditorNote, FileEditorPaper, FileEditorState, FileEditorToolbar };
