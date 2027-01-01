import { describe, expect, it } from 'vitest';
import { ExternalEventSourceRegistry } from '../application/external-event-source.registry';
import { externalEventSourceFake } from './inbound-events-ports.spec-support';

describe('ExternalEventSourceRegistry', () => {
  it('finds a contributed source by its id', () => {
    const registry = new ExternalEventSourceRegistry();
    const github = externalEventSourceFake({ id: 'github' });
    registry.registerAll([github]);
    expect(registry.find('github')).toBe(github);
    expect(registry.find('slack')).toBeUndefined();
  });

  it('refuses a second adapter for the same source at boot', () => {
    const registry = new ExternalEventSourceRegistry();
    registry.registerAll([externalEventSourceFake({ id: 'github' })]);
    expect(() => registry.registerAll([externalEventSourceFake({ id: 'github' })])).toThrow(
      /Two adapters/,
    );
  });
});
