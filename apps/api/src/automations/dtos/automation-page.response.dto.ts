import { ApiProperty } from '@nestjs/swagger';
import { PaginatedResponseDto } from '@oppenheimer/backend-core';
import { TRIGGER_SOURCES, type TriggerSource } from '@oppenheimer/shared/automations';
import { AutomationResponseDto } from './automation.response.dto';
import {
  AutomationRunResponseDto,
  RunStatusCountsResponseDto,
} from './automation-run.response.dto';
import { BotRoutineResponseDto } from './bot-routine.response.dto';

/** Where the page is in the list the filters keep. */
export class AutomationListMetaDto {
  @ApiProperty({ description: 'Rows the filters keep, status included, across every page.' })
  total!: number;

  @ApiProperty({ description: '1-based page answered.', example: 1 })
  page!: number;

  @ApiProperty({ description: 'Rows per page.', example: 25 })
  limit!: number;

  @ApiProperty({ example: 2 })
  totalPages!: number;
}

/** What each status pill holds under the other filters. */
export class AutomationStatusCountsDto {
  @ApiProperty()
  all!: number;

  @ApiProperty({ description: 'Not paused: their triggers fire.' })
  active!: number;

  @ApiProperty()
  paused!: number;
}

/** What the filter row offers, read over every live row of the list, unfiltered. */
export class AutomationFacetsDto {
  @ApiProperty({
    type: [String],
    format: 'uuid',
    description: 'The projects (automations) or bots (routines) some live row belongs to.',
  })
  owners!: string[];

  @ApiProperty({
    enum: TRIGGER_SOURCES,
    isArray: true,
    description: 'The trigger sources some live row uses, in the catalog’s order.',
  })
  sources!: TriggerSource[];
}

/** `GET /automations`: one page of the session automations, oldest first. */
export class AutomationPageResponseDto extends PaginatedResponseDto(
  AutomationResponseDto,
  AutomationListMetaDto,
) {
  @ApiProperty({ type: AutomationStatusCountsDto })
  counts!: AutomationStatusCountsDto;

  @ApiProperty({ type: AutomationFacetsDto })
  facets!: AutomationFacetsDto;
}

/** `GET /automations/routines`: one page of every bot's routines, oldest first. */
export class RoutinePageResponseDto extends PaginatedResponseDto(
  BotRoutineResponseDto,
  AutomationListMetaDto,
) {
  @ApiProperty({ type: AutomationStatusCountsDto })
  counts!: AutomationStatusCountsDto;

  @ApiProperty({ type: AutomationFacetsDto })
  facets!: AutomationFacetsDto;
}

/** `GET /bots/{id}/routines`: one page of a bot's routines, oldest first. */
export class BotRoutinePageResponseDto extends PaginatedResponseDto(
  BotRoutineResponseDto,
  AutomationListMetaDto,
) {}

/** `GET /automation-runs`: one page of runs, newest first. */
export class AutomationRunPageResponseDto extends PaginatedResponseDto(
  AutomationRunResponseDto,
  AutomationListMetaDto,
) {
  @ApiProperty({
    type: RunStatusCountsResponseDto,
    description: 'Per status tab, under the same facets but not the status filter.',
  })
  counts!: RunStatusCountsResponseDto;
}
