import { Injectable } from '@nestjs/common';
import type { BotSkillScanVerdict, BotSkillTrust } from '@oppenheimer/shared';
import type { ReadSkill } from './application/skill-install.resolver';
import { BotSkillOriginOrmEntity } from './database/bot-skill-origin.orm-entity';
import type { InstalledSkillOrigin, SkillOriginLocator } from './domain/installed-skill.types';
import { BotSkillInstallPreviewResponseDto } from './dtos/bot-skill-install-preview.response.dto';
import { BotSkillOriginResponseDto } from './dtos/bot-skill-origin.response.dto';

const TRUSTS: readonly BotSkillTrust[] = ['trusted', 'community'];
const VERDICTS: readonly BotSkillScanVerdict[] = ['safe', 'caution', 'dangerous'];

/**
 * The one reader of `bot_skill_origin`'s kind-specific columns: they become
 * a typed locator here, and nothing past this mapper sees a null or the kind
 * string. The table's CHECK holds the same shapes in the database.
 */
@Injectable()
export class BotSkillOriginMapper {
  toPersistence(
    organizationId: string,
    skillId: string,
    origin: InstalledSkillOrigin,
  ): BotSkillOriginOrmEntity {
    const record = new BotSkillOriginOrmEntity();
    record.organizationId = organizationId;
    record.skillId = skillId;
    record.foundVia = null;
    record.sourceUrl = null;
    record.repository = null;
    record.path = null;
    record.ref = null;
    record.package = null;
    record.version = null;
    record.fileName = null;
    const { locator } = origin;
    record.kind = locator.kind;
    record.revision = locator.revision;
    if (locator.kind === 'github') {
      record.repository = locator.repository;
      record.path = locator.path;
      record.ref = locator.ref;
      record.sourceUrl = locator.sourceUrl;
      record.foundVia = locator.foundVia;
    } else if (locator.kind === 'clawhub') {
      record.package = locator.package;
      record.version = locator.version;
      record.sourceUrl = locator.sourceUrl;
    } else {
      record.fileName = locator.fileName;
    }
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
    const dto = new BotSkillOriginResponseDto();
    const { locator } = origin;
    dto.kind = locator.kind;
    dto.revision = locator.revision;
    dto.repository = locator.kind === 'github' ? locator.repository : null;
    dto.path = locator.kind === 'github' ? locator.path : null;
    dto.ref = locator.kind === 'github' ? locator.ref : null;
    dto.foundVia = locator.kind === 'github' ? locator.foundVia : null;
    dto.package = locator.kind === 'clawhub' ? locator.package : null;
    dto.version = locator.kind === 'clawhub' ? locator.version : null;
    dto.sourceUrl = locator.kind === 'upload' ? null : locator.sourceUrl;
    dto.fileName = locator.kind === 'upload' ? locator.fileName : null;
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
    dto.name = pkg.name;
    dto.description = pkg.description;
    dto.body = pkg.body;
    dto.userInvocable = pkg.userInvocable;
    dto.modelInvocable = pkg.modelInvocable;
    dto.files = pkg.files.map((file) => ({ path: file.path, size: file.size }));
    dto.kind = locator.kind;
    dto.revision = locator.revision;
    dto.repository = locator.kind === 'github' ? locator.repository : null;
    dto.path = locator.kind === 'github' ? locator.path : null;
    dto.trust = read.trust;
    dto.verdict = read.verdict;
    dto.findings = read.findings;
    dto.needsAcceptance = read.needsAcceptance;
    return dto;
  }
}

/** A row the CHECK let through as one of three shapes; an upload when nothing else fits. */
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
