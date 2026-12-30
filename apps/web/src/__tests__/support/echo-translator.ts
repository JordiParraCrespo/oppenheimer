import { createInstance, type TFunction } from 'i18next';

/**
 * A real `t` over an empty catalog, for a spec that reads which words were
 * asked for and with what: `echo` words the key and the values it was called
 * with, `undefined` when it was called with none.
 */
export function echoTranslator(
  echo: (key: string, values: Record<string, unknown> | undefined) => string = (key) => key,
): TFunction {
  const i18n = createInstance();
  void i18n.init({
    lng: 'en',
    initAsync: false,
    resources: {},
    parseMissingKeyHandler: (key, _defaultValue, options?: Record<string, unknown>) =>
      echo(key, options && Object.keys(options).length > 0 ? options : undefined),
  });
  return i18n.t;
}
