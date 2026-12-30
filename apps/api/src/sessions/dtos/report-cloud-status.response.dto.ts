import { reportCloudStatusResponseSchema } from '@oppenheimer/api-contracts/sessions';
import { createZodDto } from 'nestjs-zod';

export class ReportCloudStatusResponse extends createZodDto(reportCloudStatusResponseSchema) {}
