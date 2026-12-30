import { Button, DialogFooter } from '@oppenheimer/design-system-web';
import type { AutomationTaskDto } from '@oppenheimer/shared/schemas/automation';
import type { Control } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { EDITOR_STEPS, type EditorStep } from './editor-steps';
import { useTaskGap } from './hooks/use-task-done';
import { type DraftGap, firstGap } from './lib/automation-draft';

/** What the foot says is still missing, by the first gap. */
const MISSING = {
  name: 'automations.editor.missingName',
  prompt: 'automations.editor.missingPrompt',
  trigger: 'automations.editor.missingTrigger',
  where: 'automations.editor.missingWhere',
} as const satisfies Record<NonNullable<DraftGap>, string>;

/**
 * The editor's foot: on the left, the one thing still missing ("Add a
 * trigger."); on the right Cancel or Back, then Next, or Save / Create on the
 * last step. Next is off while the open step is incomplete.
 */
export function EditorFooter({
  step,
  control,
  triggerDone,
  whereDone,
  editing,
  saving,
  onStepChange,
  onCancel,
}: {
  step: EditorStep;
  control: Control<AutomationTaskDto>;
  triggerDone: boolean;
  whereDone: boolean;
  editing: boolean;
  saving: boolean;
  onStepChange: (step: EditorStep) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const taskGap = useTaskGap(control);
  const index = EDITOR_STEPS.indexOf(step);
  const done: Record<EditorStep, boolean> = {
    task: taskGap === null,
    trigger: triggerDone,
    where: whereDone,
  };
  const gap = firstGap(taskGap, done);

  return (
    <DialogFooter className="items-center">
      <span className="min-w-0 flex-1 text-xs text-pretty text-fg-muted">
        {gap ? t(MISSING[gap]) : ''}
      </span>
      {index > 0 ? (
        <Button
          type="button"
          variant="secondary"
          onClick={() => onStepChange(EDITOR_STEPS[index - 1])}
        >
          {t('automations.editor.back')}
        </Button>
      ) : (
        <Button type="button" variant="secondary" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
      )}
      {index < EDITOR_STEPS.length - 1 ? (
        // Keyed apart from the submit button below: in the same place, React
        // would reuse one element, and a click on Next would turn it into a
        // submit before the click's default action ran, saving from step two.
        <Button
          key="next"
          type="button"
          disabled={!done[step]}
          onClick={() => onStepChange(EDITOR_STEPS[index + 1])}
        >
          {t('automations.editor.next')}
        </Button>
      ) : (
        <Button key="save" type="submit" disabled={gap !== null} pending={saving}>
          {editing ? t('automations.editor.save') : t('automations.editor.create')}
        </Button>
      )}
    </DialogFooter>
  );
}
