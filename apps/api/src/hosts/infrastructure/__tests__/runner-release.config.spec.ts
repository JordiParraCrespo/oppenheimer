import type { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import { RunnerReleaseConfig } from '../runner-release.config';

const SECRET = 'opr_reg_0123456789abcdefghijklmnopqrstuvwxyzABCDEFG';
const DIGEST = 'ab'.repeat(32);
const ACCOUNT = 'c83139e2-3c58-4a05-9cac-0ed47648f19b';

function release(overrides: Record<string, unknown> = {}): RunnerReleaseConfig {
  const values: Record<string, unknown> = {
    'hosts.controlPlaneUrl': 'https://app.oppenheimer.dev',
    'hosts.releaseBaseUrl': 'https://get.oppenheimer.dev/releases',
    'hosts.releaseChannel': 'stable',
    'hosts.installUrl': 'https://get.oppenheimer.dev/install.sh',
    'hosts.installSha256': DIGEST,
    ...overrides,
  };
  return new RunnerReleaseConfig({ get: (key: string) => values[key] } as unknown as ConfigService);
}

describe('RunnerReleaseConfig.installCommandFor', () => {
  it('passes the token as an environment assignment, never as an argument', () => {
    const command = release().installCommandFor(SECRET, ACCOUNT);

    // The assignment is on the pasted line; what `sh` and the installer
    // receive as argv is everything after `sh -s --`, and the token is not in it.
    expect(command).toContain(` OPPENHEIMER_REGISTRATION_TOKEN=${SECRET} sh -s -- `);
    const argv = command.slice(command.indexOf('sh -s --'));
    expect(argv).not.toContain(SECRET);
    expect(command).not.toContain('--token');
  });

  it('pins the download to HTTPS and TLS 1.2 or newer', () => {
    expect(release().installCommandFor(SECRET, ACCOUNT)).toMatch(
      /^curl --proto '=https' --tlsv1\.2 -fsSL https:\/\/get\.oppenheimer\.dev\/install\.sh \|/,
    );
  });

  it('leaves a plain-HTTP development installer unpinned, which --proto would refuse', () => {
    const command = release({
      'hosts.installUrl': 'http://localhost:3001/install.sh',
    }).installCommandFor(SECRET, ACCOUNT);
    expect(command).toMatch(/^curl -fsSL http:\/\/localhost:3001\/install\.sh \|/);
  });

  // Without it, a machine another account already paired cannot tell a re-run
  // of this command from a new account until the token is spent. In the
  // environment, never argv: an installer released before it stops on an
  // unknown flag and ignores an unknown variable.
  it('names the account the token pairs in the environment, and leaves out one a shell would misread', () => {
    const command = release().installCommandFor(SECRET, ACCOUNT);
    expect(command).toContain(
      `| OPPENHEIMER_REGISTRATION_ACCOUNT=${ACCOUNT} OPPENHEIMER_REGISTRATION_TOKEN=${SECRET} sh -s -- `,
    );
    expect(command.slice(command.indexOf('sh -s --'))).not.toContain(ACCOUNT);
    expect(release().installCommandFor(SECRET, 'x; rm -rf ~')).not.toContain('ACCOUNT=');
  });

  it('names the release base, and the channel only when it is not the default', () => {
    expect(release().installCommandFor(SECRET, ACCOUNT)).toContain(
      '--url https://app.oppenheimer.dev --release-base https://get.oppenheimer.dev/releases',
    );
    expect(release({ 'hosts.releaseChannel': 'beta' }).installCommandFor(SECRET, ACCOUNT)).toContain(
      '--channel beta',
    );
  });
});

describe('RunnerReleaseConfig.agentPromptFor', () => {
  const prompt = release().agentPromptFor(SECRET, ACCOUNT);

  it('asks which machine and which path before anything is run', () => {
    expect(prompt.indexOf('Before you run anything')).toBeLessThan(prompt.indexOf('Then run'));
    expect(prompt).toContain('is the one I mean');
    expect(prompt).toContain('--workspaces');
    // No terminal under an agent, so the installer installs only what
    // --agents names: the prompt has the person choose.
    expect(prompt.indexOf('--agents')).toBeLessThan(prompt.indexOf('Then run'));
  });

  it('carries the secret once, inside the install command', () => {
    expect(prompt.split(SECRET)).toHaveLength(2);
    expect(prompt).toContain(release().installCommandFor(SECRET, ACCOUNT));
  });

  it('quotes the installer digest when the deployment published one', () => {
    expect(prompt).toContain(DIGEST);
    expect(release({ 'hosts.installSha256': undefined }).agentPromptFor(SECRET, ACCOUNT)).not.toContain(
      'SHA-256',
    );
  });

  it('leaves the procedure to the installer and the runner', () => {
    // No error-code table, and no console action version 1 does not have.
    expect(prompt).not.toMatch(/[A-Z]+_\d{3}/);
    expect(prompt).not.toMatch(/console|Settings|unpair/i);
    expect(prompt).not.toMatch(/--yes|--no-deps/);
  });
});
