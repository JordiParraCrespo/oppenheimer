import { AppError } from '@oppenheimer/frontend-core';
import type { TFunction } from 'i18next';
import { describe, expect, it } from 'vitest';
import { projectTitle } from '../screens/project/lib/project-title';

const t = ((key: string) => key) as unknown as TFunction;
const failed = (error: Error) => ({ error, isError: true });

/** A read that failed is said in the title, never drawn as still loading. */
describe('projectTitle', () => {
  it('names the project, Unassigned under its translated name', () => {
    const read = { error: null, isError: false };
    expect(projectTitle({ ...read, data: { name: 'Web', isUnassigned: false } }, t)).toBe('Web');
    expect(projectTitle({ ...read, data: { name: 'x', isUnassigned: true } }, t)).toBe(
      'projects.unassigned',
    );
  });

  it('tells loading, failed and gone apart', () => {
    expect(projectTitle({ error: null, isError: false }, t)).toBe('…');
    expect(projectTitle(failed(new Error('network down')), t)).toBe('common.projectPicker.unread');
    const gone = Object.assign(Object.create(AppError.prototype), { status: 404 }) as AppError;
    expect(projectTitle(failed(gone), t)).toBe('');
  });
});
