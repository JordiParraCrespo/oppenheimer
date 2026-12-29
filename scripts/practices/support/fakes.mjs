/** The typed fakes that the API's specs share: what makes each one, and the type it stands for. */

export const isSupport = (path) => path.endsWith('.spec-support.ts');

/** Where each typed fake is, by the type it stands for: what `fakeOf<X>` is called for, and in what. */
export function typedFakes(tree) {
  const fakes = new Map();
  for (const path of tree.list('apps/api/src/').filter(isSupport)) {
    let maker = '';
    const text = tree.read(path) ?? '';
    for (const [, declared, faked] of text.matchAll(/function (\w+)|fakeOf<\s*(\w+)/g)) {
      if (declared) maker = declared;
      else fakes.set(faked, `\`${maker}\` from ${path}`);
    }
  }
  return fakes;
}

/** A port may be faked over its class: the fake of `LocaleResolver` stands for `LocaleResolverPort`. */
export const fakeFor = (type, fakes) => fakes.get(type) ?? fakes.get(type.replace(/Port$/, ''));
