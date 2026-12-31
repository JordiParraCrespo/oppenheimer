import type { EditorView } from '@codemirror/view';
import { conflictRevision } from '@oppenheimer/frontend-consumer';
import { useState } from 'react';
import { styleCommand } from '../lib/markdown-commands';
import type { TextStyle } from '../lib/text-styles';
import type { OpenFileDraft } from './use-file-draft';

/** The editor a file's text is in, once it is there, and what its toolbar and its menu do in it. */
export function useTextView(draft: OpenFileDraft) {
  const [view, setView] = useState<EditorView | null>(null);
  const giveUp = (editor: EditorView) => {
    if (conflictRevision(draft.error) !== null) return void draft.reload();
    // An edit like any other, so undo brings the text back.
    editor.dispatch({
      changes: { from: 0, to: editor.state.doc.length, insert: draft.saved },
      userEvent: 'delete.discard',
    });
    draft.dismissError();
  };

  return {
    setView,
    ready: view !== null,
    style: (picked: TextStyle) => {
      if (!view) return;
      styleCommand(picked)(view);
      view.focus();
    },
    /** Absent while there is nothing to give up, or a save of it is on its way. */
    discard: view && draft.dirty && !draft.saving ? () => giveUp(view) : undefined,
  };
}
