import { vi } from 'vitest';
import { fakeOf, type PortFake } from '../../../../__tests__/port-fake.spec-support';
import type { HostBrowserPort } from '../application/host-browser.port';
import type { HostComputerPort } from '../application/host-computer.port';
import type { HostExecPort } from '../application/host-exec.port';
import type { HostFoldersPort } from '../application/host-folders.port';

/**
 * The host-access module's ports as typed fakes: fresh per call, every method listed,
 * and a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export type HostBrowserFake = PortFake<HostBrowserPort>;

export function hostBrowserFake(answers: Partial<HostBrowserPort> = {}): HostBrowserFake {
  const fake = fakeOf<HostBrowserPort>('HostBrowserPort');
  return fake.track({
    act: vi.fn(answers.act ?? fake.unexpected('act')),
  });
}

export type HostComputerFake = PortFake<HostComputerPort>;

export function hostComputerFake(answers: Partial<HostComputerPort> = {}): HostComputerFake {
  const fake = fakeOf<HostComputerPort>('HostComputerPort');
  return fake.track({
    act: vi.fn(answers.act ?? fake.unexpected('act')),
  });
}

export type HostExecFake = PortFake<HostExecPort>;

export function hostExecFake(answers: Partial<HostExecPort> = {}): HostExecFake {
  const fake = fakeOf<HostExecPort>('HostExecPort');
  return fake.track({
    run: vi.fn(answers.run ?? fake.unexpected('run')),
  });
}

export type HostFoldersFake = PortFake<HostFoldersPort>;

export function hostFoldersFake(answers: Partial<HostFoldersPort> = {}): HostFoldersFake {
  const fake = fakeOf<HostFoldersPort>('HostFoldersPort');
  return fake.track({
    list: vi.fn(answers.list ?? fake.unexpected('list')),
    find: vi.fn(answers.find ?? fake.unexpected('find')),
  });
}
