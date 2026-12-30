import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorState } from '@codemirror/state';
import { EditorView, keymap, placeholder as placeholderText } from '@codemirror/view';
import { useElement } from '@oppenheimer/design-system-web';
import { useLatest } from '@oppenheimer/frontend-core/react';
import type { RefCallback } from 'react';
import { formattedMarkdownView } from '../lib/formatted-markdown';
import {
  deleteBackward,
  deleteForward,
  newParagraph,
  stayAtWords,
  toggleInline,
} from '../lib/markdown-commands';

/** The look the editor's own stylesheet would set otherwise: the page's type and ink. */
const LOOK = EditorView.theme({
  '&': { flex: '1', backgroundColor: 'transparent' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'inherit', lineHeight: 'inherit', overflow: 'visible' },
  '.cm-content': { padding: '0', caretColor: 'var(--fg)' },
  '.cm-line': { padding: '0' },
  '.cm-placeholder': { color: 'var(--fg-subtle)' },
});

/**
 * Mounts a formatted-text editor over `content` in the element it is given.
 * The text is the editor's own from then on: a new `content` needs a new
 * mount (a `key`). `onView` hands the editor to whoever runs commands on it,
 * and null once it is gone.
 */
export function useMarkdownView({
  content,
  windowsLines,
  label,
  placeholder,
  readOnly,
  onChange,
  onSave,
  onView,
}: {
  content: string;
  /** The file ends its lines as Windows does. */
  windowsLines: boolean;
  label: string;
  placeholder: string;
  readOnly: boolean;
  onChange: (content: string) => void;
  onSave: () => void;
  onView: (view: EditorView | null) => void;
}): RefCallback<HTMLDivElement> {
  const latest = useLatest({ onChange, onSave, onView });

  return useElement<HTMLDivElement>((parent) => {
    // The editor reads every kind of line end and writes one; a Windows file keeps its own.
    const lineEnd = windowsLines ? '\r\n' : '\n';
    const view = new EditorView({
      parent,
      doc: content,
      extensions: [
        history(),
        markdown({ base: markdownLanguage, addKeymap: false }),
        formattedMarkdownView,
        keymap.of([
          {
            key: 'Mod-s',
            run: () => {
              latest.current.onSave();
              return true;
            },
            preventDefault: true,
          },
          // The console's own shortcut for the sidebar is the same key.
          { key: 'Mod-b', run: toggleInline('bold'), preventDefault: true, stopPropagation: true },
          { key: 'Mod-i', run: toggleInline('italic') },
          { key: 'Enter', run: newParagraph },
          { key: 'Backspace', run: deleteBackward },
          { key: 'Delete', run: deleteForward },
          { key: 'Home', run: stayAtWords },
          { mac: 'Cmd-ArrowLeft', run: stayAtWords },
          { mac: 'Ctrl-a', run: stayAtWords },
          ...historyKeymap,
          ...defaultKeymap,
        ]),
        EditorView.lineWrapping,
        EditorState.readOnly.of(readOnly),
        EditorView.editable.of(!readOnly),
        EditorView.contentAttributes.of({
          'aria-label': label,
          'aria-readonly': String(readOnly),
          spellcheck: 'false',
        }),
        placeholderText(placeholder),
        LOOK,
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            latest.current.onChange(update.state.doc.sliceString(0, undefined, lineEnd));
          }
        }),
      ],
    });
    latest.current.onView(view);
    return () => {
      latest.current.onView(null);
      view.destroy();
    };
  }, []);
}
