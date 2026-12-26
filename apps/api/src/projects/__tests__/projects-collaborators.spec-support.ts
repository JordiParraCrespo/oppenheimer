import { vi } from 'vitest';
import { fakeOf } from '../../__tests__/port-fake.spec-support';
import { repositoryAccessFake } from '../../github/__tests__/github-ports.spec-support';
import { hostAccessFake } from '../../hosts/__tests__/hosts-ports.spec-support';
import { ProjectSettingsResolver } from '../application/project-settings.resolver';

/**
 * The projects module's own collaborators as typed fakes. Each is the real class
 * over throwing dependencies, with every public method replaced by the spec's
 * answer; a method no answer was given for throws (`port-fake.spec-support.ts`).
 */

export function projectSettingsResolverFake(answers: Partial<ProjectSettingsResolver> = {}) {
  const fake = fakeOf<ProjectSettingsResolver>('ProjectSettingsResolver');
  return fake.track(
    Object.assign(new ProjectSettingsResolver(repositoryAccessFake(), hostAccessFake()), {
      repositories: vi.fn(answers.repositories ?? fake.unexpected('repositories')),
      assertUsableHost: vi.fn(answers.assertUsableHost ?? fake.unexpected('assertUsableHost')),
    }),
  );
}
