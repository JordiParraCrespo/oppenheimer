import type { Type } from '@nestjs/common';
import type { ApplicationConfig, HttpAdapterHost } from '@nestjs/core';
import { mountRawBodyParser } from '../../config/raw-body-parser';

/** Slack's event payloads are a few kilobytes; a megabyte is past anything it sends. */
export const SLACK_EVENTS_BODY_LIMIT_BYTES = 1024 * 1024;

/**
 * Reads the events route's body as raw bytes, up to that limit
 * (`mountRawBodyParser`): the signature is an HMAC over exactly what Slack
 * sent, so nothing is parsed before it is checked.
 */
export function mountSlackEventsBodyParser(
  adapterHost: HttpAdapterHost,
  config: ApplicationConfig,
  controller: Type,
  method: string,
): void {
  mountRawBodyParser(adapterHost, config, controller, method, SLACK_EVENTS_BODY_LIMIT_BYTES);
}
