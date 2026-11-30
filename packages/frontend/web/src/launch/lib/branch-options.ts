import type { ChipSelectOption } from '@oppenheimer/design-system-web';

/** A repository's branches as the branch chip's rows, its default branch marked. */
export function toBranchOptions(
  branches: readonly { name: string; isDefault: boolean }[],
  labels: { default: string },
): ChipSelectOption[] {
  return branches.map((branch) => ({
    value: branch.name,
    label: branch.name,
    description: branch.isDefault ? labels.default : undefined,
  }));
}
