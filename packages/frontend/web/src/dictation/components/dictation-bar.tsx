import { VoiceRecorderBar } from '@oppenheimer/design-system-web';
import { useRef, useSyncExternalStore } from 'react';
import { useTranslation } from 'react-i18next';
import type { Dictation } from '../hooks/use-dictation';
import { useEscapeToCancel } from '../hooks/use-escape-to-cancel';
import { formatElapsed } from '../lib/dictation-meter';

/**
 * The recorder while a field is dictating, nothing otherwise. It alone
 * subscribes to the meter, so the levels arriving twelve times a second
 * redraw this bar and nothing around it. Escape cancels while the
 * microphone is opening or recording; a recording already sent to be
 * transcribed is past cancelling.
 */
export function DictationBar({ dictation }: { dictation: Dictation }) {
  const { t } = useTranslation();
  const reading = useSyncExternalStore(dictation.meter.subscribe, dictation.meter.read);
  const open = dictation.phase === 'waiting' || dictation.phase === 'recording';
  const frame = useRef<HTMLDivElement>(null);
  useEscapeToCancel(frame, open ? dictation.cancel : null);
  if (!dictation.phase) return null;
  return (
    <div ref={frame} className="contents">
      <VoiceRecorderBar
        state={dictation.phase}
        levels={reading.levels}
        elapsed={formatElapsed(reading.elapsedMs)}
        onStop={dictation.stop}
        onCancel={dictation.cancel}
        labels={{
          waiting: t('common.dictation.waiting'),
          transcribing: t('common.dictation.transcribing'),
          stop: t('common.dictation.stop'),
          cancel: t('common.dictation.cancel'),
        }}
      />
    </div>
  );
}
