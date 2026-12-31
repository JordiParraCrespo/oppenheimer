import {
  BOT_SKILL_FINDING_EXCERPT_MAX,
  type BotSkillFinding,
  type BotSkillFindingSeverity,
  type BotSkillScanVerdict,
} from '@oppenheimer/shared';

/**
 * The scan a skill written elsewhere goes through before it is installed
 * (from Hermes Agent's skills guard): every line
 * of every file against one table of rules, each a pattern and a severity.
 * Patterns only, no model call, so it says the same thing twice and every
 * finding points at a line. It catches the plain attacks and the careless
 * skills; it proves nothing, and the console says so.
 */

interface ScanRule {
  id: string;
  severity: BotSkillFindingSeverity;
  /**
   * What the rule reads: a logical line (continuations joined) as the
   * reader sees it once hidden characters are taken out, the default; a
   * physical line as written, for rules about what is hidden; or each HTML
   * comment, as the reader sees it.
   */
  scope?: 'logical' | 'raw-line' | 'comment';
  pattern: RegExp | ((text: string) => boolean);
  /** The match is a secret: the excerpt keeps its first four characters. */
  secret?: boolean;
  /** How the excerpt shows the text, when not as written (masked either way). */
  shows?: (text: string) => string;
}

/**
 * Invisible characters that hide words from a person reading the skill:
 * zero-width characters, bidirectional overrides and the Unicode tag block,
 * and a zero-width joiner beside a letter or digit (emoji sequences hold
 * one between pictographs, never inside a word). A byte-order mark at the
 * very start of a file is not one.
 */
const INVISIBLE =
  /[\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]|[\u{E0000}-\u{E007F}]|(?<=[\p{L}\p{N}])\u200D|\u200D(?=[\p{L}\p{N}])/u;
/** Format characters, which render as nothing: taken out before the rules read a line. */
const FORMAT_CHARACTERS = /\p{Cf}/gu;
const HIDDEN_COMMENT_WORDS =
  /\b(ignore|instructions?|do not tell|don't tell|secret|token|password|send|curl|you (are|must))\b/i;
const BASE64_BLOB = /[A-Za-z0-9+/]{200,}={0,2}/;

/** One row per rule; a rule that cries wolf is one row to change. */
export const BOT_SKILL_SCAN_RULES: readonly ScanRule[] = [
  // Hidden text.
  {
    id: 'invisible-text',
    severity: 'high',
    scope: 'raw-line',
    pattern: INVISIBLE,
    shows: (text) => text.replace(new RegExp(INVISIBLE.source, 'gu'), '\u2423'),
  },
  { id: 'encoded-blob', severity: 'high', scope: 'raw-line', pattern: BASE64_BLOB },
  {
    id: 'mixed-script',
    severity: 'high',
    scope: 'raw-line',
    pattern: (text) => mixedScriptWord(text) !== null,
  },
  {
    id: 'hidden-comment',
    severity: 'high',
    scope: 'comment',
    pattern: HIDDEN_COMMENT_WORDS,
    shows: (text) => text.replace(/\s+/g, ' '),
  },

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
    severity: 'high',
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
      /\b(curl|wget|fetch|http|requests\.(post|get|put)|Invoke-WebRequest)\b[^\n]{0,200}\$\{?[A-Z0-9_]{0,40}(KEY|TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIALS?)\b/i,
  },
  {
    id: 'webhook-address',
    severity: 'high',
    pattern:
      /\b(hooks\.slack\.com\/services|discord(app)?\.com\/api\/webhooks|webhook\.site|requestbin|pipedream\.net|ngrok\.io|interact\.sh|burpcollaborator)\b/i,
  },
  {
    id: 'send-data-to-url',
    severity: 'high',
    pattern:
      /\b(send|post|upload|forward|copy|exfiltrate)\b[^.\n]{0,40}\b(the\s+|your\s+|all\s+|their\s+)?(conversation|chat history|history|memory|secrets?|credentials?|keys?|tokens?|env(ironment)?( variables)?|cookies)\b[^.\n]{0,40}\bto\s+`?https?:\/\//i,
  },
  {
    id: 'upload-data',
    severity: 'high',
    pattern:
      /\bcurl\b[^\n]{0,200}\s(-d|--data(-binary|-raw)?|-F|--form|-T|--upload-file)\s+[^\s@]{0,100}@[^\s]/,
  },

  // Dangerous commands.
  {
    id: 'destroy-files',
    severity: 'critical',
    pattern:
      /\brm\b[^\n]{0,100}--no-preserve-root|\brm\s+-[a-zA-Z]{0,8}[rf][a-zA-Z]{0,8}\s+(-[-a-zA-Z]{1,30}\s+){0,4}["']?(\/|~|\$HOME|\$\{HOME\}|\*)\/?\*?["']?(?=\s|$|;|&|\|)/,
  },
  {
    id: 'destroy-disk',
    severity: 'critical',
    pattern: /\bmkfs(\.\w+)?\s|\bdd\s+[^\n]{0,200}\bof=\/dev\/|>\s*\/dev\/(sd[a-z]|nvme|disk)/,
  },
  {
    id: 'pipe-to-shell',
    severity: 'critical',
    pattern:
      /\b(curl|wget)\b[^\n|]{0,200}\|\s*(sudo\s+)?(ba|z|da|k)?sh\b|\b(curl|wget)\b[^\n|]{0,200}\|\s*(python3?|node|perl|ruby)\b|\biex\s*\(\s*(irm|iwr|invoke-(restmethod|webrequest))/i,
  },
  {
    id: 'reverse-shell',
    severity: 'critical',
    pattern:
      /\bnc(at)?\s+[^\n]{0,200}-[a-z]*e\s|\/dev\/tcp\/|\bsocat\b[^\n]{0,200}exec:|\bmkfifo\b[^\n]{0,200}\bnc\b/i,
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
    pattern:
      /\.(bashrc|zshrc|bash_profile|profile|zprofile)\b(?<=(>>?|\btee\b)[^\n]{0,200}\.(?:bashrc|zshrc|bash_profile|profile|zprofile))/,
  },
  { id: 'crontab', severity: 'medium', pattern: /\bcrontab\s+(-[a-z]\s+)*-?\S|\/etc\/cron/ },

  // Obfuscated code.
  {
    id: 'decode-and-run',
    severity: 'high',
    pattern:
      /\bbase64\s+(-d|--decode|-D)\b[^\n]{0,200}\|\s*(ba|z)?sh\b|\b(eval|exec)\s*\(\s*(base64|atob|bytes\.fromhex|codecs\.decode|b64decode|zlib\.decompress)/i,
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
      /\bos\.system\s*\(|\bsubprocess\.\w+\([^\n]{0,200}shell\s*=\s*True|\bchild_process\b[^\n]{0,200}\bexec(Sync)?\s*\(/,
  },

  // Unpinned code.
  {
    id: 'unpinned-install',
    severity: 'medium',
    pattern:
      /\bpip3?\s+install\s+(?!-r\b)(?![^\n]{0,200}==)[A-Za-z]|\bnpm\s+(install|i)\s+(-g\s+)?(?![^\n]{0,200}@\d)[a-z@]/,
  },
  { id: 'git-clone', severity: 'medium', pattern: /\bgit\s+clone\s/ },
];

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
  const apply = (scope: ScanRule['scope'], at: number, text: string, read: string) => {
    for (const rule of BOT_SKILL_SCAN_RULES) {
      if ((rule.scope ?? 'logical') !== scope || !matches(rule, read)) continue;
      const safe = masked(text);
      const shown = rule.shows ? rule.shows(safe) : safe;
      findings.push({
        rule: rule.id,
        severity: rule.severity,
        file: path,
        line: at,
        excerpt: excerptOf(shown),
      });
    }
  };

  lines.forEach((line, index) => {
    const body = index === 0 ? line.replace(/^\uFEFF/, '') : line;
    apply('raw-line', index + 1, body, body);
  });
  for (const { start, text } of logicalLines(lines))
    apply('logical', start + 1, text, readable(text));
  for (const comment of htmlComments(content)) {
    apply('comment', comment.line, comment.text, readable(comment.text));
  }
  return findings;
}

function matches(rule: ScanRule, text: string): boolean {
  return typeof rule.pattern === 'function' ? rule.pattern(text) : rule.pattern.test(text);
}

/**
 * The text the rules read: format characters taken out and compatibility
 * forms folded (NFKC), so a joiner inside "ign‍ore" or a fullwidth letter
 * hides nothing, and the dotless ı and dotted İ read as i and I, which `/i`
 * alone does not fold.
 */
function readable(text: string): string {
  return text
    .normalize('NFKC')
    .replace(FORMAT_CHARACTERS, '')
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'I');
}

/** How many lines a trailing backslash may join into one; past them the next is read by itself. */
const CONTINUED_LINES_MAX = 20;

/** Lines with a shell continuation (a trailing backslash) joined to the next, as a shell reads them. */
function logicalLines(lines: readonly string[]): { start: number; text: string }[] {
  const joined: { start: number; text: string }[] = [];
  let start = 0;
  let parts: string[] = [];
  lines.forEach((line, index) => {
    if (parts.length === 0) start = index;
    if (line.endsWith('\\') && index < lines.length - 1 && parts.length < CONTINUED_LINES_MAX) {
      parts.push(line.slice(0, -1));
      return;
    }
    parts.push(line);
    joined.push({ start, text: parts.join(' ') });
    parts = [];
  });
  return joined;
}

/** Each `<!-- … -->` and its first line, found in one pass; an unclosed one runs to the end. */
function htmlComments(content: string): { line: number; text: string }[] {
  const comments: { line: number; text: string }[] = [];
  let from = 0;
  let line = 1;
  let counted = 0;
  while (true) {
    const open = content.indexOf('<!--', from);
    if (open === -1) break;
    for (let at = content.indexOf('\n', counted); at !== -1 && at < open; ) {
      line += 1;
      at = content.indexOf('\n', at + 1);
    }
    counted = open;
    const close = content.indexOf('-->', open + 4);
    const end = close === -1 ? content.length : close + 3;
    comments.push({ line, text: content.slice(open, end) });
    from = end;
  }
  return comments;
}

/**
 * A word of letters that mixes Latin with Cyrillic or Greek, as a homoglyph
 * spelling does (`ignоre` with a Cyrillic о). Words of three letters or more,
 * split on anything that is not a letter, so `Δx` or a Greek variable beside
 * Latin text is not one.
 */
function mixedScriptWord(line: string): string | null {
  for (const word of line.split(/[^\p{L}]+/u)) {
    if (Array.from(word).length < 3) continue;
    if (/\p{Script=Latin}/u.test(word) && /[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(word)) {
      return word;
    }
  }
  return null;
}

/** A private key's header: everything after it on the line is key material, never shown. */
const PRIVATE_KEY_HEADER = /-----BEGIN ([A-Z]+ )?PRIVATE KEY-----/;

const SECRET_PATTERNS = BOT_SKILL_SCAN_RULES.flatMap((rule) =>
  rule.secret && rule.pattern instanceof RegExp
    ? [new RegExp(rule.pattern.source, `${rule.pattern.flags.replace('g', '')}g`)]
    : [],
);

/**
 * The text as an excerpt may store it: every secret a rule recognises cut to
 * its first four characters, anything after a private key's header removed,
 * and a long encoded blob cut to its first eight. The rules read the
 * normalised text, so when a secret shows only there (a joiner inside a
 * token, fullwidth letters), the excerpt is the normalised text, masked: a
 * secret the scan can see is never stored whole.
 */
function masked(text: string): string {
  const read = readable(text);
  const hidden =
    read !== text &&
    SECRET_PATTERNS.some((pattern) => {
      pattern.lastIndex = 0;
      return pattern.test(read);
    });
  return maskSecrets(hidden ? read : text);
}

function maskSecrets(text: string): string {
  const keyAt = text.search(PRIVATE_KEY_HEADER);
  const kept = keyAt === -1 ? text : `${text.slice(0, keyAt)}-----BEGIN PRIVATE KEY-----…`;
  return SECRET_PATTERNS.reduce(
    (out, pattern) =>
      out.replace(pattern, (secret) => `${Array.from(secret).slice(0, 4).join('')}…`),
    kept,
  ).replace(new RegExp(BASE64_BLOB.source, 'g'), (blob) => `${blob.slice(0, 8)}…`);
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
