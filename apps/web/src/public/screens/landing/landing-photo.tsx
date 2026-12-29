import { useLandingCopy } from './hooks/use-landing-copy';

const PHOTOS = {
  portrait: { file: 'oppenheimer-portrait', position: '50% 22%' },
  einstein: { file: 'oppenheimer-einstein', position: '50% 30%' },
} as const;

/** An archive photograph in the sign-in screens' frame, with its caption under it. */
export function LandingPhoto({
  photo,
  eager = false,
}: {
  photo: keyof typeof PHOTOS;
  /** Above the fold: loaded with the page. */
  eager?: boolean;
}) {
  const { t } = useLandingCopy();
  const { file, position } = PHOTOS[photo];

  return (
    <figure className="w-full max-w-117 min-[900px]:justify-self-end">
      <img
        src={`/imagery/${file}.webp`}
        alt={t(`translation:auth.art.slides.${photo}.alt`)}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        style={{ objectPosition: position }}
        className="aspect-4/5 w-full rounded-xl object-cover"
      />
      <figcaption className="mt-3 text-xs text-fg-subtle">
        {t(`translation:auth.art.slides.${photo}.caption`)}
      </figcaption>
    </figure>
  );
}
