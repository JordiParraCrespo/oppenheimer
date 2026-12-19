/**
 * Skills written elsewhere and installed into a bot
 * (`product/design/bots/installed-skills.md`): a `SKILL.md` folder from
 * GitHub, a hub or an upload, read within limits and scanned before it is
 * installed. The API applies these; the console draws the same trust and
 * the same limits.
 */

/** At most this many files in a skill's folder, `SKILL.md` included. */
export const BOT_SKILL_PACKAGE_FILES_MAX = 50;
/** No one file of the folder over this many bytes. */
export const BOT_SKILL_PACKAGE_FILE_BYTES_MAX = 256 * 1024;
/** The whole folder, every file's bytes, at most this. */
export const BOT_SKILL_PACKAGE_BYTES_MAX = 1024 * 1024;

/**
 * The GitHub repositories whose skills install with their findings shown
 * rather than behind Install anyway, matched by exact `owner/name`, ignoring
 * case: a repository whose name only starts with one is not one.
 */
export const BOT_SKILL_TRUSTED_SOURCES = ['anthropics/skills', 'openai/skills'] as const;

/** How far a skill's source is trusted: a known repository, or anything else. */
export type BotSkillTrust = 'trusted' | 'community';

export type BotSkillFindingSeverity = 'critical' | 'high' | 'medium' | 'low';

/** The worst of a scan's findings: critical is dangerous, high is caution. */
export type BotSkillScanVerdict = 'safe' | 'caution' | 'dangerous';

/** One thing the scan found: which rule, where, and the line it matched. */
export interface BotSkillFinding {
  rule: string;
  severity: BotSkillFindingSeverity;
  /** The file's path in the folder, `SKILL.md` for the skill itself. */
  file: string;
  /** 1-based; 0 for a finding about the whole file. */
  line: number;
  /** The matched line, cut at {@link BOT_SKILL_FINDING_EXCERPT_MAX}. */
  excerpt: string;
}

export const BOT_SKILL_FINDING_EXCERPT_MAX = 200;

/** Whether a GitHub repository, `owner/name`, is one of the trusted sources. */
export function botSkillTrustOf(repository: string | null): BotSkillTrust {
  if (!repository) return 'community';
  const name = repository.toLowerCase();
  return (BOT_SKILL_TRUSTED_SOURCES as readonly string[]).includes(name) ? 'trusted' : 'community';
}

/**
 * Whether installing needs the person's Install anyway: a trusted source
 * installs with its cautions shown, a community one only when the scan is
 * clean, and a dangerous verdict always asks.
 */
export function botSkillInstallNeedsAcceptance(
  trust: BotSkillTrust,
  verdict: BotSkillScanVerdict,
): boolean {
  if (verdict === 'safe') return false;
  if (verdict === 'dangerous') return true;
  return trust === 'community';
}
