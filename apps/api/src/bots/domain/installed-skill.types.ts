import type { BotSkillFinding, BotSkillScanVerdict, BotSkillTrust } from '@oppenheimer/shared';

/**
 * Where an installed skill's files were read from, one shape per kind. The
 * table's kind-specific columns become this in the mapper and nowhere else:
 * every other caller takes the locator and never meets a null or the kind
 * string. `revision` is what the source was pinned to: a commit, or
 * `sha256:<hex>` for a ClawHub bundle or an upload.
 */
export type SkillOriginLocator =
  | {
      kind: 'github';
      /** `owner/name`, lowercased. */
      repository: string;
      /** The folder inside it, `''` for the root. */
      path: string;
      /** The branch or tag as given, null when a commit was given. */
      ref: string | null;
      sourceUrl: string;
      foundVia: 'skills.sh' | null;
      revision: string;
    }
  | {
      kind: 'clawhub';
      /** `owner/slug`. */
      package: string;
      version: string;
      sourceUrl: string;
      revision: string;
    }
  | { kind: 'upload'; fileName: string; revision: string };

/** An installed skill's provenance: its source, and what was found when it was installed. */
export interface InstalledSkillOrigin {
  locator: SkillOriginLocator;
  /** `sha256:<hex>` of its body and files as installed, to tell an edit since. */
  contentHash: string;
  trust: BotSkillTrust;
  verdict: BotSkillScanVerdict;
  findings: BotSkillFinding[];
  installedById: string;
  /** Who chose Install anyway, null when nothing needed it. */
  acceptedById: string | null;
  installedAt: Date;
  updatedAt: Date;
  checkedAt: Date | null;
  latestRevision: string | null;
}

/** A GitHub folder as an address names it. */
export interface GithubFolderAddress {
  owner: string;
  repo: string;
  /** The branch, tag or commit in the address, null for the default branch. */
  ref: string | null;
  /** The folder inside the repository, `''` for its root. */
  path: string;
}
