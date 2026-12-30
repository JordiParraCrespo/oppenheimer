import type { ServerResponse } from 'node:http';
import { Controller, HttpCode, Post, Res, UseGuards, Version } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses } from '@oppenheimer/backend-core';
import { NoPolicy } from '../../decorators/check-policies.decorator';
import { DeviceCookies } from '../../decorators/device-cookie-jar.decorator';
import { DeviceAccountsResponseDto } from '../../dtos/device-accounts.response.dto';
import { ApiAuthGuard } from '../../guards/api-auth.guard';
import type {
  DeviceAccountsAnswer,
  DeviceCookieJar,
} from '../../infrastructure/device-accounts.port';
import { appendDeviceCookies } from '../../infrastructure/device-cookies.util';
import { SignOutDeviceAccountCommand } from './sign-out-device-account.command';

@ApiTags('Auth')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard)
@Controller('auth/device-accounts')
export class SignOutDeviceAccountHttpController {
  constructor(private readonly commandBus: CommandBus) {}

  @Post('sign-out')
  @HttpCode(200)
  @NoPolicy('signs the caller’s own account out of the caller’s own browser')
  @Version('1')
  // No `@RequireScopes`: signing a device out is a session's act, not a token's.
  @ApiOperation({
    summary: 'Sign the account this request acts as out of this device',
    description:
      'Revokes the session of the account the request acts as (`X-Oppenheimer-Account`, or the default without it) and removes its cookie. The device’s other accounts stay signed in; when the default leaves, the next account becomes the default. Answers the accounts left.',
  })
  @ApiResponse({ status: 200, type: DeviceAccountsResponseDto })
  async signOutDeviceAccount(
    @DeviceCookies() jar: DeviceCookieJar,
    @Res({ passthrough: true }) response: ServerResponse,
  ): Promise<DeviceAccountsResponseDto> {
    const answer = await this.commandBus.execute<SignOutDeviceAccountCommand, DeviceAccountsAnswer>(
      new SignOutDeviceAccountCommand({ jar }),
    );
    appendDeviceCookies(response, answer.setCookies);
    return { accounts: answer.accounts };
  }
}
