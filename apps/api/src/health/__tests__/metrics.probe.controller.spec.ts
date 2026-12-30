/**
 * The scrape's gate: it exists only for the holder of `METRICS_TOKEN`, every
 * refusal looks like an unknown path, and a refusal is logged without the
 * secret that was presented.
 */
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import {
  createMetricsProvider,
  METRICS_REGISTRY,
  MetricsModule,
  type Registry,
} from '@oppenheimer/backend-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MetricsProbeController, presentsToken } from '../probes/metrics.probe.controller';
import { expressResponse } from './express-response.spec-support';

const REQUESTS = 'http_requests_total';
const TOKEN = 'a'.repeat(40);
const basic = (user: string, password: string) =>
  `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;

async function controller(token: string | undefined) {
  const metrics = await Test.createTestingModule({
    imports: [MetricsModule.forRoot({ defaultMetrics: false })],
    providers: createMetricsProvider({
      [REQUESTS]: { type: 'counter', help: 'Requests served' },
    }),
  }).compile();
  const config = new ConfigService({ health: { metricsToken: token } });
  return new MetricsProbeController(metrics.get<Registry>(METRICS_REGISTRY), config);
}

describe('the metrics scrape', () => {
  const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  beforeEach(() => warn.mockClear());

  it('does not exist on a deployment without METRICS_TOKEN', async () => {
    await expect(
      (await controller(undefined)).scrape(basic('prometheus', TOKEN), expressResponse()),
    ).rejects.toMatchObject({ httpStatus: 404 });
  });

  it.each([
    ['no credential', undefined],
    ['the wrong password', basic('prometheus', 'b'.repeat(40))],
    ['the token as a bearer', `Bearer ${TOKEN}`],
    ['a header with no password', `Basic ${Buffer.from('prometheus').toString('base64')}`],
  ])('answers the same 404 to %s', async (_label, authorization) => {
    await expect(
      (await controller(TOKEN)).scrape(authorization, expressResponse()),
    ).rejects.toMatchObject({ httpStatus: 404 });
    // the operator learns a scrape was refused; the presented value is not logged
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warn.mock.calls)).not.toContain('b'.repeat(40));
  });

  it('renders the registry for the token, with its content type', async () => {
    const res = expressResponse();
    vi.spyOn(res, 'setHeader');
    const body = await (await controller(TOKEN)).scrape(basic('anyone', TOKEN), res);

    expect(res.setHeader).toHaveBeenCalledWith(
      'Content-Type',
      expect.stringContaining('text/plain'),
    );
    expect(body).toContain('http_requests_total');
  });

  it('accepts a password that itself contains a colon', () => {
    expect(presentsToken(basic('p', `${TOKEN}:x`), `${TOKEN}:x`)).toBe(true);
  });
});
