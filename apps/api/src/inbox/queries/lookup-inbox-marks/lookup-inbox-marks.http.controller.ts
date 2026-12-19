import { Body, Controller, HttpCode, Post, Req, UseGuards, Version } from '@nestjs/common';
import { QueryBus } from '@nestjs/cqrs';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ApiAuthProblemResponses, ApiProblemResponse } from '@oppenheimer/backend-core';
import { INBOX_MARKS_LOOKUP_MAX } from '@oppenheimer/shared';
import { NoPolicy } from '../../../auth/decorators/check-policies.decorator';
import { CurrentUser } from '../../../auth/decorators/current-user.decorator';
import { RequireScopes } from '../../../auth/decorators/require-scopes.decorator';
import { tenantOrganizationIdOf } from '../../../auth/domain/request-tenant.types';
import type { ScopedRequest } from '../../../auth/domain/scope-context.types';
import { ApiAuthGuard } from '../../../auth/guards/api-auth.guard';
import { RequireFlag } from '../../../feature-flags/decorators/require-flag.decorator';
import type { InboxMarkEntity } from '../../domain/inbox-mark.entity';
import { InboxMarkResponseDto } from '../../dtos/inbox-mark.response.dto';
import { InboxMarkMapper } from '../../inbox-mark.mapper';
import { LookupInboxMarksQuery } from './lookup-inbox-marks.query';
import { LookupInboxMarksRequest } from './lookup-inbox-marks.request.dto';

@ApiTags('Inbox')
@ApiBearerAuth()
@ApiAuthProblemResponses()
@UseGuards(ApiAuthGuard)
@Controller('inbox')
export class LookupInboxMarksHttpController {
  constructor(
    private readonly queryBus: QueryBus,
    private readonly mapper: InboxMarkMapper,
  ) {}

  // A POST because the keys are many and long; it reads and changes nothing.
  @Post('marks/lookup')
  @Version('1')
  @HttpCode(200)
  @NoPolicy('reads the caller’s own Inbox marks')
  @RequireScopes('inbox:read')
  @RequireFlag('inbox')
  @ApiOperation({
    summary: 'Your marks on these Inbox items',
    description: `Your marks in this workspace on the occurrences named in \`itemKeys\` (at most ${INBOX_MARKS_LOOKUP_MAX}), in no particular order. An occurrence you never marked, or whose snooze has ended, is not in the answer. This is what the Inbox composes with: it asks for the keys of the items its sources hold, so a mark holds however many you have made since.`,
  })
  @ApiResponse({ status: 200, type: InboxMarkResponseDto, isArray: true })
  @ApiProblemResponse({ status: 400, description: 'No active workspace', code: 'TENANT_001' })
  async lookup(
    @Req() request: ScopedRequest,
    @CurrentUser('id') userId: string,
    @Body() body: LookupInboxMarksRequest,
  ): Promise<InboxMarkResponseDto[]> {
    const marks = await this.queryBus.execute<LookupInboxMarksQuery, InboxMarkEntity[]>(
      new LookupInboxMarksQuery(tenantOrganizationIdOf(request), userId, body.itemKeys),
    );
    return marks.map((mark) => this.mapper.toResponse(mark));
  }
}
