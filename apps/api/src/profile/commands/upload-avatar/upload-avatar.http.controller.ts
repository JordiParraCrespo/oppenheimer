// `Express.Multer.File` is a global augmentation from `@types/multer`, which
// nothing in this file imports — without this reference the namespace is
// missing and the uploaded-file type does not resolve.
/// <reference types="multer" />

import {
  Controller,
  Inject,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
  Version,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import {
  ApiBearerAuth,
  ApiBody,
  ApiConsumes,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { NoPolicy } from '../../../auth/decorators/check-policies.decorator';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { ProfileResponseDto } from '../../dtos/profile.response.dto';
import { ProfileResponseMapper } from '../../dtos/profile-response.mapper';
import type { AvatarStoragePort } from '../../infrastructure/avatar-storage.port';
import { AvatarFileInterceptor } from '../../interceptors/file-upload.interceptor';
import { AVATAR_STORAGE } from '../../profile.di-tokens';
import { GetProfileQuery } from '../../queries/get-profile/get-profile.query';
import { UploadAvatarCommand } from './upload-avatar.command';

@ApiTags('Profile')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard)
@Controller('profile')
export class UploadAvatarHttpController {
  constructor(
    private readonly commandBus: CommandBus,
    private readonly queryBus: QueryBus,
    private readonly mapper: ProfileResponseMapper,
    @Inject(AVATAR_STORAGE)
    private readonly avatars: AvatarStoragePort,
  ) {}

  @Post('avatar')
  @NoPolicy('replaces the caller’s own avatar')
  @Version('1')
  @RequireScopes('profile:write')
  // Memory storage: an avatar is capped at a couple of megabytes and goes
  // straight to the storage back-end, so writing it to a temp file first would
  // only add a path to clean up.
  @UseInterceptors(AvatarFileInterceptor)
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      properties: { file: { type: 'string', format: 'binary' } },
      required: ['file'],
    },
  })
  @ApiOperation({
    summary: 'Upload the current user’s avatar',
    description:
      'A PNG, JPEG or WebP of up to 2 MB, in the `file` field of a multipart form. It replaces the picture the account had, and the old file is removed once the new one is saved.',
  })
  @ApiResponse({ status: 201, type: ProfileResponseDto })
  @ApiProblemResponse({
    status: 404,
    description: 'Profile not found',
    code: 'PROFILE_001',
  })
  @ApiProblemResponse({
    status: 415,
    description: 'Unsupported image type',
    code: 'PROFILE_004',
  })
  @ApiProblemResponse({
    status: 413,
    description: 'Image too large',
    code: 'PROFILE_005',
  })
  async uploadAvatar(
    @CurrentUser('id') userId: string,
    @UploadedFile() file: Express.Multer.File,
  ): Promise<ProfileResponseDto> {
    // `FileUploadInterceptor` has already rejected a request with no file.
    await this.commandBus.execute(
      new UploadAvatarCommand({
        userId,
        buffer: file.buffer,
        mimeType: file.mimetype,
        size: file.size,
      }),
    );

    const user = await this.queryBus.execute(new GetProfileQuery(userId));
    return this.mapper.toProfileResponse(user, await this.avatars.resolveUrl(user.avatarUrl));
  }
}
