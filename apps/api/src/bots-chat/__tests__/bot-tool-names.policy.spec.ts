import { currentToolCalls, currentToolName } from '../domain/bot-tool-names.policy';

// What breaks these: a card raised under a tool's old name that runs as
// nothing ("there is no longer a tool …") once the tools are renamed, or runs
// with input its new tool reads differently.
describe('a tool stored under its old name', () => {
  it('names the tool that does its work now, and leaves any other name as it is', () => {
    expect(currentToolName('start_cloud_session')).toBe('sessions_start');
    expect(currentToolName('send_draft')).toBe('mail_send');
    expect(currentToolName('get_session')).toBe('get_session');
    expect(currentToolName('constructor')).toBe('constructor');
  });

  it('runs a host or cloud start as sessions_start in the place it named', () => {
    expect(currentToolCalls({ tool: 'start_session', input: { task: 't', folder: '/a' } })).toEqual(
      [{ tool: 'sessions_start', input: { task: 't', folder: '/a', where: 'host' } }],
    );
    expect(
      currentToolCalls({ tool: 'start_cloud_session', input: { task: 't', project_id: 'p' } }),
    ).toEqual([{ tool: 'sessions_start', input: { task: 't', project_id: 'p', where: 'cloud' } }]);
  });

  it('runs a batch of cloud starts as one start per session, each keeping the batch’s watch and wait', () => {
    const calls = currentToolCalls({
      tool: 'start_cloud_sessions',
      input: {
        sessions: [
          { task: 'a', project_id: 'p' },
          { task: 'b', project_id: 'q', name: 'B' },
        ],
        watch: false,
        wait_seconds: 30,
      },
    });
    expect(calls).toEqual([
      {
        tool: 'sessions_start',
        input: { task: 'a', project_id: 'p', where: 'cloud', watch: false, wait_seconds: 30 },
      },
      {
        tool: 'sessions_start',
        input: {
          task: 'b',
          project_id: 'q',
          name: 'B',
          where: 'cloud',
          watch: false,
          wait_seconds: 30,
        },
      },
    ]);
  });

  it('reads the source and the ids the merged reads and watches take now', () => {
    expect(currentToolCalls({ tool: 'read_session', input: { session_id: 's' } })).toEqual([
      { tool: 'sessions_read', input: { session_id: 's', from: 'log' } },
    ]);
    expect(
      currentToolCalls({
        tool: 'read_session_transcript',
        input: { session_id: 's', from: 'start' },
      }),
    ).toEqual([
      { tool: 'sessions_read', input: { session_id: 's', from: 'transcript', position: 'start' } },
    ]);
    expect(
      currentToolCalls({ tool: 'watch_milestone', input: { milestone_id: 'm', purpose: 'x' } }),
    ).toEqual([{ tool: 'plan_watch', input: { purpose: 'x', scope: 'milestone', id: 'm' } }]);
    expect(currentToolCalls({ tool: 'unwatch_project', input: { project_id: 'p' } })).toEqual([
      { tool: 'plan_unwatch', input: { scope: 'project', id: 'p' } },
    ]);
  });

  it('runs a call under today’s name as it was stored', () => {
    const call = { tool: 'mail_send', input: { account: 'a', plan: { to: [] } } };
    expect(currentToolCalls(call)).toEqual([call]);
  });
});
