import { Injectable } from '@nestjs/common';
import { toPageMeta } from '@oppenheimer/backend-core';
import type { Paginated, ResponseMapper } from '@oppenheimer/backend-ddd';
import type { UserEntity } from '../domain/user.entity';
import type { PaginatedUsersResponseDto } from './paginated-users.response.dto';
import { UserResponseDto } from './user.response.dto';

@Injectable()
export class UserResponseMapper implements ResponseMapper<UserEntity, UserResponseDto> {
  toResponse(entity: UserEntity): UserResponseDto {
    const dto = new UserResponseDto();
    dto.id = entity.id;
    dto.email = entity.email;
    dto.firstName = entity.firstName;
    dto.lastName = entity.lastName;
    dto.role = entity.role;
    dto.isActive = entity.isActive;
    dto.emailVerified = entity.emailVerified;
    dto.createdAt = entity.createdAt.toISOString();
    dto.updatedAt = entity.updatedAt.toISOString();
    return dto;
  }

  toPageResponse(page: Paginated<UserEntity>): PaginatedUsersResponseDto {
    return { data: page.data.map((row) => this.toResponse(row)), meta: toPageMeta(page) };
  }
}
