const SLOT = /\{\{([a-zA-Z][a-zA-Z0-9]*)\}\}/g;

/**
 * `template` with each `{{name}}` replaced by its value. A value is put in as
 * given, in one pass: what a person, a bot or a pull request wrote is never
 * read for slots of its own. A slot without a value is refused, naming
 * `templateId`, so a model is never sent a `{{name}}`.
 */
export function fillSlots(
  templateId: string,
  template: string,
  values: Readonly<Record<string, string>>,
): string {
  return template.replace(SLOT, (_slot, name: string) => {
    const value = values[name];
    if (value === undefined)
      throw new Error(`Prompt ${templateId} was given nothing for {{${name}}}.`);
    return value;
  });
}
