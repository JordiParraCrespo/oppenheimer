import { userResponseSchema } from '@oppenheimer/api-contracts/users';
import { createZodDto } from 'nestjs-zod';

export class UserResponseDto extends createZodDto(userResponseSchema) {}
