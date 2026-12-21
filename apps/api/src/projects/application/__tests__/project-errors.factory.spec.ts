import { AppError } from '@oppenheimer/backend-core';
import { describe, expect, it } from 'vitest';
import { expectProjectError, problemOf } from '../../__tests__/project-errors.spec-support';
import { ProjectErrors } from '../../domain/projects.errors';
import * as factory from '../project-errors.factory';
import { ProjectHasOpenSessionsError, ProjectNotFoundError } from '../project-errors.factory';

/**
 * The named project errors are `AppError`s of their `ProjectErrors` entry and nothing
 * more: the catalog stays the one definition of each code. Only the create and archive
 * slices construct them, which their handler specs prove path by path; every other
 * path raises the same codes as a plain `AppError`, so this also proves the two are
 * told apart by code and read the same by a client.
 */

const NAMED = Object.entries(factory).filter(([name]) => /^Project\w+Error$/.test(name));
const ENTRIES = Object.values(ProjectErrors);

describe('the named project errors', () => {
  it('are found, so the checks below cannot pass by matching nothing', () => {
    expect(NAMED.length).toBeGreaterThanOrEqual(6);
  });

  // HttpException copies the constructor's name onto the error, and every class is
  // built by the same expression: without its own name each would log as the same one.
  it.each(NAMED)('%s carries the name it is exported under', (exportName, Named) => {
    expect(Named.name).toBe(exportName);
    expect(new Named().name).toBe(exportName);
  });

  it.each(NAMED)(
    '%s raises exactly one catalog entry, with everything it is given',
    (_name, Named) => {
      const plain = new Named();
      const definition = ENTRIES.find((entry) => entry.code === plain.code);
      if (!definition) throw new Error(`${plain.code} is not a ProjectErrors entry`);
      const cause = new Error('underneath');
      const options = { detail: 'this time', extensions: { projectId: 'project-1' }, cause };

      expectProjectError(new Named(options), Named, definition, options);
    },
  );

  it('gives each class its own code, and catches only its own', () => {
    const codes = NAMED.map(([, Named]) => new Named().code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(new ProjectNotFoundError()).not.toBeInstanceOf(ProjectHasOpenSessionsError);
  });

  // The problem document clients already read, written out once so a change to
  // how the class is built cannot move it unnoticed.
  it('renders the problem document a client already reads', () => {
    const error = new ProjectNotFoundError({ detail: 'No project with id project-1' });

    expect(error).toBeInstanceOf(AppError);
    expect(problemOf(error)).toMatchObject({
      type: 'https://oppenheimer.dev/errors#projects_001',
      title: 'Project not found',
      status: 404,
      detail: 'No project with id project-1',
      instance: '/api/v1/projects',
      code: 'PROJECTS_001',
    });
  });

  // Restore, update, the lookups and the sessions, pull-request and bot modules still
  // raise these codes as a plain `AppError`: a class check misses them, the code does not,
  // and a client cannot tell which of the two raised the problem it reads.
  it('leaves a plain AppError of the same entry, as unconverted paths raise it, matched by code alone', () => {
    const options = { detail: 'No project with id project-1' };
    const plain = new AppError(ProjectErrors.NOT_FOUND, options);
    const named = new ProjectNotFoundError(options);

    expect(plain).not.toBeInstanceOf(ProjectNotFoundError);
    expect(plain.code).toBe(named.code);
    expect(plain.getStatus()).toBe(named.getStatus());
    expect(problemOf(plain)).toEqual(problemOf(named));
  });
});
