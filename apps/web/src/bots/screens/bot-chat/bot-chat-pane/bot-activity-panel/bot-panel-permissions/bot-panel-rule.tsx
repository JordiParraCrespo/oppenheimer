import {
  ActivityPanelActions,
  ActivityPanelRow,
  ActivityPanelUnder,
  Button,
} from '@oppenheimer/design-system-web';
import { Check, Hand } from '@oppenheimer/design-system-web/icons';
import type { BotPermissionRule } from '@oppenheimer/frontend-consumer';
import { useDeleteBotPermissionRule } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

/** One rule: which way it goes and its words, said whole once pressed, with the way to remove it. */
export function BotPanelRule({
  botId,
  rule,
  onRemoved,
}: {
  botId: string;
  rule: BotPermissionRule;
  onRemoved: () => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const remove = useDeleteBotPermissionRule({ onSuccess: onRemoved });

  return (
    <div>
      <ActivityPanelRow
        icon={rule.effect === 'ask' ? <Hand /> : <Check />}
        note={rule.text}
        expanded={open}
        onClick={() => setOpen(!open)}
      >
        {t(`bots.settings.permissions.rules.${rule.effect}.title`)}
      </ActivityPanelRow>
      {open ? (
        <ActivityPanelUnder>
          <ActivityPanelActions>
            <Button
              variant="destructive-ghost"
              size="sm"
              pending={remove.isPending}
              focusableWhenDisabled
              onClick={() => remove.mutate({ id: botId, ruleId: rule.id })}
            >
              {t('bots.chat.panel.removeRule')}
            </Button>
          </ActivityPanelActions>
          <ErrorAlert
            error={remove.error}
            fallback={t('bots.settings.permissions.saveFailed')}
            onDismiss={() => remove.reset()}
          />
        </ActivityPanelUnder>
      ) : null}
    </div>
  );
}
