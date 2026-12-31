import { ApprovalCommand, DecisionChoices } from '@oppenheimer/design-system-web';
import type { SessionPermissionDecision } from '@oppenheimer/shared/schemas/session-decision';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * A permission dialog answered on the card, as in the session's chat: what it
 * asks about (the command) in mono, then its options in the order the dialog
 * draws them, a row each, and Open session, to answer in the terminal instead.
 * The one pressed shows the answer in flight; the rest wait.
 */
export function InboxPermissionAnswer({
  sessionId,
  decision,
  pending,
  onChoose,
}: {
  sessionId: string;
  decision: SessionPermissionDecision;
  pending: boolean;
  onChoose: (option: number) => void;
}) {
  const { t } = useTranslation();
  const [chosen, setChosen] = useState(-1);

  return (
    <>
      {decision.detail ? (
        <ApprovalCommand className="-mx-2.5 px-2.5">{decision.detail}</ApprovalCommand>
      ) : null}
      <DecisionChoices
        choices={[
          ...decision.options.map(({ label }, index) => ({
            label: pending && chosen === index ? t('inbox.session.sending') : label,
          })),
          {
            label: t('inbox.session.open'),
            render: <Link to="/sessions/$sessionId" params={{ sessionId }} />,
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
