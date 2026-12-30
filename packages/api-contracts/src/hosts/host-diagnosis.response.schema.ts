import { HOST_FINDING_STATUSES } from '@oppenheimer/shared/protocol';
import { instantSchema } from '@oppenheimer/shared/schemas/scalars';
import { z } from 'zod';

/** One thing the runner looked at on its host. */
export const hostFindingResponseSchema = z
  .object({
    check: z
      .string()
      .meta({ description: 'What was looked at, in a word or two.', example: 'disk' }),
    status: z.enum(HOST_FINDING_STATUSES).meta({
      description: '`fail` keeps the host from being used or loses something; `warn` does not yet.',
    }),
    code: z.string().nullable().meta({
      description: 'Names the problem for good, whatever its words; null when the check is `ok`.',
      example: 'DOCTOR_033',
    }),
    says: z.string().meta({ description: 'One sentence, in the runner’s English.' }),
    fix: z.string().nullable().meta({
      description:
        'What to do about it, or that there is nothing to do; null when the check is `ok`.',
    }),
    since: instantSchema
      .nullable()
      .meta({ description: 'When it began or happened; null when the runner gives no time.' }),
  })
  .meta({ id: 'HostFindingResponseDto' });

/** What a host's runner found on it, in the order a person would put things right. */
export const hostDiagnosisResponseSchema = z
  .object({
    findings: z.array(hostFindingResponseSchema),
  })
  .meta({ id: 'HostDiagnosisResponseDto' });
