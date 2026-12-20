import { strToU8, zipSync } from 'fflate';
import { readSkillArchive } from '../infrastructure/skill-archive.util';

/**
 * An uploaded skill: a zip's limits held from its directory before anything
 * is inflated, and a symlink seen from its Unix mode, never followed. A zip
 * that slipped past here would be inflated whole into memory, or carry a link
 * the package reader cannot see.
 */
const SKILL = '---\nname: x\ndescription: d\n---\nSteps.';

describe('readSkillArchive', () => {
  it('reads a lone SKILL.md as the skill', () => {
    const read = readSkillArchive('SKILL.md', strToU8(SKILL));

    expect(read).toMatchObject({ ok: true, entries: [{ path: 'SKILL.md', symlink: false }] });
  });

  it('reads a zip’s files, its folder entries left out, named after the zip', () => {
    const zip = zipSync({ 'pdf/': {}, 'pdf/SKILL.md': strToU8(SKILL), 'pdf/a.md': strToU8('a') });
    const read = readSkillArchive('pdf-forms.zip', zip);

    expect(read.ok && read.entries.map((entry) => entry.path)).toEqual([
      'pdf/SKILL.md',
      'pdf/a.md',
    ]);
    expect(read.ok && read.fallbackName).toBe('pdf-forms');
  });

  it('marks an entry whose Unix mode is a symlink', () => {
    const zip = zipSync({
      'SKILL.md': strToU8(SKILL),
      link: [strToU8('/etc/passwd'), { os: 3, attrs: (0o120777 << 16) >>> 0 }],
    });
    const read = readSkillArchive('s.zip', zip);

    expect(read.ok && read.entries.find((entry) => entry.path === 'link')?.symlink).toBe(true);
  });

  it('refuses past the limits from the directory, before inflating', () => {
    const many = Object.fromEntries(
      Array.from({ length: 51 }, (_, i) => [`f${i}.md`, strToU8('x')]),
    );
    expect(readSkillArchive('s.zip', zipSync(many))).toMatchObject({
      ok: false,
      refusal: { reason: 'too-many-files', count: 51 },
    });

    const big = zipSync({ 'big.md': new Uint8Array(256 * 1024 + 1) }, { level: 9 });
    expect(big.byteLength).toBeLessThan(10_000);
    expect(readSkillArchive('s.zip', big)).toMatchObject({
      ok: false,
      refusal: { reason: 'file-too-large', path: 'big.md' },
    });
  });

  it('stops inflating an entry that grows past the size its directory declared', () => {
    const zip = zipSync(
      { 'SKILL.md': strToU8(SKILL), 'bomb.md': new Uint8Array(4 * 1024 * 1024) },
      { level: 9 },
    );
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    let at = zip.byteLength - 22;
    while (view.getUint32(at, true) !== 0x06054b50) at -= 1;
    let entry = view.getUint32(at + 16, true);
    for (let i = 0; i < view.getUint16(at + 10, true); i += 1) {
      const nameLength = view.getUint16(entry + 28, true);
      const name = new TextDecoder().decode(zip.subarray(entry + 46, entry + 46 + nameLength));
      if (name === 'bomb.md') view.setUint32(entry + 24, 100, true);
      entry +=
        46 + nameLength + view.getUint16(entry + 30, true) + view.getUint16(entry + 32, true);
    }

    const started = performance.now();
    const read = readSkillArchive('bomb.zip', zip);

    expect(read).toMatchObject({
      ok: false,
      refusal: { reason: 'file-too-large', path: 'bomb.md' },
    });
    expect(performance.now() - started).toBeLessThan(200);
  });

  it('refuses bytes that are not a zip', () => {
    expect(readSkillArchive('s.zip', strToU8('hello'))).toEqual({
      ok: false,
      refusal: { reason: 'not-an-archive' },
    });
  });
});
