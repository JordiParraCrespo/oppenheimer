import { Body, Controller, HttpCode, Post, Req, Res, UseGuards, Version } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import type { UserId } from '@oppenheimer/shared';
import type { Request, Response } from 'express';
import { NoPolicy } from '../../../auth/decorators/check-policies.decorator';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { UsesBetterAuthSession } from '../../../auth/decorators/uses-better-auth-session.decorator';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { ChangePasswordCommand } from './change-password.command';
import { ChangePasswordRequest } from './change-password.request.dto';

@ApiTags('Profile')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard)
@UsesBetterAuthSession()
@Controller('profile')
export class ChangePasswordHttpController {
  constructor(private readonly commandBus: CommandBus) {}

  @Post('password')
  @NoPolicy('changes the caller’s own password')
  @Version('1')
  // Deliberately no `@RequireScopes`: the global `ScopesGuard` fails closed, so
  // omitting it makes this route reachable by a browser session only. An API
  // token that could rotate its owner's password would be a full account
  // takeover in the hands of anyone who leaked one.
  @HttpCode(204)
  // A wrong current password is the only signal an attacker with a stolen
  // session gets while guessing; keep the guessing slow.
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Change the current user’s password',
    description:
      'Session-authenticated only — not reachable with an API token or OAuth credential.',
  })
  @ApiResponse({ status: 204, description: 'Password changed' })
  @ApiProblemResponse({
    status: 400,
    description: 'The current password is incorrect',
    code: 'PROFILE_002',
  })
  @ApiProblemResponse({
    status: 400,
    description: 'The new password does not meet the password policy, or an invalid body',
    code: ['PROFILE_006', 'VALIDATION_FAILED'],
  })
  @ApiProblemResponse({ status: 429, description: 'Rate limit reached', code: 'RATE_001' })
  async changePassword(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
    @CurrentUser('id') userId: UserId,
    @Body() body: ChangePasswordRequest,
  ): Promise<void> {
    const cookies = await this.commandBus.execute<ChangePasswordCommand, string[]>(
      new ChangePasswordCommand({
        headers: request.headers,
        userId,
        currentPassword: body.currentPassword,
        newPassword: body.newPassword,
        revokeOtherSessions: body.revokeOtherSessions ?? true,
      }),
    );
    // The session this request came in on was replaced; the browser keeps
    // working only if it stores the new cookie.
    if (cookies.length > 0) response.setHeader('set-cookie', cookies);
  }
}
