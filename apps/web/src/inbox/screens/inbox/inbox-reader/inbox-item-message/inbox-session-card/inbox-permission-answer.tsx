import { ApprovalCommand, DecisionChoices } from '@oppenheimer/design-system-web';
import type { SessionPermissionDecision } from '@oppenheimer/shared/schemas/session-decision';
import { type ReactElement, type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * A permission dialog answered on the card, as in the session's chat: what it
 * asks about (the command) in mono, then its options in the order the dialog
 * draws them, a row each, and Open session, to answer in the terminal instead.
 * The one pressed shows the answer in flight; the rest wait.
 */
export function InboxPermissionAnswer({
  sessionLink,
  decision,
  pending,
  onChoose,
  alert,
}: {
  /** Where Open session, the last row, goes. */
  sessionLink: ReactElement;
  decision: SessionPermissionDecision;
  pending: boolean;
  onChoose: (option: number) => void;
  /** A refused answer, over the options: a long command would hide it above itself. */
  alert: ReactNode;
}) {
  const { t } = useTranslation();
  const [chosen, setChosen] = useState(-1);

  return (
    <>
      {decision.detail ? (
        <ApprovalCommand className="-mx-2.5 px-2.5">{decision.detail}</ApprovalCommand>
      ) : null}
      {alert}
      <DecisionChoices
        choices={[
          ...decision.options.map(({ label }, index) => ({
            label: pending && chosen === index ? t('inbox.session.sending') : label,
          })),
          {
            label: t('inbox.session.open'),
            render: sessionLink,
          },
        ]}
        picked={pending ? chosen : -1}
        disabled={pending}
        onChoose={(index) => {
          setChosen(index);
          onChoose(index);
        }}
      />
    </>
  );
}
