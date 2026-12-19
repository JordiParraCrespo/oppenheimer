import { expect, test } from '@playwright/test';
import { signedUpContext } from '../../support/auth';
import {
  connectInstallation,
  createProject,
  pairHost,
  STUB_REPOSITORIES,
} from '../../support/sessions';

/**
 * Start session from a Plan task, on the real API: the session it starts is
 * named after the task's title, and stays so after the namer has had its turn
 * on the prompt. What breaks this: a start that leaves the name to the namer,
 * which titles it from the prompt (the stack's namer stub answers a title of
 * its own), so the sidebar and the task's card disagree. The cut and a name the
 * caller sends are the handler spec's
 * (`start-task-session.command-handler.spec.ts`).
 */
test.describe('Sessions started from a task', () => {
  test('are named after the task', async () => {
    test.slow();
    const { api } = await signedUpContext('tasksession');
    const hostId = await pairHost(api, 'Task box');
    const installationId = await connectInstallation(api);
    const projectId = await createProject(api, installationId);

    const created = await api.post('/api/v1/tasks', {
      data: { title: 'Biometric unlock', notes: 'Face ID on the lock screen', projectId },
    });
    expect(created.status(), await created.text()).toBe(201);
    const task = (await created.json()) as { id: string; status: string };

    const started = await api.post(`/api/v1/tasks/${task.id}/sessions`, {
      headers: { 'Idempotency-Key': `e2e-task-${Date.now()}` },
      data: {
        session: {
          hostId,
          agent: 'claude-code',
          checkouts: [{ installationId, githubRepoId: STUB_REPOSITORIES.mobile.githubRepoId }],
          prompt: 'Biometric unlock\n\nFace ID on the lock screen',
        },
        seenStatus: task.status,
      },
      failOnStatusCode: false,
    });
    expect(started.status(), await started.text()).toBe(201);
    const { sessionId } = (await started.json()) as { sessionId: string };

    const session = await api.get(`/api/v1/sessions/${sessionId}`);
    expect(session.status()).toBe(200);
    expect(((await session.json()) as { name: string }).name).toBe('Biometric unlock');
  });
});
