import { DatePicker, FieldError } from '@oppenheimer/design-system-web';
import { useDatePickerCopy } from '@oppenheimer/frontend-web';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { dueQuickDays } from '../lib/task-form';

/**
 * A labelled day row of the task and milestone dialogs: the date picker with
 * its one-click days (Today, Tomorrow, Next Monday unless the row names its
 * own), whatever the row adds beside it (Due's time), and the field's error
 * under it. The rows bind their own fields and hand the value in.
 */
export function TaskDateRow({
  label,
  value,
  onValueChange,
  today,
  quick,
  error,
  children,
}: {
  label: string;
  value: string | null;
  onValueChange: (day: string | null) => void;
  today: string;
  quick?: readonly { label: string; value: string }[];
  error?: { message?: string };
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const days = dueQuickDays(today);
  const copy = useDatePickerCopy();

  return (
    <div className="grid grid-cols-[96px_1fr] items-center gap-3">
      <span className="text-sm text-fg-muted">{label}</span>
      <div className="flex flex-wrap items-center gap-2">
        <DatePicker
          {...copy}
          value={value}
          onValueChange={onValueChange}
          today={today}
          quick={
            quick ?? [
              { label: t('tasks.dates.today'), value: days.today },
              { label: t('tasks.dates.tomorrow'), value: days.tomorrow },
              { label: t('tasks.dates.nextMonday'), value: days.nextMonday },
            ]
          }
        />
        {children}
      </div>
      {error ? <FieldError className="col-start-2" errors={[error]} /> : null}
    </div>
  );
}
