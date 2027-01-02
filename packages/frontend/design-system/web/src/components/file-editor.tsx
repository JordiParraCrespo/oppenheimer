import * as React from 'react';

import { cn } from '../lib/utils';
import { Skeleton } from './skeleton';

/**
 * FileEditor — one file open beside what it is about (a bot's SOUL.md beside
 * its chat). A bar names it and holds what is done with it, a toolbar holds
 * what is done to the text, and the paper under them is the only part that scrolls. The paper
 * keeps the same room at both edges for its scrollbar, so nothing moves as the file grows.
 *
 * - `FileEditorBar`: 56px. The state truncates, then a long name; the controls never do.
 * - `FileEditorToolbar`: one line; on a phone it scrolls sideways.
 * - `FileEditorPaper`: the text's measure, centred once the pane is wider.
 * - `FileEditorNote`: a card over the text that is not part of the file: what the
 *   file is for, or which earlier revision this is, or that it is archived, and what to do with it.
 * - `FileEditorLines` and `FileEditorLine`: a file that is a list of separate
 *   things (a bot's memory), each a bulleted line written in place that grows
 *   with its text, its `note` under it; `FileEditorLineSkeleton` is one still loading.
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

function FileEditorLines({ className, ...props }: React.ComponentProps<'ul'>) {
  return (
    <ul
      data-slot="file-editor-lines"
      className={cn('m-0 mb-3 list-disc pl-5.5 marker:text-fg-subtle', className)}
      {...props}
    />
  );
}

/** The text's own size and wrapping, the same for what is typed in and for the copy that gives it its height. */
const LINE_TEXT =
  'col-start-1 row-start-1 min-w-0 p-0 text-compose leading-[1.62] whitespace-pre-wrap wrap-anywhere';

function FileEditorLine({
  note,
  value,
  readOnly,
  className,
  id,
  ...props
}: Omit<React.ComponentProps<'textarea'>, 'value'> & {
  value: string;
  /** Who wrote it and when, or what is wrong with it. */
  note?: React.ReactNode;
}) {
  const own = React.useId();
  const noteId = `${id ?? own}-note`;
  const shown = value || props.placeholder || '';
  return (
    <li data-slot="file-editor-line" className={cn('my-2.25', className)}>
      <span className="grid">
        {/* As tall as the text, so the field over it never scrolls. An empty last row has no height
            of its own; a mark after any other could be the one thing on a row of its own. */}
        <span aria-hidden data-slot="file-editor-line-ruler" className={cn(LINE_TEXT, 'invisible')}>
          {shown === '' || shown.endsWith('\n') ? `${shown}\u200b` : shown}
        </span>
        <textarea
          id={id}
          rows={1}
          value={value}
          readOnly={readOnly}
          aria-describedby={note ? noteId : undefined}
          className={cn(
            LINE_TEXT,
            'block size-full resize-none overflow-hidden bg-transparent text-fg outline-none placeholder:text-fg-subtle read-only:rounded-xs read-only:text-fg-muted read-only:focus-visible:bg-hover-surface',
          )}
          {...props}
        />
      </span>
      {note ? (
        <span
          id={noteId}
          className={cn('block text-sm', props['aria-invalid'] ? 'text-danger' : 'text-fg-muted')}
        >
          {note}
        </span>
      ) : null}
    </li>
  );
}

/** A bar for a line's text and one for its note; `className` gives the text's width. */
function FileEditorLineSkeleton({ className }: { className?: string }) {
  return (
    <li data-slot="file-editor-line-skeleton" className="my-2.25">
      <Skeleton shape="sm" className={cn('my-1.5 h-3.5', className)} />
      <Skeleton shape="sm" className="my-1 h-2.5 w-32" />
    </li>
  );
}

export {
  FileEditor,
  FileEditorBar,
  FileEditorLine,
  FileEditorLineSkeleton,
  FileEditorLines,
  FileEditorNote,
  FileEditorPaper,
  FileEditorState,
  FileEditorToolbar,
};
