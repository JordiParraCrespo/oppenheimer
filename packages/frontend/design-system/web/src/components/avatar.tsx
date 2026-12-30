// uncatalogued: the primitive under AvatarPicker, BotAvatar and PersonChip; the catalog's rows name those
'use client';

import { Avatar as AvatarPrimitive } from '@base-ui/react/avatar';

import { cn } from '../lib/utils';

const AVATAR_RADIUS_CLASS = {
  pill: 'rounded-pill',
  xs: 'rounded-xs',
  sm: 'rounded-sm',
  md: 'rounded-md',
  lg: 'rounded-lg',
  // Not a rung: a big character's corner, which grows with it.
  face: 'rounded-[30%]',
} as const;
type AvatarRadius = keyof typeof AVATAR_RADIUS_CLASS;

/**
 * Avatar — a pill with initials or an image; `radius` takes another rung
 * of the system's radii (a bot's avatar is a rounded square), or `face`, 30% of
 * the side, for a bot's whole character. Three sizes
 * from the system's ramp: sm 22px (sidebar footer, session rows), md 28px, lg 38px. Neutral by
 * default; `accent` is the blue tint used for the signed-in account. No
 * gradients: the system forbids them.
 */
function Avatar({
  className,
  size = 'md',
  variant = 'neutral',
  radius = 'pill',
  style,
  ...props
}: AvatarPrimitive.Root.Props & {
  size?: 'sm' | 'md' | 'lg' | 'default' | number;
  variant?: 'neutral' | 'accent';
  radius?: AvatarRadius;
}) {
  const numeric = typeof size === 'number';
  const named = size === 'default' ? 'md' : size;
  return (
    <AvatarPrimitive.Root
      data-slot="avatar"
      data-size={numeric ? undefined : named}
      data-variant={variant}
      className={cn(
        'group/avatar relative flex shrink-0 items-center justify-center overflow-hidden font-medium tracking-normal uppercase select-none',
        AVATAR_RADIUS_CLASS[radius],
        variant === 'accent' ? 'bg-info-surface text-info' : 'bg-control text-fg-muted',
        !numeric &&
          'data-[size=sm]:size-[22px] data-[size=sm]:text-[10px] data-[size=md]:size-7 data-[size=md]:text-[11px] data-[size=lg]:size-[38px] data-[size=lg]:text-sm',
        className,
      )}
      style={
        numeric
          ? { width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.4)), ...style }
          : style
      }
      {...props}
    />
  );
}

function AvatarImage({ className, ...props }: AvatarPrimitive.Image.Props) {
  return (
    <AvatarPrimitive.Image
      data-slot="avatar-image"
      className={cn('aspect-square size-full object-cover', className)}
      {...props}
    />
  );
}

function AvatarFallback({ className, ...props }: AvatarPrimitive.Fallback.Props) {
  return (
    <AvatarPrimitive.Fallback
      data-slot="avatar-fallback"
      className={cn('flex size-full items-center justify-center leading-none', className)}
      {...props}
    />
  );
}

export {
  Avatar,
  AvatarFallback,
  AvatarImage,
};
export type { AvatarRadius };
