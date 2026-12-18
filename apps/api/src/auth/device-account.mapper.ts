import type { DeviceAccount } from '@oppenheimer/shared';

export interface DeviceAccountSource {
  user: { id: string; name: string; email: string; image: string | null };
  workspace: { name: string; slug: string } | null;
  isDefault: boolean;
  expired: boolean;
}

/** One account on the device, as the façade answers it: never its session token. */
export class DeviceAccountMapper {
  static toResponse(source: DeviceAccountSource): DeviceAccount {
    return {
      userId: source.user.id,
      name: source.user.name,
      email: source.user.email,
      image: source.user.image,
      workspace: source.workspace,
      isDefault: source.isDefault,
      sessionExpired: source.expired,
    };
  }

  static toWorkspace(row: unknown): { name: string; slug: string } | null {
    if (!row || typeof row !== 'object') return null;
    const { name, slug } = row as Record<string, unknown>;
    return typeof name === 'string' && typeof slug === 'string' ? { name, slug } : null;
  }
}
