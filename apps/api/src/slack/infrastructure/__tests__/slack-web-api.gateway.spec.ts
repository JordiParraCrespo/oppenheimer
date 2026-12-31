import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SLACK_BOT_NAME_MAX, SLACK_TEAM_NAME_MAX } from '../../domain/slack-account.entity';
import { SlackWebApiGateway } from '../slack-web-api.gateway';

const ACCESS = { botToken: 'xoxb-secret', bucket: 'app:T1:U1' };
const MESSAGE = { channel: 'C1', text: 'hi', threadTs: null };

const gateway = () =>
  new SlackWebApiGateway(new ConfigService({ 'slack.apiUrl': 'https://slack.com/api' }));

const answering = (body: unknown) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body))),
  );

afterEach(() => vi.unstubAllGlobals());

// Regression: text we did not write (a network error's, which can quote the
// request, or Slack's own) in the `detail` the public answer carries.
describe('what a failed Slack call says', () => {
  const failure = new TypeError('connect failed for xoxb-secret');

  it('names the method Slack did not answer, and keeps why as the cause', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(failure));
    await expect(gateway().post(ACCESS, MESSAGE)).rejects.toMatchObject({
      code: 'SLACK_006',
      detail: 'Slack did not answer chat.postMessage',
      cause: failure,
    });
  });

  it('says a file was not handed over, and keeps why as the cause', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(failure));
    const url = 'https://files.slack.com/files-pri/T1-F1/a.png';
    await expect(gateway().download(ACCESS, url, 1024)).rejects.toMatchObject({
      code: 'SLACK_006',
      detail: 'Slack did not hand over a file',
      cause: failure,
    });
  });

  it("repeats Slack's error code, and nothing that is not shaped like one", async () => {
    answering({ ok: false, error: 'channel_not_found' });
    await expect(gateway().post(ACCESS, MESSAGE)).rejects.toMatchObject({
      detail: 'Slack refused chat.postMessage: channel_not_found',
      extensions: { upstreamCode: 'channel_not_found' },
    });

    answering({ ok: false, error: 'No such channel for xoxb-secret' });
    await expect(gateway().post(ACCESS, MESSAGE)).rejects.toMatchObject({
      detail: 'Slack refused chat.postMessage: unknown_error',
      extensions: { upstreamCode: 'unknown_error' },
    });
  });
});

describe('a call Slack refuses for the app’s token', () => {
  // What breaks it: the app told apart from one that lacks a scope by nothing, or a dead token read as Slack down.
  it.each(['missing_scope', 'token_revoked'])('is SLACK_004 and carries %s', async (error) => {
    answering({ ok: false, error });
    await expect(
      gateway().react(ACCESS, { channel: 'C1', ts: '1.1', name: 'eyes' }, true),
    ).rejects.toMatchObject({ code: 'SLACK_004', extensions: { upstreamCode: error } });
  });
});

describe('connecting an app Slack has not named yet', () => {
  // What breaks it: a name longer than its column, so an app that Slack knows cannot be connected.
  it('cuts the names Slack gives to what their columns hold', async () => {
    answering({
      ok: true,
      team_id: 'T1',
      user_id: 'U1',
      bot_id: 'B1',
      team: 't'.repeat(201),
      user: 'u'.repeat(201),
    });
    const { teamName, botName } = await gateway().identify('xoxb-long-names');
    expect({ team: teamName.length, bot: botName.length }).toEqual({
      team: SLACK_TEAM_NAME_MAX,
      bot: SLACK_BOT_NAME_MAX,
    });
  });

  // What breaks this: one bucket for tokens that end alike, so one person's limit stops another's connect.
  it('pauses a token Slack limited, and not another one', async () => {
    const identity = { ok: true, team_id: 'T1', user_id: 'U1', bot_id: 'B1' };
    const fetch = vi
      .fn(async () => new Response(JSON.stringify(identity)))
      .mockResolvedValueOnce(new Response('{}', { status: 429, headers: { 'retry-after': '30' } }));
    vi.stubGlobal('fetch', fetch);
    const slack = gateway();
    await expect(slack.identify('xoxb-one-same')).rejects.toMatchObject({ code: 'SLACK_007' });
    await expect(slack.identify('xoxb-one-same')).rejects.toMatchObject({ code: 'SLACK_007' });
    expect(fetch).toHaveBeenCalledTimes(1);
    await expect(slack.identify('xoxb-two-same')).resolves.toMatchObject({ teamId: 'T1' });
  });
});
