import { type ChatPermissionPrompt, permissionChoices } from '@oppenheimer/frontend-consumer';
import type { PermissionChoiceKind } from '@oppenheimer/shared/sessions';
import { describe, expect, it } from 'vitest';
import { permissionStatus } from '../session-chat/session-chat-send/lib/permission-copy';

/** The rows the card offers for an agent's dialog, and the line under them. */

const prompt = (
  options: Array<[PermissionChoiceKind, string]>,
  step = false,
): ChatPermissionPrompt => ({
  id: 'dialog',
  title: 'Run this command?',
  head: null,
  detail: [],
  options: options.map(([kind, label], index) => ({ kind, label, index, key: null })),
  cursor: 0,
  amendKey: null,
  step,
});

const words = (of: ChatPermissionPrompt) => permissionChoices(of).map((choice) => choice.words);

describe('permissionChoices', () => {
  // What breaks this: two rows that both read "Always allow", with nothing to
  // tell this conversation from every one after it.
  it('says what each "always" covers, in the agent\'s words after the card\'s own', () => {
    expect(
      words(
        prompt([
          ['once', 'Yes, run command'],
          [
            'always',
            "Yes, and always allow in this conversation for commands that start with 'touch'",
          ],
          [
            'always',
            "Yes, and always allow for commands that start with 'touch' (Persist to settings.json)",
          ],
          ['deny', 'No, cancel'],
        ]),
      ),
    ).toEqual([
      null,
      "In this conversation for commands that start with 'touch'",
      "For commands that start with 'touch' (Persist to settings.json)",
      null,
    ]);
  });

  it('adds no words where the agent has none of its own', () => {
    expect(
      words(
        prompt([
          ['once', 'Allow once'],
          ['always', 'Allow always'],
          ['deny', 'Reject'],
        ]),
      ),
    ).toEqual([null, null, null]);
    // What breaks this: an English "Deny" in a console in another language.
    const refused = prompt([
      ['decline', 'Deny'],
      ['decline', 'No, continue without running it'],
    ]);
    expect(words(refused)).toEqual([null, 'Continue without running it']);
    expect(
      words(
        prompt(
          [
            ['always', 'Confirm'],
            ['back', 'Cancel'],
          ],
          true,
        ),
      ),
    ).toEqual([null, null]);
  });
});

describe('permissionStatus', () => {
  const t = ((key: string) => key) as never;

  // What breaks this: "Esc to deny" over a step whose Escape only goes back,
  // or "Denied" once it has.
  it('says that Escape goes back where nothing on the dialog refuses', () => {
    const choices = permissionChoices(
      prompt(
        [
          ['always', 'Confirm'],
          ['back', 'Cancel'],
        ],
        true,
      ),
    );
    const said = (picked: number | null, opening = false) =>
      permissionStatus({ choices, picked, opening, caution: false, agent: 'OpenCode' }, t);
    expect(said(null)).toBe('sessions.chat.permission.keysBack');
    expect(said(1)).toBe('sessions.chat.permission.keysBack');
    expect(said(0)).toBe('sessions.chat.permission.allowed');
    expect(said(0, true)).toBe('sessions.chat.permission.opening');
    expect(said(null, true)).toBe('sessions.chat.permission.keysBack');
  });

  // What breaks this: "stops here" over a refusal the agent goes on after.
  it('says that an agent carries on, refused by one that only skips the call', () => {
    const choices = permissionChoices(
      prompt([
        ['once', 'Allow once'],
        ['decline', 'Deny'],
      ]),
    );
    const said = (picked: number | null) =>
      permissionStatus({ choices, picked, opening: false, caution: false, agent: 'ZCode' }, t);
    expect(said(null)).toBe('sessions.chat.permission.keys');
    expect(said(1)).toBe('sessions.chat.permission.declined');
  });
});
