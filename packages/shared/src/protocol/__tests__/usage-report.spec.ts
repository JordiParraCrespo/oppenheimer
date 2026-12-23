import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import {
  PLAN_LIMIT_WINDOWS,
  USAGE_REPORT_LIMITS,
  usageLimitSampleSchema,
  usageReportedPayloadSchema,
  usageTokensBucketSchema,
  usageToolBucketSchema,
} from '../usage-report.js';

const require = createRequire(import.meta.url);

const tokens = {
  source: '6f1c0d4e-0f4a-4b6e-9a51-2f7f7c9e1a10',
  hour: 1_796_000_400,
  model: 'claude-opus-5-5',
  messages: 3,
  inputTokens: 12,
  outputTokens: 900,
  cacheReadTokens: 40_000,
  cacheWriteTokens: 2_000,
};

/**
 * The control plane keeps the greater of each running total, so a bucket's
 * key (source, hour, model or tool) must be exact: an hour that does not start
 * on the hour would make a second bucket for the same work.
 */
describe('usage.reported', () => {
  it('parses a report of tokens, tool calls and limits', () => {
    const payload = {
      tokens: [tokens],
      tools: [{ source: tokens.source, hour: tokens.hour, tool: 'Bash', calls: 4, errors: 1 }],
      limits: [
        {
          window: 'seven_day',
          usedPercent: 41.5,
          resetsAt: 1_796_400_000,
          observedAt: 1_796_001_000,
        },
      ],
    };
    expect(usageReportedPayloadSchema.parse(payload)).toEqual({ counting: 1, ...payload });
  });

  it('reads an empty report as empty lists, so an older or partial runner still parses', () => {
    expect(usageReportedPayloadSchema.parse({})).toEqual({
      counting: 1,
      tokens: [],
      tools: [],
      limits: [],
    });
  });

  it('keeps a tool whose errors the agent does not report as unknown, not zero', () => {
    const parsed = usageToolBucketSchema.parse({ source: 's', hour: 0, tool: 'shell', calls: 2 });
    expect(parsed.errors).toBeUndefined();
  });

  it('refuses an hour off the hour, a tool failing more than it ran, and a percent past 100', () => {
    expect(usageTokensBucketSchema.safeParse({ ...tokens, hour: tokens.hour + 1 }).success).toBe(
      false,
    );
    expect(
      usageToolBucketSchema.safeParse({ source: 's', hour: 0, tool: 'Bash', calls: 1, errors: 2 })
        .success,
    ).toBe(false);
    expect(
      usageLimitSampleSchema.safeParse({ window: 'five_hour', usedPercent: 100.1, observedAt: 1 })
        .success,
    ).toBe(false);
  });

  it('refuses a model id longer than the column keeps', () => {
    const model = 'm'.repeat(USAGE_REPORT_LIMITS.model + 1);
    expect(usageTokensBucketSchema.safeParse({ ...tokens, model }).success).toBe(false);
  });
});

describe('the runner usage.reported payload', () => {
  const emitter = require('../../../scripts/emit-usage-report.cjs') as {
    outputPath: string;
    render: () => string;
    STRUCTS: [string, string, string, [string, string, string, boolean][]][];
  };
  const schemas = {
    usageTokensBucketSchema,
    usageToolBucketSchema,
    usageLimitSampleSchema,
    usageReportedPayloadSchema,
  } as const;

  it('names every key of each schema, the optional ones left out when empty', () => {
    for (const [, , schemaName, fields] of emitter.STRUCTS) {
      const schema = schemas[schemaName as keyof typeof schemas];
      const shape = ('shape' in schema ? schema.shape : schema.def.in.shape) as Record<
        string,
        { safeParse: (value: unknown) => { success: boolean } }
      >;
      expect(fields.map(([json]) => json)).toEqual(Object.keys(shape));
    }
  });

  it('writes the windows the schema allows', () => {
    for (const window of PLAN_LIMIT_WINDOWS) expect(emitter.render()).toContain(`"${window}"`);
  });

  it('is the committed generation of this schema, so the host cannot drift from the API', () => {
    expect(readFileSync(emitter.outputPath, 'utf8')).toBe(emitter.render());
  });
});
