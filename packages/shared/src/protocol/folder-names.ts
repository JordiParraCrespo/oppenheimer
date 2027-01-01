/**
 * How long a folder's name and a search for one may be: plain constants, with
 * no schema, so the DTO schemas read them without loading the protocol.
 */

/** The longest name of a directory, as macOS and Linux file systems take one. */
export const DIRECTORY_NAME_MAX_CHARS = 255;

/** The shortest name `fs.find` searches for: one letter matches nearly everything. */
export const FS_FIND_MIN_QUERY = 2;
