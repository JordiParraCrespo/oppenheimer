import { ActivityPanelSection } from '@oppenheimer/design-system-web';
import type { BotPermissionsEntity } from '@oppenheimer/frontend-consumer';
import type { RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { BotPanelNewRule } from './bot-panel-new-rule';
import { BotPanelRule } from './bot-panel-rule';

/** The owner's rules in their own words, which a reviewer reads before a call: the asking ones, then the allowing ones, then a new one. */
export function BotPanelRules({
  botId,
  permissions,
  addRef,
}: {
  botId: string;
  permissions: BotPermissionsEntity;
  /** The button that starts a new one, which takes the focus of what was removed. */
  addRef: RefObject<HTMLButtonElement | null>;
}) {
  const { t } = useTranslation();

  return (
    <ActivityPanelSection label={t('bots.chat.panel.rules')}>
      {permissions.rulesInOrder.map((rule) => (
        <BotPanelRule
          key={rule.id}
          botId={botId}
          rule={rule}
          onRemoved={() => addRef.current?.focus()}
        />
      ))}
      <BotPanelNewRule botId={botId} held={permissions.rules.length} buttonRef={addRef} />
    </ActivityPanelSection>
  );
}
