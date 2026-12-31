import type { SchemaObject } from '@nestjs/swagger/dist/interfaces/open-api-spec.interface';
import {
  createInboxReportSchema,
  INBOX_REPORT_BODY_MAX,
  INBOX_REPORT_IMAGES_MAX,
  INBOX_REPORT_SOURCE_MAX,
  INBOX_REPORT_TITLE_MAX,
} from '@oppenheimer/shared';
import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/**
 * The text fields of a report, as a form sends them: every value a string,
 * and a field left empty sent as `''`. An empty field is an absent one, so
 * `link=` is no link and not a URL that fails to parse.
 */
const postInboxReportFormSchema = z.preprocess((form) => {
  if (typeof form !== 'object' || form === null) return form;
  return Object.fromEntries(
    Object.entries(form).filter(([, value]) => typeof value !== 'string' || value.trim() !== ''),
  );
}, createInboxReportSchema);

export class PostInboxReportRequest extends createZodDto(postInboxReportFormSchema) {}

/** The form a report is sent as: the fields above, and its pictures beside them. */
export const INBOX_REPORT_FORM: SchemaObject = {
  type: 'object',
  properties: {
    title: { type: 'string', maxLength: INBOX_REPORT_TITLE_MAX },
    body: { type: 'string', maxLength: INBOX_REPORT_BODY_MAX },
    source: {
      type: 'string',
      maxLength: INBOX_REPORT_SOURCE_MAX,
      description: 'Who is sending it.',
    },
    link: { type: 'string', format: 'uri', description: 'Where the problem can be seen.' },
    images: {
      type: 'array',
      maxItems: INBOX_REPORT_IMAGES_MAX,
      items: { type: 'string', format: 'binary' },
    },
  },
  required: ['title'],
};
