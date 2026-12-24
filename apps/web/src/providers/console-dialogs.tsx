import { lazy, Suspense } from 'react';
import { useConsoleDialog, useConsoleDialogRequest } from '@/lib/console';

/** Each loads when first opened: the shell is on every authenticated route. */
const ProjectDialog = lazy(() =>
  import('@/features/projects/dialogs/project').then((module) => ({
    default: module.ProjectDialog,
  })),
);
const AddHostDialog = lazy(() =>
  import('@/features/hosts/dialogs/add-host').then((module) => ({
    default: module.AddHostDialog,
  })),
);
const ShareSessionDialog = lazy(() =>
  import('@/features/sessions/dialogs/share-session').then((module) => ({
    default: module.ShareSessionDialog,
  })),
);
const AutomationEditorDialog = lazy(() =>
  import('@/automations/dialogs/automation-editor-dialog/automation-editor-dialog').then(
    (module) => ({
      default: module.AutomationEditorDialog,
    }),
  ),
);

/**
 * The console's dialogs, mounted once by the authenticated layout: whichever
 * one a surface asked for through `useConsoleDialog`, and nothing while none
 * did. App glue rather than a feature, because the dialogs belong to
 * several features and a feature never imports another.
 */
export function ConsoleDialogs() {
  const request = useConsoleDialogRequest();
  const { close } = useConsoleDialog();
  if (!request) return null;

  return (
    <Suspense fallback={null}>
      {request.kind === 'project' ? (
        <ProjectDialog
          projectId={request.projectId}
          onClose={close}
          onSaved={(project) => {
            close();
            request.onSaved?.(project);
          }}
          onDeleted={() => {
            close();
            request.onDeleted?.();
          }}
        />
      ) : request.kind === 'add-host' ? (
        <AddHostDialog
          onClose={close}
          onUseHost={(hostId) => {
            close();
            request.onUseHost?.(hostId);
          }}
        />
      ) : request.kind === 'share-session' ? (
        <ShareSessionDialog sessionId={request.sessionId} onClose={close} />
      ) : (
        <AutomationEditorDialog
          automationId={request.automationId}
          projectId={request.projectId}
          onClose={close}
          onSaved={(automation) => {
            close();
            request.onSaved?.(automation);
          }}
        />
      )}
    </Suspense>
  );
}
