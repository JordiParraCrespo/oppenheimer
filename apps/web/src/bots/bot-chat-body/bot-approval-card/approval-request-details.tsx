import {
  Callout,
  Disclosure,
  DisclosurePanel,
  DisclosureTrigger,
  JsonTree,
} from '@oppenheimer/design-system-web';
import type { BotApprovalDetails } from '@oppenheimer/frontend-consumer';
import { useLocale } from '@oppenheimer/frontend-web';
import { useTranslation } from 'react-i18next';
import { causeText, chatCauseFormat } from '../../lib/cause-text';

/**
 * What a Needs input card says past its line: why it waits when the call
 * alone does not say,
 * that it sends something out of Oppenheimer, and the call exactly as it
 * will run, folded.
 */
export function ApprovalRequestDetails({ details }: { details: BotApprovalDetails }) {
  const { t } = useTranslation();
  const locale = useLocale();
  const why = causeText(
    { reason: details.reviewNote, cause: details.reviewCause },
    t,
    chatCauseFormat(locale),
  );
  return (
    <>
      {why ? <Callout className="-mx-2.5 break-words">{why}</Callout> : null}
      {details.sharesOutside ? (
        <p className="m-0 text-[13.5px] text-fg-muted leading-normal">
          {t('bots.chat.approval.sharesOutside')}
        </p>
      ) : null}
      <Disclosure>
        <DisclosureTrigger tone="muted">{t('bots.chat.approval.fullRequest')}</DisclosureTrigger>
        <DisclosurePanel>
          <JsonTree value={details.input} />
        </DisclosurePanel>
      </Disclosure>
    </>
  );
}
