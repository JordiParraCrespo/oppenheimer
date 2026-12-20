import { applyDecorators } from '@nestjs/common';
import { ApiQuery } from '@nestjs/swagger';
import { SESSIONS_QUERY_MAX } from '@oppenheimer/shared';

/** Which sessions the list keeps: open, closed or both, and the search over them. */
export function ApiSessionSearchQueries() {
  return applyDecorators(
    ApiQuery({
      name: 'resolved',
      required: false,
      enum: ['true', 'false'],
      description:
        '`false` keeps the live set, every session not closed (the console’s sidebar reads it whole); `true` keeps only the closed ones, which the sidebar reads a page at a time by `cursor`. Absent, both.',
    }),
    ApiQuery({
      name: 'q',
      required: false,
      type: String,
      description: `Only the sessions whose name, project name or a checkout’s \`owner/repo\` holds it, case-insensitive and literally (\`%\` and \`_\` match themselves). At most ${SESSIONS_QUERY_MAX} characters.`,
    }),
    ApiQuery({
      name: 'unassigned',
      required: false,
      enum: ['true', 'false'],
      description:
        'With `q`: `true` when the term matches the label the reader sees for the Unassigned project, so its sessions match too. That label is in the reader’s language, which only the client knows.',
    }),
  );
}
