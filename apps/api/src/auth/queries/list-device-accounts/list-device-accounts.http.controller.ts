import type { ServerResponse } from 'node:http';
import { Controller, Get, Res, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses } from '@oppenheimer/backend-core';
import { NoPolicy } from '../../decorators/check-policies.decorator';
import { DeviceCookies } from '../../decorators/device-cookie-jar.decorator';
import { DeviceAccountsResponseDto } from '../../dtos/device-accounts.response.dto';
import type {
  DeviceAccountsAnswer,
  DeviceCookieJar,
} from '../../infrastructure/device-accounts.port';
import { appendDeviceCookies } from '../../infrastructure/device-cookies.util';
import { ListDeviceAccountsQuery } from './list-device-accounts.query';

/**
 * No authenticating guard: the device's own signed session cookies are the
 * credential, read by the gateway, and the answer names only accounts whose
 * live cookie the caller already holds (none, for a caller with none; an
 * expired account only beside a live one). The 401 and 403 documented are a
 * token's, which the global scopes guard still refuses here. A guard
 * would ask for the default's session, and the default may be the one that is
 * gone while the others are not.
 */
@ApiTags('Auth')
@ApiAuthProblemResponses()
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
      'Every account with a signed session cookie in this browser, in the order they were added, the default (the one a request without `X-Oppenheimer-Account` acts as) marked. Never a session token. Authenticated by those cookies alone, and the account header is ignored, so it answers when the default or the tab’s account is gone (an empty list for a browser with none). When the default’s session is gone, the next live account becomes the default. Call it before offering to add an account: a session from before several accounts were possible gets a cookie of its own here, so the next sign-in keeps it.',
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
