/** One entry of the inventory's `tools` that names a tool. */
interface ReportedTool {
  name: string;
  /** The runner found it: the entry carries a non-empty `path`. */
  found: boolean;
}

/**
 * What a host's inventory says about the tools its runner probed for, read
 * off the `tools` the facts carry. Both readings answer null when there is no
 * inventory to read (no capabilities, or capabilities with no `tools` list),
 * which the cloud and launch checks take as "not ruled out", and a list,
 * possibly empty, once the runner has reported one. Entries keep the
 * inventory's order and duplicates; one with no string `name` is skipped.
 */
function reportedToolsOf(capabilities: unknown): ReportedTool[] | null {
  if (typeof capabilities !== 'object' || capabilities === null) return null;
  const tools: unknown = Reflect.get(capabilities, 'tools');
  if (!Array.isArray(tools)) return null;
  return tools.flatMap((tool: unknown): ReportedTool[] => {
    if (typeof tool !== 'object' || tool === null) return [];
    const name: unknown = Reflect.get(tool, 'name');
    if (typeof name !== 'string') return [];
    const path: unknown = Reflect.get(tool, 'path');
    return [{ name, found: typeof path === 'string' && path !== '' }];
  });
}

/** The name of every tool the runner probed for, found or not; null with no inventory. */
export function probedToolsOf(capabilities: unknown): string[] | null {
  return reportedToolsOf(capabilities)?.map((tool) => tool.name) ?? null;
}

/** The name of every tool the runner found on the host; null with no inventory. */
export function installedToolsOf(capabilities: unknown): string[] | null {
  return reportedToolsOf(capabilities)?.flatMap((tool) => (tool.found ? [tool.name] : [])) ?? null;
}
