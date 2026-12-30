import { desktopTicketResponseSchema } from '@oppenheimer/api-contracts/hosts';
import { createZodDto } from 'nestjs-zod';

export class DesktopTicketResponseDto extends createZodDto(desktopTicketResponseSchema) {}
