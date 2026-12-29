/** One model's list price, in US dollars per million tokens. */
export interface ModelPrice {
  input: number;
  output: number;
  cacheRead: number;
  /**
   * A write to the cache at its shortest life (5 minutes at Anthropic); a
   * longer one costs more and is not told apart. The input rate where the
   * provider charges nothing extra for the write.
   */
  cacheWrite: number;
  /** Where the figures were read. */
  source: string;
  /** When they were read, `YYYY-MM-DD`. */
  readOn: string;
}

/** A provider's rows, all read off one page on one day. */
const from =
  (source: string, readOn: string) =>
  (input: number, cacheRead: number, output: number, cacheWrite = input): ModelPrice => ({
    input,
    output,
    cacheRead,
    cacheWrite,
    source,
    readOn,
  });

const anthropic = from('https://platform.claude.com/docs/en/about-claude/pricing', '2026-12-22');
const openai = from('https://developers.openai.com/api/docs/pricing', '2026-12-23');
const google = from('https://ai.google.dev/gemini-api/docs/pricing', '2026-12-23');
const xai = from('https://docs.x.ai/docs/models', '2026-12-23');
const zai = from('https://docs.z.ai/guides/overview/pricing', '2026-12-23');
const deepseek = from('https://api-docs.deepseek.com/quick_start/pricing', '2026-12-23');
const moonshot = from('https://platform.kimi.ai/docs/pricing/chat', '2026-12-23');
const minimax = from('https://platform.minimax.io/docs/guides/pricing-paygo', '2026-12-28');
const meta = from('https://dev.meta.ai/docs/pricing-rate-limits', '2026-12-23');

/**
 * The list prices, by the model id an agent writes in its transcript with any
 * date suffix taken off (`claude-sonnet-4-20250514` is `claude-sonnet-4`).
 *
 * Tokens are counted per hour, not per request, so a price that depends on the
 * request is its lower one: the short-context rate (Haiku 5.5 up to 100,000
 * tokens, OpenAI 272,000, Grok and Muse Ember 200,000) and DeepSeek's off-peak
 * rate. A price on offer until a date is the one that follows it, since the
 * table has no dates. Fast and batch modes are not told apart.
 *
 * A model missing here has no price, and is never given a guessed one: a row
 * needs the provider's own page. `gpt-5.3-codex-spark`, `grok-build-0.1` and
 * `glm-5.3-highspeed` are on none, nor is an exact rate for Qwen's cached input.
 */
export const MODEL_PRICES: Readonly<Record<string, ModelPrice>> = {
  'claude-fable-5-2': anthropic(8, 0.2, 40, 10),
  'claude-mythos-5-2': anthropic(8, 0.2, 40, 10),
  'claude-fable-5-1': anthropic(10, 0.25, 50, 12.5),
  'claude-mythos-5-1': anthropic(10, 0.25, 50, 12.5),
  'claude-fable-5': anthropic(10, 1, 50, 12.5),
  'claude-mythos-5': anthropic(10, 1, 50, 12.5),
  'claude-opus-5-6': anthropic(4, 0.2, 20, 5),
  'claude-opus-5-5': anthropic(4, 0.2, 20, 5),
  'claude-opus-5': anthropic(5, 0.5, 25, 6.25),
  'claude-opus-4-8': anthropic(5, 0.5, 25, 6.25),
  'claude-opus-4-7': anthropic(5, 0.5, 25, 6.25),
  'claude-opus-4-6': anthropic(5, 0.5, 25, 6.25),
  'claude-opus-4-5': anthropic(5, 0.5, 25, 6.25),
  'claude-opus-4-1': anthropic(15, 1.5, 75, 18.75),
  'claude-opus-4': anthropic(15, 1.5, 75, 18.75),
  'claude-sonnet-5-6': anthropic(2, 0.1, 10, 2.5),
  'claude-sonnet-5-5': anthropic(2, 0.1, 10, 2.5),
  'claude-sonnet-5': anthropic(2, 0.2, 10, 2.5),
  'claude-sonnet-4-6': anthropic(3, 0.3, 15, 3.75),
  'claude-sonnet-4-5': anthropic(3, 0.3, 15, 3.75),
  'claude-sonnet-4': anthropic(3, 0.3, 15, 3.75),
  'claude-haiku-5-5': anthropic(0.1, 0.01, 0.5, 0.125),
  'claude-haiku-4-5': anthropic(1, 0.1, 5, 1.25),

  'gpt-6.3-astra': openai(8, 0.4, 40, 10),
  'gpt-6.2-astra': openai(8, 0.4, 40, 10),
  'gpt-6.2-sol': openai(2, 0.1, 10, 2.5),
  'gpt-6.1-sol': openai(2, 0.1, 10, 2.5),
  'gpt-6.1-terra': openai(1, 0.05, 5, 1.25),
  'gpt-6-astra': openai(10, 1, 50, 12.5),
  'gpt-6-sol': openai(2, 0.2, 10, 2.5),
  'gpt-6-luna': openai(0.1, 0.01, 0.5, 0.125),
  'gpt-5.6-sol': openai(5, 0.5, 30, 6.25),
  'gpt-5.6-terra': openai(2, 0.2, 12, 2.5),
  'gpt-5.6-luna': openai(0.2, 0.02, 1.2, 0.25),
  'gpt-5.5': openai(5, 0.5, 30),
  'gpt-5.3-codex': openai(1.75, 0.175, 14),

  // From 2027-01-12 Google charges 1.25x input for a cache write.
  'gemini-4-neon': google(3, 0.15, 15),
  'gemini-4-carbon': google(4, 0.2, 20),
  // Retired: Google answers it with Carbon, at Carbon's rates.
  'gemini-4-argon': google(4, 0.2, 20),
  'gemini-4-hydrogen': google(1.5, 0.075, 7.5),
  // Half this until 2026-12-31.
  'gemini-3.8-flash': google(1.5, 0.15, 7.5),

  'grok-4.7': xai(2, 0.5, 6),
  'grok-4.6': xai(2, 0.5, 6),
  'grok-4.5': xai(2, 0.3, 6),

  'glm-5.4': zai(1.4, 0.26, 4.4),
  'glm-5.3': zai(1.4, 0.26, 4.4),
  'glm-5.3-flash': zai(0.15, 0.03, 0.5),

  'deepseek-flash': deepseek(0.15, 0.003, 0.6),
  'deepseek-v4.1-flash': deepseek(0.15, 0.003, 0.6),
  'deepseek-v4-pro': deepseek(0.66, 0.022, 1.98),

  'kimi-k3.1-pro': moonshot(2, 0.2, 10),
  'kimi-k3': moonshot(3, 0.3, 15),
  'kimi-k2.7-code': moonshot(0.95, 0.19, 4),

  'minimax-m3.1-flash': minimax(0.15, 0.015, 0.6),

  'muse-spark-1.3': meta(1.25, 0.15, 4.25),
  'muse-spark-1.2': meta(1.25, 0.15, 4.25),
  'muse-ember-1.0': meta(0.1, 0.004, 0.5),
};
