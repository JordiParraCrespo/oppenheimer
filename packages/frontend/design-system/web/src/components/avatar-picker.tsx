'use client';

import { Toggle as TogglePrimitive } from '@base-ui/react/toggle';
import { ToggleGroup as ToggleGroupPrimitive } from '@base-ui/react/toggle-group';
import type * as React from 'react';

import { cn } from '../lib/utils';
import { Avatar, AvatarFallback, AvatarImage, type AvatarRadius } from './avatar';
import { Mascot, MascotFace, type MascotMood, type MascotName } from './mascot';

type AvatarOption = {
  id: string;
  /** The accessible name and title ("Photo 7"). */
  name: string;
  image?: string;
  initials: string;
  /** The caption under the photo; left out, the grid shows photos only. */
  caption?: string;
};

/** The eight colours a bot can have (the export's `AV_COLORS`), by key: each is a character's. */
const AVATAR_COLORS = ['mint', 'tangerine', 'snow', 'sky', 'lilac', 'lemon', 'coral', 'moss'] as const;
type AvatarColor = (typeof AVATAR_COLORS)[number];

/** Written out so Tailwind sees every class; the hues are `--avatar-*` in `globals.css`. */
const AVATAR_COLOR_CLASS: Record<AvatarColor, string> = {
  mint: 'bg-avatar-mint',
  tangerine: 'bg-avatar-tangerine',
  snow: 'bg-avatar-snow',
  sky: 'bg-avatar-sky',
  lilac: 'bg-avatar-lilac',
  lemon: 'bg-avatar-lemon',
  coral: 'bg-avatar-coral',
  moss: 'bg-avatar-moss',
};

/** The character that is each colour. */
const AVATAR_MASCOT: Record<AvatarColor, MascotName> = {
  mint: 'meitner',
  tangerine: 'oppie',
  snow: 'albert',
  sky: 'bohr',
  lilac: 'curie',
  lemon: 'noether',
  coral: 'feynman',
  moss: 'wu',
};

/** A bot's face: its avatar colour, which is its character. */
type BotFaceSpec = { color: AvatarColor };

/** The size, in px, from which a whole character can be made out: smaller shows its face alone. */
const WHOLE_MASCOT_FROM = 56;

/**
 * A bot's avatar is a rounded square, not a pill, on the system's radius
 * rungs: the corner steps up with the size, so a 20px sidebar row and a 44px
 * preview read as one shape. The whole character, from 56px, is softer: its
 * corner is 30% of its side.
 */
function botAvatarRadius(size: number): AvatarRadius {
  if (size <= 30) return 'xs';
  if (size <= 44) return 'sm';
  return size < WHOLE_MASCOT_FROM ? 'md' : 'face';
}

/**
 * A bot's face: its photo, or until one loads the character its avatar colour
 * is. Up to 44px that is the character's face, still unless it is given a
 * `mood`; from 56px it is the whole character, moving (`Mascot`). Without `face`, the initials in
 * ink on the control fill: an avatar with no bot behind it yet.
 */
function BotAvatar({
  option,
  size,
  face,
  mood,
  className,
}: {
  option: Pick<AvatarOption, 'image' | 'initials'>;
  size: number;
  face?: BotFaceSpec;
  /** What the bot is doing, which its character acts out. A small face with none is still. */
  mood?: MascotMood;
  className?: string;
}) {
  return (
    <Avatar
      size={size}
      data-color={face?.color}
      radius={botAvatarRadius(size)}
      className={cn(
        'font-semibold tracking-[-0.01em]',
        face
          ? cn(AVATAR_COLOR_CLASS[face.color], 'text-avatar-ink shadow-[inset_0_0_0_1px_var(--border-subtle)]')
          : 'bg-control text-fg',
        className,
      )}
    >
      {option.image ? <AvatarImage src={option.image} alt="" /> : null}
      <AvatarFallback>
        <AvatarFigure face={face} initials={option.initials} whole={size >= WHOLE_MASCOT_FROM} mood={mood} />
      </AvatarFallback>
    </Avatar>
  );
}

function AvatarFigure({
  face,
  initials,
  whole,
  mood,
}: {
  face?: BotFaceSpec;
  initials: string;
  whole: boolean;
  mood?: MascotMood;
}) {
  if (!face) return initials;
  const name = AVATAR_MASCOT[face.color];
  return whole ? <Mascot name={name} mood={mood} /> : <MascotFace name={name} mood={mood} />;
}

/** One choice in a grid of photos: the photo over its caption, on the selected wash once picked. */
const PHOTO_CELL =
  'flex min-w-0 flex-col items-center gap-1.25 rounded-sm px-0.5 pt-2 pb-1.5 text-fg outline-none transition-colors duration-instant hover:bg-hover-surface focus-visible:ring-2 focus-visible:ring-ring data-pressed:bg-selected-surface data-pressed:hover:bg-selected-surface';

/**
 * BotCharacterPicker — which of the eight characters a bot is, on BotSettings'
 * Profile: the 96px one it is now over the bot's name, then the eight as 40px
 * faces over their names, the picked one on the selected wash as in
 * `AvatarPicker`. A character is an avatar colour, which is what is picked.
 * Arrow keys move through them. A pick applies at once; the caller saves it.
 */
function BotCharacterPicker({
  value,
  onValueChange,
  initials,
  name,
  characterNames,
  label,
  disabled,
  className,
}: {
  value: AvatarColor;
  onValueChange: (value: AvatarColor) => void;
  initials: string;
  /** The bot's name, under the preview. */
  name?: React.ReactNode;
  /** Each character's name ("Curie"). */
  characterNames: Record<AvatarColor, string>;
  /** The heading over the eight; the caller's language. */
  label: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <div data-slot="bot-character-picker" className={cn('flex flex-wrap items-start gap-x-10 gap-y-5', className)}>
      <div className="flex shrink-0 flex-col items-center gap-2">
        <BotAvatar option={{ initials }} size={96} face={{ color: value }} />
        {name ? <span className="max-w-30 truncate text-[14px]">{name}</span> : null}
      </div>
      <div className="flex min-w-60 flex-1 flex-col gap-2">
        <span className="text-[12px] text-fg-muted">{label}</span>
        <ToggleGroupPrimitive
          value={[value]}
          disabled={disabled}
          onValueChange={(next) => {
            const picked = AVATAR_COLORS.find((color) => color !== value && next.includes(color));
            if (picked) onValueChange(picked);
          }}
          aria-label={label}
          className="grid grid-cols-4 gap-1"
        >
          {AVATAR_COLORS.map((color) => (
            <TogglePrimitive key={color} value={color} className={cn(PHOTO_CELL, 'disabled:opacity-50')}>
              <BotAvatar option={{ initials }} size={40} face={{ color }} />
              <span className="max-w-full truncate text-[11.5px] text-fg-muted">{characterNames[color]}</span>
            </TogglePrimitive>
          ))}
        </ToggleGroupPrimitive>
      </div>
    </div>
  );
}

/**
 * AvatarPicker — a bot's photo, picked from a set (the export's portraits).
 * A preview of the current one with the bot's name over a note, then the
 * photos as a grid of 10px-radius cells, each a round photo over an
 * optional 11.5px caption, the picked one on the selected wash. Arrow keys
 * move through the grid. `onShuffle` adds Surprise me, a 30px pill under
 * the grid.
 *
 * Two layouts, one per surface:
 * - `compact` (default): inside the 300px popover off the chat header's
 *   photo: four columns of 36px photos, a 56px preview.
 * - `wide`: on BotSettings' Profile: as many 76px columns as fit, 40px
 *   photos, a 72px preview beside the grid.
 *
 * ```tsx
 * <Popover><PopoverTrigger …/><PopoverContent className="w-75">
 *   <AvatarPicker options={photos} value={photo} onValueChange={setPhoto} name="Release Bot" onShuffle={shuffle} />
 * </PopoverContent></Popover>
 * ```
 */
function AvatarPicker({
  options,
  value,
  onValueChange,
  name,
  note,
  onShuffle,
  layout = 'compact',
  labels,
  className,
}: {
  options: AvatarOption[];
  value: string;
  onValueChange: (value: string) => void;
  /** The bot's name, beside the preview. */
  name?: React.ReactNode;
  /** The line under the name ("Shown in the sidebar and the chat"). */
  note?: React.ReactNode;
  onShuffle?: () => void;
  layout?: 'compact' | 'wide';
  labels?: { photo?: string; shuffle?: string };
  className?: string;
}) {
  const current = options.find((o) => o.id === value) ?? options[0];
  const wide = layout === 'wide';
  const preview = current ? (
    <div className={cn('flex shrink-0 items-center gap-3.5 py-0.5', wide && 'flex-col gap-2 py-0')}>
      <BotAvatar option={current} size={wide ? 72 : 56} />
      {name || note || wide ? (
        <span className={cn('flex flex-col gap-0.5', wide && 'items-center text-center')}>
          {name ? <span className="text-[14px] font-medium">{name}</span> : null}
          {note ? <span className="text-[12.5px] text-fg-muted">{note}</span> : null}
          {wide && !name ? <span className="text-[14px]">{current.name}</span> : null}
        </span>
      ) : null}
    </div>
  ) : null;

  return (
    <div
      data-slot="avatar-picker"
      data-layout={layout}
      className={cn('flex gap-3.5', wide ? 'items-start gap-10' : 'flex-col', className)}
    >
      {preview}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <span className="text-[12px] text-fg-muted">{labels?.photo ?? 'Photo'}</span>
        <ToggleGroupPrimitive
          value={[value]}
          onValueChange={(next) => {
            const picked = next.find((v) => v !== value);
            if (typeof picked === 'string') onValueChange(picked);
          }}
          aria-label={labels?.photo ?? 'Photo'}
          className={cn('grid gap-1', wide ? 'grid-cols-[repeat(auto-fill,minmax(76px,1fr))]' : 'grid-cols-4')}
        >
          {options.map((option) => (
            <TogglePrimitive
              key={option.id}
              value={option.id}
              aria-label={option.name}
              title={option.name}
              className={PHOTO_CELL}
            >
              <BotAvatar option={option} size={wide ? 40 : 36} />
              {option.caption ? (
                <span className="max-w-full truncate text-[11.5px] text-fg-muted">{option.caption}</span>
              ) : null}
            </TogglePrimitive>
          ))}
        </ToggleGroupPrimitive>
        {onShuffle ? (
          <button
            type="button"
            onClick={onShuffle}
            className="mt-1.5 inline-flex h-7.5 items-center justify-center gap-1.5 rounded-pill bg-hover-surface text-[13px] text-fg outline-none transition-[background-color,transform] duration-instant hover:bg-control-hover active:scale-[0.975] focus-visible:ring-2 focus-visible:ring-ring"
          >
            {labels?.shuffle ?? 'Surprise me'}
          </button>
        ) : null}
      </div>
    </div>
  );
}

export { AvatarPicker, BotAvatar, BotCharacterPicker };
export type { AvatarColor, AvatarOption, BotFaceSpec };
