import { ActivityPanelSection } from '@oppenheimer/design-system-web';
import type { BotPermissionRule } from '@oppenheimer/frontend-consumer';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { BotPanelNewRule } from './bot-panel-new-rule';
import { BotPanelRule } from './bot-panel-rule';

/** The owner's rules in their own words, which a reviewer reads before a call: the asking ones, then the allowing ones, then a new one. */
export function BotPanelRules({
  botId,
  rules,
}: {
  botId: string;
  rules: readonly BotPermissionRule[];
}) {
  const { t } = useTranslation();
  const add = useRef<HTMLButtonElement>(null);
  // An asking rule wins over an allowing one, so those come first.
  const asksFirst = [
    ...rules.filter((rule) => rule.effect === 'ask'),
    ...rules.filter((rule) => rule.effect === 'allow'),
  ];

  return (
    <ActivityPanelSection label={t('bots.chat.panel.rules')}>
      {asksFirst.map((rule) => (
        <BotPanelRule
          key={rule.id}
          botId={botId}
          rule={rule}
          onRemoved={() => add.current?.focus()}
        />
      ))}
      <BotPanelNewRule botId={botId} held={rules.length} buttonRef={add} />
    </ActivityPanelSection>
  );
}
