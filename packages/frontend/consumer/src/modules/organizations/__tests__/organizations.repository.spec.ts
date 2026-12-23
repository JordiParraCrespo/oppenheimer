import { AppError } from '@oppenheimer/frontend-core/kernel';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OrganizationsErrors } from '../organizations.errors';

/**
 * The organizations repository shapes the personal workspace, and one of its
 * decisions is load-bearing rather than incidental: an absent body is a
 * *failed read*, never an empty collection. Returning `[]` renders "no
 * workspace" over a request that never succeeded, which sends the reader to
 * onboarding for a network blip.
 */

const organizations = vi.hoisted(() => ({
  listOrganizationsPage: vi.fn(),
  createOrganization: vi.fn(),
  updateOrganization: vi.fn(),
}));

vi.mock('@oppenheimer/api-client', () => ({ heyApiSdk: organizations }));

/** A generated SDK call's result: the body, and no error. */
function ok(data: unknown) {
  return { data, error: undefined, response: new Response(null, { status: 200 }) };
}

/** One page of the reader's organizations. */
function page(data: unknown[], meta: { nextCursor?: string; activeOrganizationId?: string } = {}) {
  return ok({ data, meta: { limit: 100, nextCursor: null, activeOrganizationId: null, ...meta } });
}

const { OrganizationsRepository } = await import('../organizations.repository');

/** A response as the API actually sends it: dates are ISO strings. */
function organizationDto(overrides: Record<string, unknown> = {}) {
  return {
    id: 'org-acme',
    name: 'Acme',
    slug: 'acme',
    logo: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('OrganizationsRepository', () => {
  let repository: InstanceType<typeof OrganizationsRepository>;

  beforeEach(() => {
    vi.clearAllMocks();
    repository = new OrganizationsRepository();
  });

  describe('findAll', () => {
    it('maps the response into entities, parsing the dates', async () => {
      organizations.listOrganizationsPage.mockResolvedValue(page([organizationDto()]));

      const [organization] = await repository.findAll();

      expect(organization.id).toBe('org-acme');
      expect(organization.name).toBe('Acme');
      expect(organization.slug).toBe('acme');
      expect(organization.createdAt).toEqual(new Date('2026-01-01T00:00:00.000Z'));
    });

    it('normalises an absent logo to null', async () => {
      organizations.listOrganizationsPage.mockResolvedValue(
        page([organizationDto({ logo: undefined })]),
      );

      expect((await repository.findAll())[0].logo).toBeNull();
    });

    it('returns an empty list for an empty response body', async () => {
      // `[]` from the server genuinely is no organizations, and must not be
      // confused with the failure below.
      organizations.listOrganizationsPage.mockResolvedValue(page([]));

      await expect(repository.findAll()).resolves.toEqual([]);
    });

    // The console opens the first one as the workspace the reader is in, and
    // the API pages them oldest first.
    it('puts the active organization first, from whichever page it is on', async () => {
      organizations.listOrganizationsPage.mockImplementation(async ({ query }) =>
        query.cursor
          ? page([organizationDto({ id: 'org-active' })], { activeOrganizationId: 'org-active' })
          : page([organizationDto({ id: 'org-old' }), organizationDto({ id: 'org-new' })], {
              nextCursor: 'next',
              activeOrganizationId: 'org-active',
            }),
      );

      expect((await repository.findAll()).map(({ id }) => id)).toEqual([
        'org-active',
        'org-old',
        'org-new',
      ]);
    });

    it('fails when a later page does, rather than answering the pages before it', async () => {
      organizations.listOrganizationsPage.mockImplementation(async ({ query }) =>
        query.cursor ? ok(undefined) : page([organizationDto()], { nextCursor: 'next' }),
      );

      await expect(repository.findAll()).rejects.toMatchObject({
        code: OrganizationsErrors.FETCH_LIST_FAILED.code,
      });
    });

    it('treats an absent body as a failed read, not an empty collection', async () => {
      organizations.listOrganizationsPage.mockResolvedValue(ok(undefined));

      const error = await repository.findAll().catch((thrown: AppError) => thrown);

      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe(OrganizationsErrors.FETCH_LIST_FAILED.code);
    });
  });

  it('creates an organization and maps the reply into an entity', async () => {
    organizations.createOrganization.mockResolvedValue(
      ok({
        id: 'org-2',
        name: 'Acme',
        slug: 'acme',
        logo: null,
        metadata: null,
        createdAt: '2026-08-01T00:00:00.000Z',
      }),
    );

    const created = await repository.create({ name: 'Acme', slug: 'acme' });

    expect(organizations.createOrganization).toHaveBeenCalledWith({
      body: { name: 'Acme', slug: 'acme' },
    });
    expect(created).toMatchObject({ id: 'org-2', name: 'Acme', slug: 'acme', logo: null });
    expect(created.createdAt).toBeInstanceOf(Date);
  });

  it('treats an absent reply to a create as a failure', async () => {
    organizations.createOrganization.mockResolvedValue(ok(undefined));

    const error = await repository.create({ name: 'Acme' }).catch((e) => e as AppError);

    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).code).toBe(OrganizationsErrors.CREATE_FAILED.code);
  });
});
