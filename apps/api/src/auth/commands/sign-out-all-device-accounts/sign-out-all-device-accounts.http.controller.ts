import type { ServerResponse } from 'node:http';
import { Controller, HttpCode, Post, Res, UseGuards, Version } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses } from '@oppenheimer/backend-core';
import { NoPolicy } from '../../decorators/check-policies.decorator';
import { DeviceCookies } from '../../decorators/device-cookie-jar.decorator';
import { ApiAuthGuard } from '../../guards/api-auth.guard';
import type { DeviceCookieJar } from '../../infrastructure/device-accounts.port';
import { appendDeviceCookies } from '../../infrastructure/device-cookies.util';
import { SignOutAllDeviceAccountsCommand } from './sign-out-all-device-accounts.command';

@ApiTags('Auth')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard)
@Controller('auth/device-accounts')
export class SignOutAllDeviceAccountsHttpController {
  constructor(private readonly commandBus: CommandBus) {}

  @Post('sign-out-all')
  @HttpCode(204)
  @NoPolicy('signs every account out of the caller’s own browser')
  @Version('1')
  // No `@RequireScopes`: signing a device out is a session's act, not a token's.
  @ApiOperation({
    summary: 'Sign every account out of this device',
    description:
      'Revokes the session of every account signed in on this browser and removes their cookies.',
  })
  @ApiResponse({ status: 204, description: 'Every account on this device signed out' })
  async signOutAllDeviceAccounts(
    @DeviceCookies() jar: DeviceCookieJar,
    @Res({ passthrough: true }) response: ServerResponse,
  ): Promise<void> {
    const { setCookies } = await this.commandBus.execute<
      SignOutAllDeviceAccountsCommand,
      { setCookies: string[] }
    >(new SignOutAllDeviceAccountsCommand({ jar }));
    appendDeviceCookies(response, setCookies);
  }
}
