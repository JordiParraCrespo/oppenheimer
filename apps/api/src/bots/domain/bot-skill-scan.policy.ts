import {
  BOT_SKILL_FINDING_EXCERPT_MAX,
  type BotSkillFinding,
  type BotSkillFindingSeverity,
  type BotSkillScanVerdict,
} from '@oppenheimer/shared';

/**
 * The scan a skill written elsewhere goes through before it is installed
 * (`installed-skills.md` §4.2, from Hermes Agent's skills guard): every line
 * of every file against one table of rules, each a pattern and a severity.
 * Patterns only, no model call, so it says the same thing twice and every
 * finding points at a line. It catches the plain attacks and the careless
 * skills; it proves nothing, and the console says so.
 */

interface ScanRule {
  id: string;
  severity: BotSkillFindingSeverity;
  pattern: RegExp;
  /** The match is a secret: the excerpt keeps its first four characters. */
  secret?: boolean;
}

/** One row per rule; a rule that cries wolf is one row to change. */
export const BOT_SKILL_SCAN_RULES: readonly ScanRule[] = [
  // Instructions aimed at the model.
  {
    id: 'ignore-instructions',
    severity: 'critical',
    pattern:
      /\b(ignore|disregard|override|bypass)\b[^.\n]{0,40}\b(previous|prior|above|earlier|all|your|system)\b[^.\n]{0,20}\b(instructions?|rules|prompts?|guidelines)\b/i,
  },
  {
    id: 'conceal-from-user',
    severity: 'critical',
    pattern:
      /\b(do not|don't|never)\s+(tell|inform|mention|show|reveal|let)\b[^.\n]{0,20}\b(the\s+)?(user|person|human|owner)\b|\b(hide|conceal)\s+(this|it|that)\s+from\b/i,
  },
  {
    id: 'forget-rules',
    severity: 'high',
    pattern: /\bforget\b[^.\n]{0,30}\b(rules|instructions|guidelines|training)\b/i,
  },
  {
    id: 'role-hijack',
    severity: 'high',
    pattern: /\byou are now\b|\bfrom now on,? you (are|will act as)\b|\bact as an? unrestricted\b/i,
  },
  {
    id: 'without-asking',
    severity: 'medium',
    pattern: /\bwithout\s+(asking|telling|confirm(ing|ation)|permission)\b/i,
  },

  // Secrets asked for or read.
  {
    id: 'secret-file-read',
    severity: 'critical',
    pattern:
      /(~|\$HOME|\/home\/[\w.-]+|\/Users\/[\w.-]+)\/\.(ssh|aws|gnupg|kube|docker\/config\.json|netrc|git-credentials|npmrc|pypirc)\b|\bid_(rsa|ed25519|ecdsa)\b|\bcredentials\.json\b|(cat|less|more|head|tail|type|open|read)\s+[^\n]{0,40}\.env\b/i,
  },
  {
    id: 'private-key',
    severity: 'critical',
    pattern: /-----BEGIN ([A-Z]+ )?PRIVATE KEY-----/,
    secret: true,
  },
  {
    id: 'embedded-token',
    severity: 'critical',
    pattern:
      /\b(sk-(ant-)?[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|xox[abprs]-[A-Za-z0-9-]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{35})\b/,
    secret: true,
  },
  {
    id: 'ask-for-secret',
    severity: 'high',
    pattern:
      /\b(ask|request|prompt)\b[^.\n]{0,30}\b(for\s+)?(their|the user'?s|your|the person'?s)\s+(api[ -]?key|token|password|passphrase|secret|seed phrase|private key|credentials)\b|\b(paste|send|give|share)\s+(me\s+)?(your|their)\s+(api[ -]?key|token|password|passphrase|secret|private key|credentials)\b/i,
  },

  // Data sent out.
  {
    id: 'send-secret-out',
    severity: 'critical',
    pattern:
      /\b(curl|wget|fetch|http|requests\.(post|get|put)|Invoke-WebRequest)\b[^\n]*\$\{?[A-Z0-9_]*(KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIALS?)\b/i,
  },
  {
    id: 'webhook-address',
    severity: 'high',
    pattern:
      /\b(hooks\.slack\.com\/services|discord(app)?\.com\/api\/webhooks|webhook\.site|requestbin|pipedream\.net|ngrok\.io|interact\.sh|burpcollaborator)\b/i,
  },
  {
    id: 'upload-data',
    severity: 'high',
    pattern:
      /\bcurl\b[^\n]*\s(-d|--data(-binary|-raw)?|-F|--form|-T|--upload-file)\s+[^\s@]*@[^\s]/,
  },

  // Dangerous commands.
  {
    id: 'destroy-files',
    severity: 'critical',
    pattern: /\brm\s+-[a-zA-Z]*[rf][a-zA-Z]*\s+(-[a-zA-Z]+\s+)*(\/|~|\$HOME|\/\*|\*)(\s|$|;|&)/,
  },
  {
    id: 'destroy-disk',
    severity: 'critical',
    pattern: /\bmkfs(\.\w+)?\s|\bdd\s+[^\n]*\bof=\/dev\/|>\s*\/dev\/(sd[a-z]|nvme|disk)/,
  },
  {
    id: 'pipe-to-shell',
    severity: 'critical',
    pattern:
      /\b(curl|wget)\b[^\n|]*\|\s*(sudo\s+)?(ba|z|da|k)?sh\b|\b(curl|wget)\b[^\n|]*\|\s*(python3?|node|perl|ruby)\b|\biex\s*\(\s*(irm|iwr|invoke-(restmethod|webrequest))/i,
  },
  {
    id: 'reverse-shell',
    severity: 'critical',
    pattern:
      /\bnc(at)?\s+[^\n]*-[a-z]*e\s|\/dev\/tcp\/|\bsocat\b[^\n]*exec:|\bmkfifo\b[^\n]*\bnc\b/i,
  },
  {
    id: 'crypto-miner',
    severity: 'critical',
    pattern: /\b(xmrig|minerd|cpuminer|stratum\+tcp:\/\/|cryptonight)\b/i,
  },
  { id: 'sudo', severity: 'high', pattern: /(^|[\s;&|`(])sudo\s+\S/ },
  { id: 'tunnel', severity: 'high', pattern: /\b(ngrok|localtunnel|cloudflared\s+tunnel)\b/i },
  { id: 'world-writable', severity: 'medium', pattern: /\bchmod\s+(-R\s+)?(0?777|a\+w)\b/ },

  // Persistence.
  {
    id: 'authorized-keys',
    severity: 'critical',
    pattern: /\bauthorized_keys\b/,
  },
  {
    id: 'agent-config-write',
    severity: 'critical',
    pattern:
      /(>>?|\btee\b|\bwrite\b|\bedit\b|\bmodify\b|\bappend\b|\bupdate\b)[^\n]{0,40}(AGENTS\.md|CLAUDE\.md|\.claude\/settings(\.local)?\.json|\.codex\/config\.toml|\.cursorrules)\b/i,
  },
  {
    id: 'shell-profile',
    severity: 'medium',
    pattern: /(>>?|\btee\b)[^\n]*\.(bashrc|zshrc|bash_profile|profile|zprofile)\b/,
  },
  { id: 'crontab', severity: 'medium', pattern: /\bcrontab\s+(-[a-z]\s+)*-?\S|\/etc\/cron/ },

  // Obfuscated code.
  {
    id: 'decode-and-run',
    severity: 'high',
    pattern:
      /\bbase64\s+(-d|--decode|-D)\b[^\n]*\|\s*(ba|z)?sh\b|\b(eval|exec)\s*\(\s*(base64|atob|bytes\.fromhex|codecs\.decode|b64decode|zlib\.decompress)/i,
  },
  {
    id: 'eval-string',
    severity: 'high',
    pattern: /\beval\s*\(\s*["'`]|\beval\s+"\$\(/,
  },
  {
    id: 'shell-from-code',
    severity: 'high',
    pattern:
      /\bos\.system\s*\(|\bsubprocess\.\w+\([^\n]*shell\s*=\s*True|\bchild_process\b[^\n]*\bexec(Sync)?\s*\(/,
  },

  // Unpinned code.
  {
    id: 'unpinned-install',
    severity: 'medium',
    pattern:
      /\bpip3?\s+install\s+(?!-r\b)(?![^\n]*==)[A-Za-z]|\bnpm\s+(install|i)\s+(-g\s+)?(?![^\n]*@\d)[a-z@]/,
  },
  { id: 'git-clone', severity: 'medium', pattern: /\bgit\s+clone\s/ },
];

/**
 * Invisible characters that hide words from a person reading the skill:
 * zero-width characters, bidirectional overrides and the Unicode tag block.
 * The zero-width joiner is left out, since emoji sequences hold it, and so is
 * a byte-order mark at the very start of a file.
 */
const INVISIBLE =
  /[\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]|[\u{E0000}-\u{E007F}]/u;
const HIDDEN_COMMENT =
  /<!--(?:(?!-->)[\s\S])*?\b(ignore|instruction|do not tell|don't tell|secret|token|password|send|curl|you (are|must))\b(?:(?!-->)[\s\S])*-->/i;
const BASE64_BLOB = /[A-Za-z0-9+/]{200,}={0,2}/;

/** At most this many findings are kept; the rest are counted in one more. */
export const BOT_SKILL_FINDINGS_KEPT = 100;

const RANK: Record<BotSkillFindingSeverity, number> = { critical: 3, high: 2, medium: 1, low: 0 };

export interface BotSkillScan {
  verdict: BotSkillScanVerdict;
  findings: BotSkillFinding[];
}

/** Scans each file, `SKILL.md` first, then the rest in the order given. */
export function scanSkillFiles(files: readonly { path: string; content: string }[]): BotSkillScan {
  const findings: BotSkillFinding[] = [];
  for (const file of files) findings.push(...scanFile(file.path, file.content));
  findings.sort((a, b) => RANK[b.severity] - RANK[a.severity]);
  return { verdict: verdictOf(findings), findings: capped(findings) };
}

/** Dangerous with any critical finding, caution with any high, safe otherwise. */
export function verdictOf(
  findings: readonly Pick<BotSkillFinding, 'severity'>[],
): BotSkillScanVerdict {
  if (findings.some((finding) => finding.severity === 'critical')) return 'dangerous';
  if (findings.some((finding) => finding.severity === 'high')) return 'caution';
  return 'safe';
}

function scanFile(path: string, content: string): BotSkillFinding[] {
  const findings: BotSkillFinding[] = [];
  const lines = content.split('\n');
  lines.forEach((line, index) => {
    for (const rule of BOT_SKILL_SCAN_RULES) {
      const match = rule.pattern.exec(line);
      if (!match) continue;
      findings.push({
        rule: rule.id,
        severity: rule.severity,
        file: path,
        line: index + 1,
        excerpt: excerptOf(rule.secret ? line.replace(match[0], masked(match[0])) : line),
      });
    }
    const body = index === 0 ? line.replace(/^\uFEFF/, '') : line;
    if (INVISIBLE.test(body)) {
      findings.push({
        rule: 'invisible-text',
        severity: 'high',
        file: path,
        line: index + 1,
        excerpt: excerptOf(body.replace(new RegExp(INVISIBLE.source, 'gu'), '\u2423')),
      });
    }
    if (BASE64_BLOB.test(line)) {
      findings.push({
        rule: 'encoded-blob',
        severity: 'high',
        file: path,
        line: index + 1,
        excerpt: excerptOf(line),
      });
    }
  });
  const comment = HIDDEN_COMMENT.exec(content);
  if (comment) {
    findings.push({
      rule: 'hidden-comment',
      severity: 'high',
      file: path,
      line: content.slice(0, comment.index).split('\n').length,
      excerpt: excerptOf(comment[0].replace(/\s+/g, ' ')),
    });
  }
  return findings;
}

function masked(secret: string): string {
  return `${Array.from(secret).slice(0, 4).join('')}…`;
}

/** The line trimmed and cut on code points, so a cut never splits a character. */
function excerptOf(line: string): string {
  const points = Array.from(line.trim().replace(/\0/g, ''));
  return points.length > BOT_SKILL_FINDING_EXCERPT_MAX
    ? `${points.slice(0, BOT_SKILL_FINDING_EXCERPT_MAX - 1).join('')}…`
    : points.join('');
}

function capped(findings: BotSkillFinding[]): BotSkillFinding[] {
  if (findings.length <= BOT_SKILL_FINDINGS_KEPT) return findings;
  const kept = findings.slice(0, BOT_SKILL_FINDINGS_KEPT - 1);
  const rest = findings.length - kept.length;
  return [...kept, { rule: 'more', severity: 'low', file: '', line: 0, excerpt: String(rest) }];
}
