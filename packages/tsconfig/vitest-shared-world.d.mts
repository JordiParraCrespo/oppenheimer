/** What the files of one worker share when they share a module graph. */
export interface SharedWorld {
  env: Record<string, string | undefined>;
  globals: Map<string, unknown>;
}
export declare function snapshotWorld(): SharedWorld;
/** Puts back everything a file changed, and answers what had leaked. */
export declare function restoreWorld(world: SharedWorld): string[];
export declare function leakError(leaks: string[]): Error;
/** For a setup file: puts the world back after each file and fails the file that changed it. */
export declare function guardSharedWorld(forget?: (world: SharedWorld) => void): void;
