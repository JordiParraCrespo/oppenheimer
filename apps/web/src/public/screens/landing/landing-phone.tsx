import { ApprovalCommand, ApprovalPanel } from '@oppenheimer/design-system-web';
import { useLandingCopy } from './hooks/use-landing-copy';

/** The console on a phone, with an agent waiting for an answer. */
export function LandingPhone() {
  const { t } = useLandingCopy();

  return (
    <div
      inert
      className="flex h-96 justify-center overflow-hidden rounded-xl bg-hover-surface px-5 pt-8"
    >
      <div className="flex w-full max-w-72 flex-col gap-4 rounded-t-xl border-x-6 border-t-6 border-device-bezel bg-canvas px-3 pt-5 shadow-popover">
        <p className="shrink-0 truncate px-1 text-operate font-medium">
          {t('example.sessions.auth')}
        </p>
        <ApprovalPanel
          title={t('example.approval.title')}
          detail={<ApprovalCommand>pnpm vitest run auth --repeat 50</ApprovalCommand>}
          choices={[
            { label: t('example.approval.yes'), tone: 'primary' },
            { label: t('example.approval.always') },
            { label: t('example.approval.no') },
          ]}
          onChoose={() => {}}
        />
      </div>
    </div>
  );
}
