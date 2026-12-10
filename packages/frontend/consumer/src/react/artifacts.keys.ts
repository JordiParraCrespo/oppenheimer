'use client';

/** Query key factory for Artifacts: the list, and each page under it. */
export const artifactsKeys = {
  all: ['artifacts'] as const,
  list: () => [...artifactsKeys.all, 'list'] as const,
  details: () => [...artifactsKeys.all, 'detail'] as const,
  detail: (id: string) => [...artifactsKeys.details(), id] as const,
  shared: (slug: string) => [...artifactsKeys.all, 'shared', slug] as const,
};
