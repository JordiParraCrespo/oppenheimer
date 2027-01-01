import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './misdescribed-answer.mjs';

const answering = (decorators, returns = 'Promise<void>') =>
  linesIn(
    practice,
    'apps/api/src/admin/queries/find-users/find-users.http.controller.ts',
    `class FindUsersHttpController {
  ${decorators}
  async find(): ${returns} {}
}`,
  );

test('a route that describes another status than it sends is a hit', () => {
  assert.deepEqual(answering('@Post() @ApiResponse({ status: 200 })'), [3]);
  assert.deepEqual(answering('@Post() @ApiOkResponse()'), [3]);
  assert.deepEqual(answering('@Delete() @ApiNoContentResponse()'), [3]);
  assert.deepEqual(answering('@Get() @HttpCode(204) @ApiResponse({ status: 200 })'), [3]);
  const accepted = '@Post() @HttpCode(HttpStatus.ACCEPTED)';
  assert.deepEqual(answering(`${accepted} @ApiResponse({ status: HttpStatus.CREATED })`), [3]);
  assert.deepEqual(answering(`${accepted} @ApiResponse({ status: 202 })`), []);
});

test('a status that is sent, or that cannot be read, is left alone', () => {
  assert.deepEqual(answering('@Post() @ApiCreatedResponse()'), []);
  assert.deepEqual(answering('@Delete() @HttpCode(204) @ApiNoContentResponse()'), []);
  const either = '@ApiResponse({ status: 200 }) @ApiResponse({ status: 204 })';
  assert.deepEqual(answering(`@Get() ${either}`), []);
  assert.deepEqual(answering('@Get() @ApiResponse({ status: 302 })'), []);
  assert.deepEqual(answering('@Post() @HttpCode(SENT) @ApiResponse({ status: 200 })'), []);
});

test('a route that answers with a class and describes none, or another, is a hit', () => {
  const said = (options, returns) =>
    answering(`@Get() @ApiResponse({ status: 200${options} })`, returns);
  assert.deepEqual(said('', 'Promise<UserResponseDto>'), [3]);
  assert.deepEqual(said('', 'Promise<AutomationLimits>'), [3]);
  assert.deepEqual(said(', type: TaskResponseDto', 'Promise<UserResponseDto>'), [3]);
  assert.deepEqual(said(', type: TaskResponseDto', 'Promise<UserResponseDto | null>'), [3]);
  assert.deepEqual(said(', type: UserResponseDto', 'Promise<UserResponseDto[]>'), [3]);
  assert.deepEqual(said(', type: RegionResponseDto', 'Promise<HostRegion[]>'), [3]);
  assert.deepEqual(said(', type: [RegionResponseDto]', 'Promise<HostRegion>'), [3]);
  assert.deepEqual(said(', type: UserResponseDto', 'Promise<UserResponseDto | null>'), []);
  assert.deepEqual(said(', type: [UserResponseDto]', 'Promise<UserResponseDto[]>'), []);
  const list = ', type: UserResponseDto, isArray: true';
  assert.deepEqual(said(list, 'Promise<UserResponseDto[]>'), []);
});

test('an answer that no class describes, or one of the same fields does, is left alone', () => {
  const said = (options, returns) =>
    answering(`@Get() @ApiResponse({ status: 200${options} })`, returns);
  assert.deepEqual(said(", description: 'The bytes'", 'Promise<StreamableFile>'), []);
  assert.deepEqual(said('', 'Promise<Observable<MessageEvent>>'), []);
  assert.deepEqual(said(", schema: { type: 'object' }", 'Promise<UserResponseDto>'), []);
  assert.deepEqual(said(", content: { 'text/csv': {} }", 'Promise<UserResponseDto>'), []);
  assert.deepEqual(said(', type: LimitsResponseDto', 'Promise<AutomationLimits>'), []);
  assert.deepEqual(said(', type: [RegionResponseDto]', 'Promise<HostRegion[]>'), []);
  const queued = ', type: UserResponseDto }) @ApiResponse({ status: 202, type: JobResponseDto';
  assert.deepEqual(said(queued, 'Promise<UserResponseDto>'), []);
});
