import { Inject, Injectable } from '@nestjs/common';
import { AppError } from '@oppenheimer/backend-core';
import {
  type BotSkillFinding,
  type BotSkillScanVerdict,
  type BotSkillTrust,
  botSkillInstallNeedsAcceptance,
  botSkillTrustOf,
} from '@oppenheimer/shared';
import { parse as parseYaml } from 'yaml';
import { GITHUB_SKILL_SOURCE } from '../bots.di-tokens';
import {
  readSkillPackage,
  type SkillPackage,
  type SkillPackageEntry,
  type SkillPackageRefusal,
} from '../domain/bot-skill-package.policy';
import { scanSkillFiles } from '../domain/bot-skill-scan.policy';
import { BotErrors } from '../domain/bots.errors';
import { parseGithubFolderAddress } from '../domain/installed-skill.policy';
import type { SkillOriginLocator } from '../domain/installed-skill.types';
import { readSkillArchive } from '../infrastructure/skill-archive.util';
import type { GithubSkillSourcePort } from '../infrastructure/skill-source.port';

/** Where a skill to install is read from: a GitHub folder's address, or an uploaded file. */
export type SkillInstallSource =
  | { kind: 'github'; url: string }
  | { kind: 'upload'; fileName: string; bytes: Uint8Array };

/** A skill read and scanned, not yet installed: what preview shows and install writes. */
export interface ReadSkill {
  package: SkillPackage;
  locator: SkillOriginLocator;
  trust: BotSkillTrust;
  verdict: BotSkillScanVerdict;
  findings: BotSkillFinding[];
  /** Installing it needs Install anyway. */
  needsAcceptance: boolean;
}

/**
 * Reads a skill from where the person points and scans it, the one path
 * preview and install both take, so what is installed is what was shown.
 * Trust is judged from the repository the files were read from, never from
 * anything the package says of itself.
 */
@Injectable()
export class SkillInstallResolver {
  constructor(@Inject(GITHUB_SKILL_SOURCE) private readonly github: GithubSkillSourcePort) {}

  /**
   * `revision`, when given, is what a preview showed: GitHub is read at that
   * commit, and an upload must hash the same, or the install is refused as
   * moved rather than installing something else.
   */
  async read(source: SkillInstallSource, revision?: string): Promise<ReadSkill> {
    const read =
      source.kind === 'github'
        ? await this.fromGithub(source.url, revision)
        : this.fromUpload(source);
    if (revision !== undefined && read.locator.revision !== revision) {
      throw new AppError(BotErrors.SKILL_SOURCE_MOVED, {
        detail: `The skill read now is ${read.locator.revision}, not ${revision}; read it again`,
      });
    }
    const scan = scanSkillFiles([
      { path: 'SKILL.md', content: read.package.skillFile },
      ...read.package.files,
    ]);
    return {
      ...read,
      verdict: scan.verdict,
      findings: scan.findings,
      needsAcceptance: botSkillInstallNeedsAcceptance(read.trust, scan.verdict),
    };
  }

  private async fromGithub(
    url: string,
    revision: string | undefined,
  ): Promise<Pick<ReadSkill, 'package' | 'locator' | 'trust'>> {
    const address = parseGithubFolderAddress(url);
    if (!address) {
      throw new AppError(BotErrors.SKILL_SOURCE_INVALID, {
        detail:
          'Give a GitHub folder’s address, like https://github.com/owner/repo/tree/main/skills/name',
      });
    }
    const folder = await this.github.readFolder(address, revision);
    if (!folder.ok) throw refused(folder.refusal);
    const repository = `${address.owner}/${address.repo}`.toLowerCase();
    const fallbackName = address.path.split('/').at(-1) || address.repo;
    const pkg = packageOf(folder.entries, fallbackName);
    return {
      package: pkg,
      trust: botSkillTrustOf(repository),
      locator: {
        kind: 'github',
        repository,
        path: address.path,
        ref: address.ref,
        sourceUrl: url.trim(),
        foundVia: null,
        revision: folder.revision,
      },
    };
  }

  private fromUpload(
    source: Extract<SkillInstallSource, { kind: 'upload' }>,
  ): Pick<ReadSkill, 'package' | 'locator' | 'trust'> {
    const archive = readSkillArchive(source.fileName, source.bytes);
    if (!archive.ok) {
      if (archive.refusal.reason === 'not-an-archive') {
        throw new AppError(BotErrors.SKILL_SOURCE_INVALID, {
          detail: 'Upload a skill folder as a .zip, or its SKILL.md',
        });
      }
      throw refused(archive.refusal);
    }
    const pkg = packageOf(archive.entries, archive.fallbackName);
    return {
      package: pkg,
      trust: 'community',
      locator: {
        kind: 'upload',
        fileName: source.fileName.replace(/^.*[\\/]/, '').slice(0, 255),
        revision: pkg.contentHash,
      },
    };
  }
}

function packageOf(entries: readonly SkillPackageEntry[], fallbackName: string): SkillPackage {
  const read = readSkillPackage(entries, parseYaml, fallbackName);
  if (!read.ok) throw refused(read.refusal);
  return read.package;
}

function refused(refusal: SkillPackageRefusal): AppError {
  return new AppError(BotErrors.SKILL_PACKAGE_REFUSED, {
    detail: `This folder can’t be installed: ${refusal.reason}`,
    extensions: { refusal },
  });
}
