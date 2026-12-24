import {
  Button,
  IconButton,
  PageHeader,
  PageHeaderMeta,
  PageHeaderRow,
  PageHeaderSep,
  PageHeaderStat,
} from '@oppenheimer/design-system-web';
import { ChevronLeft, ChevronRight } from '@oppenheimer/design-system-web/icons';
import { addDays, dateFormatter, isoWeek, useLocale } from '@oppenheimer/frontend-web';
import { getRouteApi } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { useScopeProject } from '../../hooks/use-scope-project';
import { useTodoCounts } from '../../hooks/use-todo-counts';
import { useTodoDay } from '../../hooks/use-todo-day';
import { atLeast } from '../../lib/todo';

const todo = getRouteApi('/_authenticated/plan/todo');

/** "domingo, 8 de noviembre" reads "Domingo, 8 de noviembre" as a title. */
const capitalized = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1);

/**
 * To do's header: Today · Week 45 (or the
 * week alone on another day), the day as the title, how many of its tasks
 * are left (an agent's are not) and done, then Today and the day
 * before and after.
 */
export function TodoHeader() {
  const { t } = useTranslation();
  const locale = useLocale();
  const { day, today } = useTodoDay();
  const { overdue } = todo.useSearch();
  const { projectIds } = useScopeProject();
  const navigate = todo.useNavigate();
  const counts = useTodoCounts(day, { today, overdue: overdue !== 'off', projectIds });
  const go = (next: string) =>
    navigate({
      search: (previous) => ({ ...previous, date: next === today ? undefined : next }),
      replace: true,
    });
  const title = capitalized(
    dateFormatter(locale, {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }),
      timeZone: 'UTC',
    }).format(new Date(`${day}T00:00:00Z`)),
  );

  return (
    <PageHeader>
      <span className="eyebrow">
        {day === today
          ? t('tasks.todo.todayWeek', { week: isoWeek(day) })
          : t('tasks.todo.weekNumber', { week: isoWeek(day) })}
      </span>
      <PageHeaderRow
        size="display"
        title={title}
        meta={
          counts ? (
            <PageHeaderMeta indent={false}>
              <PageHeaderStat value={atLeast(counts.left, counts.short)}>
                {t('tasks.todo.left')}
              </PageHeaderStat>
              <PageHeaderSep />
              <PageHeaderStat value={atLeast(counts.done, counts.short)}>
                {t('tasks.todo.done')}
              </PageHeaderStat>
            </PageHeaderMeta>
          ) : null
        }
        actions={
          <div className="flex items-center gap-1.5">
            <Button variant="secondary" size="sm" onClick={() => go(today)}>
              {t('tasks.todo.today')}
            </Button>
            <IconButton
              size="sm"
              aria-label={t('tasks.todo.previous')}
              onClick={() => go(addDays(day, -1))}
            >
              <ChevronLeft />
            </IconButton>
            <IconButton
              size="sm"
              aria-label={t('tasks.todo.next')}
              onClick={() => go(addDays(day, 1))}
            >
              <ChevronRight />
            </IconButton>
          </div>
        }
      />
    </PageHeader>
  );
}
