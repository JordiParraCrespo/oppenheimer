import { z } from 'zod';
import {
  BOT_SKILL_DESCRIPTION_MAX,
  BOT_SKILL_NAME_MAX,
  BOT_SKILL_NAME_PATTERN,
} from './bot-skill.schema.js';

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

/** Why a repository is on the built-in list, as Settings → Skills groups it. */
export type BotSkillTrustedSourceReason = 'vendor' | 'agent-project' | 'owner-pick';

/**
 * The GitHub repositories whose skills install with their findings shown
 * rather than behind Install anyway, one row each so adding one is a row.
 * Matched by exact `owner/name`, ignoring case: a repository whose name only
 * starts with one, or a fork under another owner, is not one. Everything
 * published on a hub, Grok community repositories and Muse are left off:
 * none has an official source to trust.
 */
export const BOT_SKILL_TRUSTED_SOURCES: readonly {
  repository: string;
  reason: BotSkillTrustedSourceReason;
}[] = [
  { repository: 'anthropics/skills', reason: 'vendor' },
  { repository: 'openai/skills', reason: 'vendor' },
  { repository: 'huggingface/skills', reason: 'vendor' },
  { repository: 'NVIDIA/skills', reason: 'vendor' },
  { repository: 'wandb/skills', reason: 'vendor' },
  { repository: 'qdrant/skills', reason: 'vendor' },
  { repository: 'pinecone-io/skills', reason: 'vendor' },
  { repository: 'makenotion/skills', reason: 'vendor' },
  { repository: 'Airtable/skills', reason: 'vendor' },
  { repository: 'Shopify/Shopify-AI-Toolkit', reason: 'vendor' },
  { repository: 'openclaw/openclaw', reason: 'agent-project' },
  { repository: 'NousResearch/hermes-agent', reason: 'agent-project' },
  { repository: 'garrytan/gstack', reason: 'owner-pick' },
];

/**
 * A source a workspace added in Settings: a GitHub account or organization,
 * every repository under it, or one repository.
 */
export interface BotSkillWorkspaceTrustedSource {
  kind: 'owner' | 'repository';
  /** `acme` or `acme/tools`. */
  name: string;
}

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

/**
 * How far a source is trusted: a GitHub repository on the built-in list or
 * under one of the workspace's own sources is trusted; anything else (a hub's
 * package, an upload, which pass no repository) is community. The repository
 * is the one the files were fetched from, never one a hub's listing or a
 * package's manifest names.
 */
export function botSkillTrustOf(
  repository: string | null,
  workspaceSources: readonly BotSkillWorkspaceTrustedSource[] = [],
): BotSkillTrust {
  const typed = repository?.trim() ?? '';
  if (!/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/.test(typed)) return 'community';
  const name = typed.toLowerCase();
  const owner = name.slice(0, name.indexOf('/'));
  const trusted =
    BOT_SKILL_TRUSTED_SOURCES.some((source) => source.repository.toLowerCase() === name) ||
    workspaceSources.some((source) =>
      source.kind === 'owner'
        ? source.name.toLowerCase() === owner
        : source.name.toLowerCase() === name,
    );
  return trusted ? 'trusted' : 'community';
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

/** A GitHub folder's address as the install form takes it. */
const skillSourceUrlSchema = z.string().trim().min(1).max(2048).url();

/** `POST /bots/:id/skills/install/preview`: read and scan a GitHub folder, writing nothing. */
export const previewBotSkillInstallSchema = z.object({ url: skillSourceUrlSchema });
export type PreviewBotSkillInstallDto = z.infer<typeof previewBotSkillInstallSchema>;

/**
 * What the person chose on the review: the name and description as edited
 * (the package's own when absent), who may run it, the revision the preview
 * showed, and Install anyway when the scan needs it.
 */
const installChoicesSchema = z.object({
  revision: z.string().trim().min(1).max(80),
  name: z.string().trim().min(1).max(BOT_SKILL_NAME_MAX).regex(BOT_SKILL_NAME_PATTERN).optional(),
  description: z.string().trim().min(1).max(BOT_SKILL_DESCRIPTION_MAX).optional(),
  userInvocable: z.boolean().optional(),
  modelInvocable: z.boolean().optional(),
  acceptFindings: z.boolean().optional(),
});

/** `POST /bots/:id/skills/install`: install the GitHub folder a preview showed. */
export const installBotSkillSchema = installChoicesSchema.extend({ url: skillSourceUrlSchema });
export type InstallBotSkillDto = z.infer<typeof installBotSkillSchema>;

/**
 * `POST /bots/:id/skills/install/upload`: the file travels as multipart, so
 * the same choices ride beside it as one form field, `install`, holding them
 * as JSON.
 */
export const installUploadedBotSkillSchema = z.object({
  install: z
    .string()
    .max(4_000)
    .transform((text, context) => {
      try {
        return JSON.parse(text) as unknown;
      } catch {
        context.addIssue({ code: 'custom', params: { i18nKey: 'validation.invalid' } });
        return z.NEVER;
      }
    })
    .pipe(installChoicesSchema),
});
export type InstallUploadedBotSkillDto = z.infer<typeof installUploadedBotSkillSchema>;
