'use client';

export const subscriptionsKeys = {
  all: ['subscriptions'] as const,
  list: () => [...subscriptionsKeys.all, 'list'] as const,
};
