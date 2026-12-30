import { sessionAgentReportResponseSchema } from '@oppenheimer/api-contracts/sessions';
import { createZodDto } from 'nestjs-zod';

/**
 * The agent's own word on what it is doing, reported through OSC 7501 (the
 * Program Status Protocol) and carried by its runner (`SessionAgentReport` in
 * `@oppenheimer/shared`). Present only when the agent said it; a state read
 * off the screen has none.
 */
export class SessionAgentReportResponseDto extends createZodDto(sessionAgentReportResponseSchema) {}
