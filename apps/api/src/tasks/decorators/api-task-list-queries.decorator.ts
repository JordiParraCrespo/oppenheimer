import { applyDecorators } from '@nestjs/common';
import { ApiQuery } from '@nestjs/swagger';
import { TASK_LIST_PAGE_DEFAULT, TASK_LIST_PAGE_MAX } from '@oppenheimer/shared';

const uuid = (name: string, description: string) =>
  ApiQuery({ name, required: false, type: String, format: 'uuid', description });
const day = (name: string, description: string) =>
  ApiQuery({ name, required: false, type: String, format: 'date', description });
const flag = (name: string, description: string) =>
  ApiQuery({ name, required: false, enum: ['true', 'false'], description });

/** `GET /tasks`'s filters and page, documented in one place. */
export function ApiTaskListQueries() {
  return applyDecorators(
    uuid('projectId', 'Only this project’s tasks.'),
    uuid('milestoneId', 'Only this milestone’s tasks.'),
    uuid('sessionId', 'Only the tasks this session is on.'),
    day('dueFrom', 'Due on or after this day.'),
    day('dueTo', 'Due on or before this day.'),
    ApiQuery({
      name: 'status',
      required: false,
      type: String,
      description: 'Only these columns: `todo`, `doing`, `review`, `done`, separated by commas.',
    }),
    flag(
      'blocked',
      '`true` for the tasks waiting on a person (a blocked reason set), `false` for the rest.',
    ),
    flag(
      'blockedOrDoing',
      '`true` for the tasks waiting on a person or in progress, a project page’s; `false` for the rest.',
    ),
    flag(
      'awaitingTriage',
      '`true` for the tasks an agent made that their person has not taken up and that are not done: the Inbox’s.',
    ),
    day(
      'todoDay',
      'The tasks To do may list on this day: on it or due on it, put on an earlier day and still open (or ticked done that day), due before it and overdue (or ticked done that day); never one taken off To do. Needs `today` and `timeZone`.',
    ),
    day(
      'today',
      'The reader’s day, with `todoDay`: what is open from an earlier day comes along only from today on.',
    ),
    ApiQuery({
      name: 'timeZone',
      required: false,
      type: String,
      example: 'Europe/Madrid',
      description:
        'The reader’s zone as an IANA name (an offset such as `+05:30` is refused), with `todoDay`: what “ticked done that day” is read in.',
    }),
    ApiQuery({
      name: 'limit',
      required: false,
      type: Number,
      description: `Tasks per page: ${TASK_LIST_PAGE_DEFAULT} unless asked, at most ${TASK_LIST_PAGE_MAX}.`,
    }),
    ApiQuery({
      name: 'cursor',
      required: false,
      type: String,
      description: 'The previous page’s `meta.nextCursor`.',
    }),
  );
}
