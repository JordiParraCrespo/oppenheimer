import { BotAvatar } from '@oppenheimer/design-system-web';
import { useTranslation } from 'react-i18next';

const BOTS = [
  { key: 'release', color: 'lemon' },
  { key: 'triage', color: 'sky' },
  { key: 'support', color: 'coral' },
] as const;

/** Three bots, by the faces the console draws for them. */
export function LandingBots() {
  const { t } = useTranslation();

  return (
    <div
      inert
      className="flex h-96 flex-col items-center justify-center gap-6 rounded-xl bg-hover-surface p-5"
    >
      {BOTS.map(({ key, color }) => (
        <div key={key} className="flex w-52 items-center gap-4">
          <BotAvatar option={{ initials: '' }} size={64} face={{ color, seed: key }} />
          <p className="text-body font-medium">{t(`public.landing.example.bots.${key}`)}</p>
        </div>
      ))}
    </div>
  );
}
