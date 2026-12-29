import { DialogBody, DialogHeader, DialogTitle } from '@oppenheimer/design-system-web';
import { type AutomationDraft, draftRepoIds, fitCards } from '@oppenheimer/frontend-consumer';
import { useProject, useVoiceDictation } from '@oppenheimer/frontend-consumer/react';
import {
  dictateIntoField,
  ErrorAlert,
  type ResolvedErrorMessage,
  useServerFieldErrors,
  useZodResolver,
} from '@oppenheimer/frontend-web';
import {
  type AutomationTaskDto,
  automationTaskSchema,
} from '@oppenheimer/shared/schemas/automation';
import { type ReactNode, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { AutomationTaskFields } from './automation-task-fields';
import { EditorFooter } from './editor-footer';
import { type EditorStep, EditorSteps } from './editor-steps';
import { EditorTriggerStep } from './editor-trigger-step/editor-trigger-step';
import { EditorWhereStep } from './editor-where-step/editor-where-step';
import { whereGap } from './lib/automation-draft';

/**
 * The automation editor's three steps inside its dialog (the 2026-09-27
 * export): Task, Trigger, Where it runs, with the strip of steps above and
 * the footer that walks them. The typed fields are the form's; what is
 * picked is the draft's. The dialog around it loads what an edit starts from
 * and owns the save.
 */
export function AutomationEditor({
  initialDraft,
  initialTask,
  editing,
  saving,
  failure,
  onCancel,
  onSubmit,
}: {
  initialDraft: AutomationDraft;
  initialTask: AutomationTaskDto;
  editing: boolean;
  saving: boolean;
  /** What the last save could not do, already in words, with the fields it names. */
  failure: ResolvedErrorMessage | null;
  onCancel: () => void;
  onSubmit: (draft: AutomationDraft, task: AutomationTaskDto) => void;
}) {
  const { t } = useTranslation();
  const [step, setStep] = useState<EditorStep>('task');
  const [draft, setDraft] = useState(initialDraft);
  // Read by id: the Where step's picker can pick a project past the walk of every project.
  const { data: project } = useProject(draft.projectId ?? undefined);
  const form = useForm<AutomationTaskDto>({
    resolver: useZodResolver(automationTaskSchema),
    defaultValues: initialTask,
  });
  // The task's fields the server refused are marked on the fields; the alert keeps the rest.
  const { showAlert } = useServerFieldErrors(form, failure);
  const voice = useVoiceDictation();

  const repoIds = draftRepoIds(draft);
  const repositories = repoIds.map((id) => ({
    id,
    name:
      project?.repositories
        .find((repository) => Number(repository.githubRepoId) === id)
        ?.fullName.split('/')
        .pop() ?? String(id),
  }));
  const triggerDone = draft.triggers.length > 0;
  const whereDone = whereGap(draft) === null;

  const patchWhere = (patch: Partial<AutomationDraft>) =>
    setDraft((current) => {
      const next = { ...current, ...patch };
      // A GitHub card listens only where the automation works.
      return patch.repositoryKeys
        ? {
            ...next,
            triggers: fitCards(next.triggers, draftRepoIds(next)),
          }
        : next;
    });

  // The open step's fields; only that one is mounted.
  const fields: Record<EditorStep, ReactNode> = {
    task: (
      <AutomationTaskFields
        register={form.register}
        errors={form.formState.errors}
        voice={voice}
        onDictatePrompt={dictateIntoField(form, 'prompt')}
        autoFocus={!editing}
      />
    ),
    trigger: (
      <EditorTriggerStep
        triggers={draft.triggers}
        repositories={repositories}
        onChange={(triggers) => setDraft((current) => ({ ...current, triggers }))}
      />
    ),
    where: <EditorWhereStep draft={draft} onChange={patchWhere} />,
  };

  return (
    <form
      noValidate
      className="contents"
      onSubmit={form.handleSubmit((task) => onSubmit(draft, task))}
    >
      <DialogHeader>
        <DialogTitle>
          {editing ? t('automations.editor.editTitle') : t('automations.editor.newTitle')}
        </DialogTitle>
      </DialogHeader>
      <EditorSteps
        step={step}
        control={form.control}
        triggerDone={triggerDone}
        whereDone={whereDone}
        onStepChange={setStep}
      />
      {/* A floor so the dialog keeps its height across steps, on a screen
          tall enough for it; below that the body shrinks and scrolls, so the
          footer's buttons stay reachable. */}
      <DialogBody className="[@media(min-height:720px)]:min-h-75">
        <ErrorAlert
          message={showAlert ? failure?.message : null}
          correlationId={failure?.correlationId}
          className="mb-4"
        />
        {fields[step]}
      </DialogBody>
      <EditorFooter
        step={step}
        control={form.control}
        triggerDone={triggerDone}
        whereDone={whereDone}
        editing={editing}
        saving={saving}
        onStepChange={setStep}
        onCancel={onCancel}
      />
    </form>
  );
}
