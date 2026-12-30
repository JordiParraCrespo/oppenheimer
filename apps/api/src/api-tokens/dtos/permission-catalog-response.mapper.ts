import { PERMISSION_GROUPS, type Scope } from '@oppenheimer/shared';
import type {
  PermissionCatalogResponseDto,
  ScopeLevelDto,
} from './permission-catalog.response.dto';

type PermissionLevel = (typeof PERMISSION_GROUPS)[number]['levels']['read'];

const levelOf = (level: PermissionLevel): ScopeLevelDto => ({
  ...level,
  policies: [...level.policies],
});

export class PermissionCatalogResponseMapper {
  static toResponse(grantable: Scope[]): PermissionCatalogResponseDto {
    const groups = PERMISSION_GROUPS.map((group) => ({
      ...group,
      levels: { read: levelOf(group.levels.read), write: levelOf(group.levels.write) },
    }));
    return { groups, grantable };
  }
}
