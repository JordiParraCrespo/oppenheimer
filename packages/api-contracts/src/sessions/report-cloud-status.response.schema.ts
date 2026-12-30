import { z } from 'zod';

export const reportCloudStatusResponseSchema = z
  .object({
    matched: z.number().meta({
      description: 'How many of the reported cloud sessions this workspace launched.',
      example: 1,
    }),
  })
  .meta({ id: 'ReportCloudStatusResponse' });
