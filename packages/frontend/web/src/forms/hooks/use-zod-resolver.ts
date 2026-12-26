import { zodResolver } from '@hookform/resolvers/zod';
import { createZodErrorMap } from '@oppenheimer/frontend-core/validation';
import type { FieldValues, Resolver } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { ZodType } from 'zod';

/**
 * `zodResolver` wired to the active locale. The schemas in `@oppenheimer/shared` state
 * no messages of their own, so every failure is resolved from its issue code
 * into the user's language.
 *
 * Built on every render, on purpose: React Hook Form reads `resolver` from its
 * options at validation time and needs no stable identity for it, and a
 * resolver is one small closure — a manual `useMemo` here would be the kind
 * the render rules say not to write.
 */
export function useZodResolver<Input extends FieldValues, Output>(
  schema: ZodType<Output, Input>,
): Resolver<Input, unknown, Output> {
  const { t } = useTranslation();
  return zodResolver(schema, { error: createZodErrorMap(t) });
}
