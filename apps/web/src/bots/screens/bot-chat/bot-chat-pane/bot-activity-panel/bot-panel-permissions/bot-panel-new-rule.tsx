import {
  ActivityPanelActions,
  ActivityPanelRow,
  ActivityPanelText,
  Button,
  Input,
  SegmentedControl,
  SegmentedControlItem,
} from '@oppenheimer/design-system-web';
import { Plus } from '@oppenheimer/design-system-web/icons';
import { useAddBotPermissionRule } from '@oppenheimer/frontend-consumer/react';
import { ErrorAlert } from '@oppenheimer/frontend-web';
import {
  BOT_PERMISSION_RULE_MAX,
  BOT_PERMISSION_RULES_MAX,
  type BotPermissionRuleEffect,
} from '@oppenheimer/shared/schemas/bot';
import { type FormEvent, type RefObject, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { focusOnMount } from '../../../../../lib/focus-on-mount';

/**
 * A new rule, written in the list itself: which way it goes, then its words.
 * What was typed stays when the row is folded, or when the API refused it.
 */
export function BotPanelNewRule({
  botId,
  held,
  buttonRef,
}: {
  botId: string;
  /** How many rules the bot has, of both kinds. */
  held: number;
  buttonRef: RefObject<HTMLButtonElement | null>;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [effect, setEffect] = useState<BotPermissionRuleEffect>('ask');
  const [draft, setDraft] = useState('');
  const add = useAddBotPermissionRule({
    onSuccess: () => {
      setDraft('');
      setOpen(false);
      buttonRef.current?.focus();
    },
  });
  const text = draft.trim();

  function save(event: FormEvent) {
    event.preventDefault();
    if (text !== '' && !add.isPending) add.mutate({ id: botId, effect, text });
  }

  if (held >= BOT_PERMISSION_RULES_MAX) {
    return (
      <ActivityPanelText>
        {t('bots.chat.panel.rulesFull', { max: BOT_PERMISSION_RULES_MAX })}
      </ActivityPanelText>
    );
  }
  return (
    <div>
      <ActivityPanelRow
        icon={<Plus />}
        expanded={open}
        buttonRef={buttonRef}
        onClick={() => setOpen(!open)}
      >
        {t('bots.chat.panel.addRule')}
      </ActivityPanelRow>
      {open ? (
        <form onSubmit={save} className="flex flex-col gap-2 px-1 pt-1 pb-2.5">
          <SegmentedControl
            size="md"
            tone="strong"
            className="w-full"
            aria-label={t('bots.chat.panel.ruleKind')}
            value={effect}
            onValueChange={(next) => setEffect(next as BotPermissionRuleEffect)}
          >
            <SegmentedControlItem value="ask" className="flex-1 justify-center">
              {t('bots.chat.panel.ruleKinds.ask')}
            </SegmentedControlItem>
            <SegmentedControlItem value="allow" className="flex-1 justify-center">
              {t('bots.chat.panel.ruleKinds.allow')}
            </SegmentedControlItem>
          </SegmentedControl>
          <Input
            ref={focusOnMount}
            value={draft}
            maxLength={BOT_PERMISSION_RULE_MAX}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={t(`bots.settings.permissions.rules.${effect}.placeholder`)}
            aria-label={t(`bots.settings.permissions.rules.${effect}.title`)}
          />
          <ErrorAlert
            error={add.error}
            fallback={t('bots.settings.permissions.saveFailed')}
            onDismiss={() => add.reset()}
          />
          <ActivityPanelActions>
            <Button type="submit" size="sm" pending={add.isPending} disabled={text === ''}>
              {t('bots.settings.permissions.rules.add')}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
              {t('common.cancel')}
            </Button>
          </ActivityPanelActions>
        </form>
      ) : null}
    </div>
  );
}
