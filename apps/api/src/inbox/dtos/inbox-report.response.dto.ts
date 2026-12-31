import {
  inboxReportImageResponseSchema,
  inboxReportPageMetaSchema,
  inboxReportPageResponseSchema,
  inboxReportResponseSchema,
} from '@oppenheimer/api-contracts/inbox';
import { createZodDto } from 'nestjs-zod';

/** A picture a report carries; its bytes are read at `…/images/:imageId/content`. */
export class InboxReportImageResponseDto extends createZodDto(inboxReportImageResponseSchema) {}

/** A report sent to the workspace's Inbox, and the answer once it has one. */
export class InboxReportResponseDto extends createZodDto(inboxReportResponseSchema) {}

/** Where a page of reports is in the walk. */
export class InboxReportPageMetaDto extends createZodDto(inboxReportPageMetaSchema) {}

export class InboxReportPageResponseDto extends createZodDto(inboxReportPageResponseSchema) {}
