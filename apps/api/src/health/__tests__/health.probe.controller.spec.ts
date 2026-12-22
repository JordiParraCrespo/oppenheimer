/**
 * What the probes answer over HTTP: liveness consults nothing, readiness maps
 * an unavailable dependency to 503 with the same body, and capabilities serve
 * `hosts` from the resolution the boot log prints. How readiness decides is
 * `readiness.indicator.spec.ts`.
 */
import { ConfigService } from '@nestjs/config';
import { CapabilitiesService } from '@oppenheimer/backend-core';
import { describe, expect, it, vi } from 'vitest';
import { dataSourceFake } from '../../__tests__/nest-fakes.spec-support';
import { redisFake } from '../../__tests__/store-fakes.spec-support';
import { resolveCapabilities } from '../../capabilities/capabilities.module';
import { RedisHealthIndicator } from '../infrastructure/redis-health.adapter';
import { HealthProbeController } from '../probes/health.probe.controller';
import { ReadinessIndicator } from '../probes/readiness.indicator';
import { expressResponse } from './express-response.spec-support';

/** The real indicator over stores that hold no connection and throw when asked. */
function indicatorOverNoStores() {
  return new ReadinessIndicator(
    dataSourceFake(),
    new RedisHealthIndicator(redisFake()),
    new ConfigService({}),
  );
}

function controller(status: 'ok' | 'error') {
  const readiness = indicatorOverNoStores();
  vi.spyOn(readiness, 'check').mockResolvedValue({
    status,
    checks: { database: { status }, redis: { status: 'ok' } },
  });
  const config = new ConfigService({});
  const capabilities = new CapabilitiesService(resolveCapabilities(config));
  return { readiness, probes: new HealthProbeController(readiness, capabilities, config) };
}

describe('the probes', () => {
  it('answers liveness without checking any dependency', () => {
    const { probes, readiness } = controller('error');

    expect(probes.check()).toEqual({ status: 'ok' });
    expect(readiness.check).not.toHaveBeenCalled();
  });

  it('serves 503 when a dependency is unavailable, and leaves 200 alone otherwise', async () => {
    const down = controller('error');
    const res = expressResponse();
    vi.spyOn(res, 'status');
    await expect(down.probes.readiness(res)).resolves.toMatchObject({ status: 'error' });
    expect(res.status).toHaveBeenCalledWith(503);

    const ok = controller('ok');
    const okRes = expressResponse();
    vi.spyOn(okRes, 'status');
    await ok.probes.readiness(okRes);
    expect(okRes.status).not.toHaveBeenCalled();
  });
});

/**
 * `GET /health/capabilities` serves `hosts` from the resolution the boot log
 * prints, so the console and the log never disagree on whether this server
 * can pair, and server-internal capabilities stay off the public probe.
 */
const RUNNER_RELEASES = {
  'hosts.installUrl': 'https://releases.example.com/install.sh',
  'hosts.releaseBaseUrl': 'https://releases.example.com',
  'hosts.signingKeyFingerprint': 'f'.repeat(64),
};

function controllerWith(given: Record<string, unknown>) {
  const config = new ConfigService({ 'sessions.unattendedAfterMinutes': 10, ...given });
  const capabilities = new CapabilitiesService(resolveCapabilities(config));
  return {
    controller: new HealthProbeController(indicatorOverNoStores(), capabilities, config),
    capabilities,
  };
}

describe('GET /health/capabilities', () => {
  it('reports hosts on when the runner release settings are configured', () => {
    const { controller, capabilities } = controllerWith(RUNNER_RELEASES);

    expect(controller.deploymentCapabilities().hosts).toBe(true);
    expect(capabilities.describe()).toContain('hosts=on');
  });

  it('reports hosts off, as the boot log does, when they are not', () => {
    const { controller, capabilities } = controllerWith({
      ...RUNNER_RELEASES,
      'hosts.installUrl': undefined,
    });

    expect(controller.deploymentCapabilities().hosts).toBe(false);
    expect(capabilities.describe()).toContain('hosts=off');
  });

  // Regression: the console said "10 min" whatever SESSION_UNATTENDED_AFTER_MINUTES was set to.
  it('serves the configured unattended threshold, so the console says the number in use', () => {
    const { controller } = controllerWith({
      ...RUNNER_RELEASES,
      'sessions.unattendedAfterMinutes': 25,
    });

    expect(controller.deploymentCapabilities().session_unattended_after_minutes).toBe(25);
  });

  it('still keeps server-internal capabilities off the wire', () => {
    const { controller } = controllerWith({
      ...RUNNER_RELEASES,
      'storage.provider': 's3',
      'storage.s3AccessKeyId': 'key',
      'storage.s3SecretAccessKey': 'secret',
    });

    const wire = controller.deploymentCapabilities();
    expect(wire).not.toHaveProperty('s3_storage');
    expect(wire).not.toHaveProperty('email_delivery');
  });
});
