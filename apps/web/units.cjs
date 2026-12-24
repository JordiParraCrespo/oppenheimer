/**
 * What a folder unit of a module declares beyond its default, by its path
 * under `src/`. By default code outside a unit imports only its entry (the
 * file with the folder's name) and `<name>-skeleton`, and only the entry and
 * the hooks in the unit's `hooks/` read data or the router.
 *
 * - `exposes`: other files of the unit that code outside it may import, by
 *   their path in it (`hooks/use-runs-filters`).
 * - `reads`: private components that read data or the router themselves.
 *
 * `pnpm check:structure` fails an entry that names a unit or a file that is
 * not there.
 *
 * @type {Record<string, { exposes?: string[]; reads?: string[] }>}
 */
module.exports = {};
