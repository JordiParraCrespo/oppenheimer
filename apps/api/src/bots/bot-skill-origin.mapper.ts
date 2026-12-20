import { Injectable } from '@nestjs/common';
import type { BotSkillScanVerdict, BotSkillTrust } from '@oppenheimer/shared';
import type { ReadSkill } from './application/skill-install.resolver';
import { BotSkillOriginOrmEntity } from './database/bot-skill-origin.orm-entity';
import type { InstalledSkillOrigin, SkillOriginLocator } from './domain/installed-skill.types';
import { BotSkillInstallPreviewResponseDto } from './dtos/bot-skill-install-preview.response.dto';
import { BotSkillOriginResponseDto } from './dtos/bot-skill-origin.response.dto';

const TRUSTS: readonly BotSkillTrust[] = ['trusted', 'community'];
const VERDICTS: readonly BotSkillScanVerdict[] = ['safe', 'caution', 'dangerous'];

/** A locator's kind-specific columns, every one present and null where its kind has none. */
type LocatorColumns = Pick<
  BotSkillOriginOrmEntity,
  'foundVia' | 'sourceUrl' | 'repository' | 'path' | 'ref' | 'package' | 'version' | 'fileName'
>;

/**
 * The one reader of `bot_skill_origin`'s kind-specific columns: they become
 * a typed locator here, and nothing past this mapper sees a null or the kind
 * string. `columnsOf` and `locatorOf` are each other's inverse and the only
 * place a kind's shape is spelled; the table's CHECK holds the same shapes.
 */
@Injectable()
export class BotSkillOriginMapper {
  toPersistence(
    organizationId: string,
    skillId: string,
    origin: InstalledSkillOrigin,
  ): BotSkillOriginOrmEntity {
    const record = Object.assign(new BotSkillOriginOrmEntity(), columnsOf(origin.locator));
    record.organizationId = organizationId;
    record.skillId = skillId;
    record.kind = origin.locator.kind;
    record.revision = origin.locator.revision;
    record.contentHash = origin.contentHash;
    record.trust = origin.trust;
    record.verdict = origin.verdict;
    record.findings = origin.findings;
    record.installedById = origin.installedById;
    record.acceptedById = origin.acceptedById;
    record.checkedAt = origin.checkedAt;
    record.latestRevision = origin.latestRevision;
    return record;
  }

  toDomain(record: BotSkillOriginOrmEntity): InstalledSkillOrigin {
    return {
      locator: locatorOf(record),
      contentHash: record.contentHash,
      trust: TRUSTS.find((trust) => trust === record.trust) ?? 'community',
      verdict: VERDICTS.find((verdict) => verdict === record.verdict) ?? 'dangerous',
      findings: Array.isArray(record.findings) ? record.findings : [],
      installedById: record.installedById,
      acceptedById: record.acceptedById,
      installedAt: record.createdAt,
      updatedAt: record.updatedAt,
      checkedAt: record.checkedAt,
      latestRevision: record.latestRevision,
    };
  }

  toResponse(origin: InstalledSkillOrigin): BotSkillOriginResponseDto {
    const dto = Object.assign(new BotSkillOriginResponseDto(), columnsOf(origin.locator));
    dto.kind = origin.locator.kind;
    dto.revision = origin.locator.revision;
    dto.trust = origin.trust;
    dto.verdict = origin.verdict;
    dto.findings = origin.findings;
    dto.acceptedFindings = origin.acceptedById !== null;
    dto.installedAt = origin.installedAt.toISOString();
    dto.checkedAt = origin.checkedAt?.toISOString() ?? null;
    return dto;
  }

  toPreviewResponse(read: ReadSkill): BotSkillInstallPreviewResponseDto {
    const dto = new BotSkillInstallPreviewResponseDto();
    const { package: pkg, locator } = read;
    const columns = columnsOf(locator);
    dto.name = pkg.name;
    dto.description = pkg.description;
    dto.body = pkg.body;
    dto.userInvocable = pkg.userInvocable;
    dto.modelInvocable = pkg.modelInvocable;
    dto.files = pkg.files.map((file) => ({ path: file.path, size: file.size }));
    dto.kind = locator.kind;
    dto.revision = locator.revision;
    dto.repository = columns.repository;
    dto.path = columns.path;
    dto.trust = read.trust;
    dto.verdict = read.verdict;
    dto.findings = read.findings;
    dto.needsAcceptance = read.needsAcceptance;
    return dto;
  }
}

/** The columns a locator fills, the rest null: what the CHECK allows for its kind. */
function columnsOf(locator: SkillOriginLocator): LocatorColumns {
  const none: LocatorColumns = {
    foundVia: null,
    sourceUrl: null,
    repository: null,
    path: null,
    ref: null,
    package: null,
    version: null,
    fileName: null,
  };
  switch (locator.kind) {
    case 'github':
      return {
        ...none,
        repository: locator.repository,
        path: locator.path,
        ref: locator.ref,
        sourceUrl: locator.sourceUrl,
        foundVia: locator.foundVia,
      };
    case 'clawhub':
      return {
        ...none,
        package: locator.package,
        version: locator.version,
        sourceUrl: locator.sourceUrl,
      };
    case 'upload':
      return { ...none, fileName: locator.fileName };
  }
}

/** `columnsOf`'s inverse, for a row the CHECK let through; an upload when nothing else fits. */
function locatorOf(record: BotSkillOriginOrmEntity): SkillOriginLocator {
  if (record.kind === 'github' && record.repository !== null && record.sourceUrl !== null) {
    return {
      kind: 'github',
      repository: record.repository,
      path: record.path ?? '',
      ref: record.ref,
      sourceUrl: record.sourceUrl,
      foundVia: record.foundVia === 'skills.sh' ? 'skills.sh' : null,
      revision: record.revision,
    };
  }
  if (record.kind === 'clawhub' && record.package !== null && record.sourceUrl !== null) {
    return {
      kind: 'clawhub',
      package: record.package,
      version: record.version ?? '',
      sourceUrl: record.sourceUrl,
      revision: record.revision,
    };
  }
  return { kind: 'upload', fileName: record.fileName ?? '', revision: record.revision };
}
