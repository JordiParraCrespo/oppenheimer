import { systemClock } from '@oppenheimer/backend-core';
import '@oppenheimer/env/load';
import { OutboxService } from '@oppenheimer/backend-ddd';
import { ROLES, type Role } from '@oppenheimer/shared';
import { DataSource } from 'typeorm';
import { SessionSelectionRepository } from '../auth/database/session-selection.repository';
import { auth, closeAuthConnections } from '../auth/infrastructure/better-auth.config';
import { BetterAuthSessionCacheAdapter } from '../auth/infrastructure/better-auth-session-cache.adapter';
import { cliDataSourceOptions } from '../config/cli-data-source';
import { ProvisionPersonalWorkspaceCommand } from '../organizations/commands/provision-personal-workspace/provision-personal-workspace.command';
import { ProvisionPersonalWorkspaceCommandHandler } from '../organizations/commands/provision-personal-workspace/provision-personal-workspace.command-handler';
import { PersonalWorkspaceRepository } from '../organizations/database/personal-workspace.repository';
import { AssignDefaultRoleCommand } from '../roles/commands/assign-default-role/assign-default-role.command';
import { AssignDefaultRoleCommandHandler } from '../roles/commands/assign-default-role/assign-default-role.command-handler';
import { RoleOrmEntity } from '../roles/database/role.orm-entity';
import { RoleRepository } from '../roles/database/role.repository';
import { RoleMapper } from '../roles/database/roles.mapper';
import { UserRoleOrmEntity } from '../roles/database/user-role.orm-entity';
import { UserRoleRepository } from '../roles/database/user-role.repository';
import { UserOrmEntity } from '../users/database/user.orm-entity';

const dataSource = new DataSource(cliDataSourceOptions);

interface SeedUser {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  role: Role;
}

/**
 * Seed passwords are development conveniences. They can be overridden per role
 * from the environment so a non-throwaway database is never seeded with the
 * published defaults; production seeding is refused outright (see `seed()`).
 */
const seedPassword = (envVar: string, fallback: string): string =>
  process.env[envVar]?.trim() || fallback;

const seedUsers: SeedUser[] = [
  {
    email: 'superadmin@oppenheimer.dev',
    password: seedPassword('SEED_SUPERADMIN_PASSWORD', 'superadmin123456'),
    firstName: 'Super',
    lastName: 'Admin',
    role: ROLES.SUPERADMIN,
  },
  {
    email: 'admin@oppenheimer.dev',
    password: seedPassword('SEED_ADMIN_PASSWORD', 'admin123456'),
    firstName: 'Admin',
    lastName: 'User',
    role: ROLES.ADMIN,
  },
  {
    email: 'user@oppenheimer.dev',
    password: seedPassword('SEED_USER_PASSWORD', 'user123456'),
    firstName: 'Test',
    lastName: 'User',
    role: ROLES.USER,
  },
];

// The published defaults. In production they are treated as "no password set".
const DEFAULT_SEED_PASSWORDS = new Set(['superadmin123456', 'admin123456', 'user123456']);
const MIN_PRODUCTION_SEED_PASSWORD_LENGTH = 12;

async function seed() {
  // The published default passwords would be an instant account takeover.
  if (process.env.NODE_ENV === 'production') {
    if (process.env.ALLOW_PRODUCTION_SEED !== 'true') {
      // allow(plain-error): a script, and whoever runs it at a terminal reads the message
      throw new Error(
        'Refusing to seed with NODE_ENV=production. This seed creates well-known ' +
          'admin accounts and is intended for development only. If you really mean ' +
          'to, set strong SEED_SUPERADMIN_PASSWORD / SEED_ADMIN_PASSWORD / ' +
          'SEED_USER_PASSWORD and ALLOW_PRODUCTION_SEED=true.',
      );
    }
    // The override does not bypass the point of the refusal: every account must
    // carry a real, non-default password, or a known-password superadmin lands
    // in production exactly as if the guard were off.
    for (const seedUser of seedUsers) {
      if (
        DEFAULT_SEED_PASSWORDS.has(seedUser.password) ||
        seedUser.password.length < MIN_PRODUCTION_SEED_PASSWORD_LENGTH
      ) {
        // allow(plain-error): a script, and whoever runs it at a terminal reads the message
        throw new Error(
          `Refusing to seed ${seedUser.email} in production with a missing, default, or weak ` +
            `password. Set a strong SEED_${seedUser.role.toUpperCase()}_PASSWORD ` +
            `(at least ${MIN_PRODUCTION_SEED_PASSWORD_LENGTH} characters) before enabling ` +
            'ALLOW_PRODUCTION_SEED.',
        );
      }
    }
  }

  await dataSource.initialize();
  const userRepo = dataSource.getRepository(UserOrmEntity);
  const roleRepo = dataSource.getRepository(RoleOrmEntity);
  const userRoleRepo = dataSource.getRepository(UserRoleOrmEntity);

  // The use cases sign-up owes a new account, hand-wired: the seed is a standalone
  // script with its own DataSource, and booting the application for three rows would
  // drag in Redis, the queues and the outbox relay. Constructing the handlers keeps one
  // implementation of "the default role" and "a personal workspace". The sign-up hook
  // finds no command bus outside the API and does nothing, so the script calls the
  // handlers itself.
  const roleMapper = new RoleMapper();
  const roleRepository = new RoleRepository(roleRepo, roleMapper, new OutboxService(dataSource));
  const userRoleRepository = new UserRoleRepository(userRoleRepo, roleRepo, roleMapper);
  const assignDefaultRole = new AssignDefaultRoleCommandHandler(roleRepository, userRoleRepository);
  const provisionPersonalWorkspace = new ProvisionPersonalWorkspaceCommandHandler(
    new PersonalWorkspaceRepository(
      new OutboxService(dataSource),
      userRoleRepository,
      new SessionSelectionRepository(),
    ),
    roleRepository,
    new BetterAuthSessionCacheAdapter(systemClock),
  );

  for (const seedUser of seedUsers) {
    const existing = await userRepo.findOneBy({ email: seedUser.email });
    if (existing) continue;

    // Create the user (and its credential account) through Better Auth so the
    // password is hashed with the same algorithm used at login.
    await auth.api.signUpEmail({
      body: {
        email: seedUser.email,
        password: seedUser.password,
        name: `${seedUser.firstName} ${seedUser.lastName}`,
        firstName: seedUser.firstName,
        lastName: seedUser.lastName,
      },
    });

    // Neither `role` nor `emailVerified` is settable on sign-up.
    await userRepo.update({ email: seedUser.email }, { role: seedUser.role, emailVerified: true });

    // Only the elevation is written here: the default `user` grant every
    // account gets belongs to `AssignDefaultRoleCommandHandler`, which the loop
    // below runs for all of them.
    const user = await userRepo.findOneBy({ email: seedUser.email });
    const role = await roleRepo.findOneBy({ name: seedUser.role });
    if (user && role && seedUser.role !== ROLES.USER) {
      await userRoleRepository.assignRoleToUser(user.id, role.id, null);
    }

    console.log(`Created ${seedUser.role} user: ${seedUser.email}`);
  }

  // For every seed account, not only the ones just created, so a database
  // seeded before the default role or personal workspace existed is repaired.
  // Both handlers are idempotent.
  for (const seedUser of seedUsers) {
    const user = await userRepo.findOneBy({ email: seedUser.email });
    if (!user) continue;
    await assignDefaultRole.execute(new AssignDefaultRoleCommand({ userId: user.id }));
    const created = await provisionPersonalWorkspace.execute(
      new ProvisionPersonalWorkspaceCommand({
        userId: user.id,
        email: user.email,
        name: user.name,
      }),
    );
    if (created) console.log(`Created personal workspace for ${seedUser.email}`);
  }

  console.log('Seeding complete.');
  await dataSource.destroy();
  // Close what importing `auth` opened, or this script hangs here with its work
  // already done.
  await closeAuthConnections();
}

seed().catch((err) => {
  console.error('Seeding failed:', err);
  process.exit(1);
});
