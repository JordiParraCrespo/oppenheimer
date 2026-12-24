import { lazy, Suspense } from 'react';
import {
  type ConsoleDialogRequest,
  useConsoleDialog,
  useConsoleDialogRequest,
} from '@/lib/console';

/** Each loads when first opened: the shell is on every authenticated route. */
const ProjectDialog = lazy(() =>
  import('@/projects/dialogs/project/project').then((module) => ({
    default: module.ProjectDialog,
  })),
);
const AddHostDialog = lazy(() =>
  import('@/hosts/dialogs/add-host').then((module) => ({
    default: module.AddHostDialog,
  })),
);
const ShareSessionDialog = lazy(() =>
  import('@/sessions/dialogs/share-session').then((module) => ({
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

/** The dialog a request asks for. Each closes before it hands back what it made. */
function dialogOf(request: ConsoleDialogRequest, close: () => void) {
  switch (request.kind) {
    case 'project':
      return (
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
      );
    case 'add-host':
      return (
        <AddHostDialog
          onClose={close}
          onUseHost={(hostId) => {
            close();
            request.onUseHost?.(hostId);
          }}
        />
      );
    case 'share-session':
      return <ShareSessionDialog sessionId={request.sessionId} onClose={close} />;
    case 'automation':
      return (
        <AutomationEditorDialog
          automationId={request.automationId}
          projectId={request.projectId}
          onClose={close}
          onSaved={(automation) => {
            close();
            request.onSaved?.(automation);
          }}
        />
      );
  }
}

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

  return <Suspense fallback={null}>{dialogOf(request, close)}</Suspense>;
}
