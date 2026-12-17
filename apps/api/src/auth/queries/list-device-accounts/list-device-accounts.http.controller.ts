import type { ServerResponse } from 'node:http';
import { Controller, Get, Res, UseGuards, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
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
import { ListDeviceAccountsQuery } from './list-device-accounts.query';

@ApiTags('Auth')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard)
@Controller('auth/device-accounts')
export class ListDeviceAccountsHttpController {
  constructor(private readonly queryBus: QueryBus) {}

  @Get()
  @NoPolicy('lists the accounts whose session cookies the caller’s own browser holds')
  @Version('1')
  // No `@RequireScopes`: the accounts on a device are its cookies, which a
  // token does not have.
  @ApiOperation({
    summary: 'List the accounts signed in on this device',
    description:
      'Every account with a signed session cookie in this browser, in the order they were added, the default (the one a request without `X-Oppenheimer-Account` acts as) marked. Never a session token. Call it before offering to add an account: a session from before several accounts were possible gets a cookie of its own here, so the next sign-in keeps it.',
  })
  @ApiResponse({ status: 200, type: DeviceAccountsResponseDto })
  async listDeviceAccounts(
    @DeviceCookies() jar: DeviceCookieJar,
    @Res({ passthrough: true }) response: ServerResponse,
  ): Promise<DeviceAccountsResponseDto> {
    const answer = await this.queryBus.execute<ListDeviceAccountsQuery, DeviceAccountsAnswer>(
      new ListDeviceAccountsQuery(jar),
    );
    appendDeviceCookies(response, answer.setCookies);
    return { accounts: answer.accounts };
  }
}
