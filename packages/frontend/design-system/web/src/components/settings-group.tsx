import { mergeProps } from '@base-ui/react/merge-props';
import { useRender } from '@base-ui/react/use-render';
import { ChevronRightIcon } from 'lucide-react';
import type * as React from 'react';

import { cn } from '../lib/utils';
import { Button } from './button';
import { Skeleton } from './skeleton';
import { variedWidth } from '../internal/varied-width';

const groupClass = 'flex flex-col overflow-hidden rounded-lg border border-border-subtle bg-card';

/**
 * SettingsGroup — one card per group of settings, one row per setting:
 * the label and a one-line hint on the left, the control on the right,
 * hairlines between; on a box too narrow for both, the control goes under
 * the label. `SettingsSaveRow` appears at the foot only when
 * something changed (Discard, Save changes), and reads "Saved" for a
 * moment after. A `tone="danger"` group holds the one destructive setting
 * (Delete account) with its red button.
 *
 * `SettingsForm` is the same card as a `<form>`, for a group whose rows are
 * edited and saved together: the rows stay its direct children, so the
 * hairlines fall between them, and the save row's Save changes submits it.
 */
function SettingsGroup({ className, ...props }: React.ComponentProps<'section'>) {
  return <section data-slot="settings-group" className={cn(groupClass, className)} {...props} />;
}

function SettingsForm({ className, ...props }: React.ComponentProps<'form'>) {
  return <form data-slot="settings-group" className={cn(groupClass, className)} {...props} />;
}

function SettingsRow({
  label,
  hint,
  className,
  children,
  control = 'auto',
  ...props
}: React.ComponentProps<'div'> & {
  label: React.ReactNode;
  hint?: React.ReactNode;
  /**
   * `auto` sizes the control column to what it holds (a button, a value);
   * `field` gives it the system's field width, shared by the inputs in it,
   * so every text field in a settings card lines up.
   */
  control?: 'auto' | 'field';
}) {
  return (
    <div
      data-slot="settings-row"
      className={cn('flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-border-subtle px-5 py-4 first:border-t-0', className)}
      {...props}
    >
      <div className="wrap-lead flex flex-col gap-0.5">
        <span className="text-operate font-medium text-fg">{label}</span>
        {hint ? <span className="text-[13px] text-fg-muted">{hint}</span> : null}
      </div>
      {children ? (
        <div
          data-slot="settings-row-control"
          className={cn(
            'flex min-w-0 max-w-full shrink-0 items-center gap-2 text-sm text-fg-muted',
            control === 'field' && 'w-70 max-w-full *:min-w-0 *:flex-1',
          )}
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}

function SettingsSaveRow({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="settings-save-row"
      className={cn(
        'flex items-center justify-end gap-2 border-t border-border-subtle px-5 py-3 text-[13px] text-fg-muted',
        className,
      )}
      {...props}
    />
  );
}

/** The 17px heading over a group ("Account"). */
function SettingsHeading({ className, ...props }: React.ComponentProps<'h2'>) {
  return (
    <h2
      data-slot="settings-heading"
      className={cn('m-0 px-1 text-[17px] font-semibold tracking-[-0.012em] text-fg', className)}
      {...props}
    />
  );
}

/**
 * SettingsListRow — one record in a settings card rather than one setting:
 * a revision, a learned fact, a connector, a thread between bots. `lead` is
 * what sits first (who made it, as a 22px pill: "You", "Release Bot");
 * then the text at 14px over a `meta` line in 12px subtle, where `kind`
 * is an 18px tag on the hover wash ("Preference", "Repo", "Key ending in
 * wzKr") that never wraps, and the meta wraps in the room it leaves. On a
 * narrow card (`wrap-lead`) the meta goes under the tag and the actions under
 * the text, rather than squeezing either into a column. `actions` hold
 * what the row does (Revert, edit and delete icon buttons, a `Switch`), or a
 * word in their place ("Current"). `muted` is a record the bot can read but
 * not change (a fact shared from another bot). An edit in place passes the
 * field as `children` instead of the text. A row that is only its text (the
 * card's empty row, "No skills yet.") centres it in the row's height. A record
 * that opens takes `opens` and a `SettingsListRowOpen` as its text; it ends in a
 * chevron when it has no `actions`.
 */
function SettingsListRow({
  lead,
  meta,
  kind,
  actions,
  opens = false,
  muted = false,
  align = 'start',
  className,
  children,
  ...props
}: React.ComponentProps<'div'> & {
  lead?: React.ReactNode;
  meta?: React.ReactNode;
  kind?: React.ReactNode;
  actions?: React.ReactNode;
  opens?: boolean;
  muted?: boolean;
  /** `center` for a one-line record with a control (a connector and its switch). */
  align?: 'start' | 'center';
}) {
  const trailing = actions ?? (opens ? <ChevronRightIcon aria-hidden className="size-4 text-fg-subtle" /> : null);
  const textOnly = !lead && !meta && !kind && !trailing;
  return (
    <div
      data-slot="settings-list-row"
      data-muted={muted || undefined}
      className={cn(
        'flex min-h-13 flex-wrap gap-x-3 gap-y-2 border-t border-border-subtle py-3 pr-3 pl-5 first:border-t-0',
        'has-data-[slot=settings-list-row-open]:relative has-data-[slot=settings-list-row-open]:hover:bg-hover-surface',
        align === 'center' || textOnly ? 'items-center' : 'items-start',
        className,
      )}
      {...props}
    >
      {lead ? (
        <span className="inline-flex h-5.5 shrink-0 items-center gap-1.5 rounded-pill bg-hover-surface px-2 text-[12px] text-fg-muted">
          {lead}
        </span>
      ) : null}
      <span className="wrap-lead flex flex-col gap-1">
        <span className={cn('text-[14px] leading-[1.45] text-pretty', muted ? 'text-fg-muted' : 'text-fg')}>{children}</span>
        {meta || kind ? (
          <span className="flex flex-wrap items-start gap-x-2 gap-y-1 text-[12px] text-fg-subtle">
            {kind ? (
              <span className="inline-flex h-4.5 shrink-0 items-center whitespace-nowrap rounded-xs bg-hover-surface px-1.5 text-fg-muted">
                {kind}
              </span>
            ) : null}
            {meta ? <span className="wrap-lead leading-4.5">{meta}</span> : null}
          </span>
        ) : null}
      </span>
      {trailing ? <span className="flex shrink-0 items-center gap-1 self-center text-[12.5px] text-fg-subtle has-[a,button,[role=switch]]:relative">{trailing}</span> : null}
    </div>
  );
}

/**
 * SettingsListRowOpen — the text of a `SettingsListRow` that opens its record:
 * a button stretched over the whole row, which takes the hover wash and, on
 * the keyboard, a ring. The row's `actions` stay above it and press on their
 * own. `render` swaps the button
 * for the router's link when the record is a page.
 */
function SettingsListRowOpen({ className, render, ...props }: useRender.ComponentProps<'button'>) {
  return useRender({
    defaultTagName: 'button',
    render: render ?? <button type="button" />,
    props: mergeProps<'button'>(
      {
        className: cn(
          'cursor-pointer text-left text-inherit outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset',
          className,
        ),
      },
      props,
    ),
    state: { slot: 'settings-list-row-open' },
  });
}

const SKELETON_TITLES = ['w-36', 'w-28', 'w-44'] as const;
const SKELETON_METAS = ['w-52', 'w-40', 'w-60'] as const;

/**
 * SettingsListRowSkeleton — a `SettingsListRow` while its list loads: the
 * same row, its title and meta lines as bars in boxes of their lines' height
 * (20px and 18px), so the card is as tall as the one that replaces it.
 * `index` varies the widths; `meta={false}` drops the second line for a list
 * whose records have none; `actions` is what the loaded row draws on the
 * right that needs no data (a disabled button with its label), or bars;
 * `opens` is the row's own.
 */
function SettingsListRowSkeleton({
  index = 0,
  meta = true,
  actions,
  opens,
  className,
  ...props
}: Omit<React.ComponentProps<'div'>, 'children'> & {
  index?: number;
  meta?: boolean;
  actions?: React.ReactNode;
  opens?: boolean;
}) {
  return (
    <SettingsListRow
      aria-hidden
      data-slot="settings-list-row-skeleton"
      actions={actions}
      opens={opens}
      meta={
        meta ? (
          <span className="flex h-4.5 items-center">
            <Skeleton shape="sm" className={cn('h-2.5 max-w-full', variedWidth(index, SKELETON_METAS))} />
          </span>
        ) : undefined
      }
      className={className}
      {...props}
    >
      <span className="flex h-5 items-center">
        <Skeleton shape="sm" className={cn('h-3 max-w-full', variedWidth(index, SKELETON_TITLES))} />
      </span>
    </SettingsListRow>
  );
}

/**
 * SettingsAddRow — the last row of a list card, where a record is added:
 * a borderless 32px field at 14px (mono for a URL) and Add, off until
 * `canAdd`. Enter adds too.
 */
function SettingsAddRow({
  value,
  onValueChange,
  onAdd,
  canAdd: canAddProp,
  placeholder,
  mono = false,
  addLabel = 'Add',
  'aria-label': ariaLabel,
  className,
}: {
  value: string;
  onValueChange: (value: string) => void;
  onAdd: () => void;
  canAdd?: boolean;
  placeholder?: string;
  mono?: boolean;
  addLabel?: string;
  'aria-label': string;
  className?: string;
}) {
  const canAdd = canAddProp ?? value.trim() !== '';
  return (
    <div
      data-slot="settings-add-row"
      className={cn('flex items-center gap-2 border-t border-border-subtle py-3 pr-3 pl-5 first:border-t-0', className)}
    >
      <input
        type="text"
        value={value}
        aria-label={ariaLabel}
        placeholder={placeholder}
        onChange={(event) => onValueChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && canAdd) {
            event.preventDefault();
            onAdd();
          }
        }}
        className={cn(
          'h-(--control-h-sm) min-w-0 flex-1 border-0 bg-transparent text-[14px] text-fg outline-none placeholder:text-field-placeholder',
          mono && 'font-mono text-[13px]',
        )}
      />
      <Button variant="secondary" size="sm" disabled={!canAdd} onClick={onAdd}>
        {addLabel}
      </Button>
    </div>
  );
}

export {
  SettingsAddRow,
  SettingsForm,
  SettingsGroup,
  SettingsHeading,
  SettingsListRow,
  SettingsListRowOpen,
  SettingsListRowSkeleton,
  SettingsRow,
  SettingsSaveRow,
};
