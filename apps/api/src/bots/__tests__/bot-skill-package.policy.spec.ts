import { parse } from 'yaml';
import {
  readSkillPackage as readWith,
  type SkillPackageEntry,
} from '../domain/skills/bot-skill-package.policy';

/**
 * Reading a skill folder written elsewhere: the Agent Skills layout, read
 * within the limits, refused whole rather than trimmed. A package that slips
 * past a limit here is installed in part, or with a file that leaves its
 * folder.
 */
const readSkillPackage = (entries: readonly SkillPackageEntry[], fallbackName?: string) =>
  readWith(entries, parse, fallbackName);

const text = (path: string, content: string): SkillPackageEntry => ({
  path,
  bytes: new TextEncoder().encode(content),
  symlink: false,
});

const SKILL = `---
name: PDF Forms
description: >
  Fill PDF forms from a table of values.
  Use it when the person sends a form.
disable-model-invocation: true
---

# Filling a form

1. Read the form's fields with \`scripts/fields.py\`.
`;

describe('readSkillPackage', () => {
  it('reads the front matter, the body and the other files, in path order', () => {
    const result = readSkillPackage([
      text('scripts/fields.py', 'print(1)\n'),
      text('SKILL.md', SKILL),
      text('references/forms.md', '# Forms\n'),
    ]);

    expect(result.ok && result.package).toMatchObject({
      name: 'pdf-forms',
      description: 'Fill PDF forms from a table of values. Use it when the person sends a form.',
      body: "# Filling a form\n\n1. Read the form's fields with `scripts/fields.py`.",
      userInvocable: true,
      modelInvocable: false,
      files: [
        { path: 'references/forms.md', content: '# Forms\n', size: 8 },
        { path: 'scripts/fields.py', content: 'print(1)\n', size: 9 },
      ],
    });
  });

  it('takes off the one folder a zip of the folder puts everything in', () => {
    const result = readSkillPackage([
      text('pdf/SKILL.md', SKILL),
      text('pdf/references/forms.md', '# Forms\n'),
    ]);

    expect(result.ok && result.package.files.map((file) => file.path)).toEqual([
      'references/forms.md',
    ]);
  });

  it('skips the folder entries an archive carries', () => {
    const dir = (path: string): SkillPackageEntry => ({
      path,
      bytes: new Uint8Array(),
      symlink: false,
    });
    const nested = readSkillPackage([
      dir('pdf/'),
      text('pdf/SKILL.md', SKILL),
      dir('pdf/scripts/'),
      text('pdf/scripts/a.py', 'x'),
    ]);
    const flat = readSkillPackage([
      text('SKILL.md', SKILL),
      dir('scripts/'),
      text('scripts/a.py', 'x'),
    ]);

    expect(nested.ok && nested.package.files.map((file) => file.path)).toEqual(['scripts/a.py']);
    expect(flat.ok && flat.package.files.map((file) => file.path)).toEqual(['scripts/a.py']);
  });

  it('refuses two entries that are one path', () => {
    expect(readSkillPackage([text('SKILL.md', SKILL), text('./SKILL.md', 'other')])).toEqual({
      ok: false,
      refusal: { reason: 'duplicate-path', path: 'SKILL.md' },
    });
  });

  it.each([
    ['a NUL in a path', 'a\u0000.md', 'unsafe-path'],
    ['a newline in a path', 'a\nb.md', 'unsafe-path'],
    ['a path over 512 characters', `r/${'a'.repeat(511)}.md`, 'path-too-long'],
    ['a twin that differs only in case', 'skill.md', 'duplicate-path'],
    ['a twin that differs only in its Unicode form', 'cafe\u0301.md', 'duplicate-path'],
  ])('refuses %s', (_, path, reason) => {
    const others = [text('SKILL.md', SKILL), text('caf\u00e9.md', 'x')];
    expect(readSkillPackage([...others, text(path, 'x')])).toMatchObject({
      ok: false,
      refusal: { reason },
    });
  });

  it('reads empty front matter as front matter', () => {
    const result = readSkillPackage([text('SKILL.md', '---\n---\nSteps.')], 'empty');

    expect(result).toMatchObject({ ok: false, refusal: { reason: 'no-description' } });
  });

  it('reads a switch written as a quoted word', () => {
    const result = readSkillPackage([
      text(
        'SKILL.md',
        '---\nname: q\ndescription: d\ndisable-model-invocation: "true"\nuser-invocable: "false"\n---\nSteps.',
      ),
    ]);

    expect(result.ok && result.package).toMatchObject({
      modelInvocable: false,
      userInvocable: false,
    });
  });

  it('names a skill whose front matter names none after its folder', () => {
    const result = readSkillPackage(
      [text('SKILL.md', '---\ndescription: Does it.\n---\nSteps.')],
      'Release Notes',
    );

    expect(result.ok && result.package.name).toBe('release-notes');
  });

  it('hashes the same files the same, whatever order they came in, and a changed byte differently', () => {
    const a = readSkillPackage([text('SKILL.md', SKILL), text('b.md', 'b')]);
    const b = readSkillPackage([text('b.md', 'b'), text('SKILL.md', SKILL)]);
    const c = readSkillPackage([text('SKILL.md', SKILL), text('b.md', 'c')]);

    const hash = (result: typeof a) => (result.ok ? result.package.contentHash : null);
    expect(hash(a)).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(hash(a)).toBe(hash(b));
    expect(hash(a)).not.toBe(hash(c));
  });

  it.each([
    [
      'a path that climbs out of the folder',
      [text('SKILL.md', SKILL), text('../x', 'x')],
      'unsafe-path',
    ],
    ['an absolute path', [text('SKILL.md', SKILL), text('/etc/x', 'x')], 'unsafe-path'],
    ['a Windows drive path', [text('SKILL.md', SKILL), text('C:\\x', 'x')], 'unsafe-path'],
    [
      'a backslash that climbs',
      [text('SKILL.md', SKILL), text('a\\..\\..\\x', 'x')],
      'unsafe-path',
    ],
    [
      'a symlink, wherever it points',
      [text('SKILL.md', SKILL), { ...text('link', 'SKILL.md'), symlink: true }],
      'symlink',
    ],
    ['no SKILL.md', [text('README.md', '# Hi')], 'no-skill-file'],
    ['a SKILL.md two folders down', [text('a/b/SKILL.md', SKILL)], 'no-skill-file'],
    ['nothing at all', [], 'empty'],
  ])('refuses %s', (_, entries, reason) => {
    expect(readSkillPackage(entries)).toEqual({
      ok: false,
      refusal: expect.objectContaining({ reason }),
    });
  });

  it('refuses a folder past 50 files, a file past 256 KB and a folder past 1 MB, saying how far', () => {
    const many = Array.from({ length: 50 }, (_, index) => text(`r/${index}.md`, 'x'));
    expect(readSkillPackage([text('SKILL.md', SKILL), ...many])).toEqual({
      ok: false,
      refusal: { reason: 'too-many-files', count: 51, max: 50 },
    });

    const big = text('r/big.md', 'x'.repeat(256 * 1024 + 1));
    expect(readSkillPackage([text('SKILL.md', SKILL), big])).toEqual({
      ok: false,
      refusal: { reason: 'file-too-large', path: 'r/big.md', size: 262145, max: 262144 },
    });

    const quarters = Array.from({ length: 5 }, (_, index) =>
      text(`r/${index}.md`, 'x'.repeat(250 * 1024)),
    );
    expect(readSkillPackage([text('SKILL.md', SKILL), ...quarters])).toEqual({
      ok: false,
      refusal: expect.objectContaining({ reason: 'too-large', max: 1024 * 1024 }),
    });
  });

  it('refuses a binary, whether its bytes or its extension say so', () => {
    const elf = {
      path: 'scripts/run',
      bytes: new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0, 1]),
      symlink: false,
    };
    const latin1 = {
      path: 'notes.txt',
      bytes: new Uint8Array([0x63, 0x61, 0x66, 0xe9]),
      symlink: false,
    };

    expect(readSkillPackage([text('SKILL.md', SKILL), elf])).toMatchObject({
      refusal: { reason: 'binary', path: 'scripts/run' },
    });
    expect(readSkillPackage([text('SKILL.md', SKILL), latin1])).toMatchObject({
      refusal: { reason: 'binary', path: 'notes.txt' },
    });
    expect(readSkillPackage([text('SKILL.md', SKILL), text('lib.so', 'text')])).toMatchObject({
      refusal: { reason: 'binary', path: 'lib.so' },
    });
  });

  it('counts the body in code points against the 10,000 cap, and refuses one over it', () => {
    const emoji = '😀'.repeat(10_000);
    expect(
      readSkillPackage([text('SKILL.md', `---\nname: long\ndescription: d\n---\n${emoji}`)]).ok,
    ).toBe(true);
    expect(
      readSkillPackage([text('SKILL.md', `---\nname: long\ndescription: d\n---\n${emoji}x`)]),
    ).toEqual({
      ok: false,
      refusal: { reason: 'body-too-long', length: 10_001, max: 10_000 },
    });
  });

  it('refuses a skill with no description, no body or front matter that is not YAML', () => {
    expect(readSkillPackage([text('SKILL.md', '---\nname: a\n---\nSteps.')])).toMatchObject({
      refusal: { reason: 'no-description' },
    });
    expect(
      readSkillPackage([text('SKILL.md', '---\nname: a\ndescription: d\n---\n')]),
    ).toMatchObject({
      refusal: { reason: 'no-body' },
    });
    expect(readSkillPackage([text('SKILL.md', '---\n- a\n- b\n---\nSteps.')])).toMatchObject({
      refusal: { reason: 'front-matter' },
    });
    expect(readSkillPackage([text('SKILL.md', '---\nname: [a\n---\nSteps.')])).toMatchObject({
      refusal: { reason: 'front-matter' },
    });
  });

  it('reads a file with a byte-order mark and Windows line ends', () => {
    const result = readSkillPackage([
      text('SKILL.md', '\uFEFF---\r\nname: crlf\r\ndescription: d\r\n---\r\nSteps.\r\n'),
    ]);

    expect(result.ok && result.package).toMatchObject({ name: 'crlf', body: 'Steps.' });
  });
});
