import { Injectable } from '@nestjs/common';
import type { ResourceDefinition } from './resource-definition';

/** One group of resources, as the role builder renders them. */
export interface ResourceGroup {
  group: string;
  resources: readonly ResourceDefinition[];
}

/**
 * Every resource the application has declared, collected at boot.
 *
 * A feature module registers its own declaration through
 * `AuthzModule.forFeature`; the catalog endpoint the role builder renders and
 * the access-grant command read from here.
 *
 * Registration is idempotent by subject so a module imported twice does not
 * duplicate entries, but a *conflicting* redeclaration throws — two modules
 * disagreeing about what `Project` means is a bug, not a merge.
 */
@Injectable()
export class ResourceRegistry {
  private readonly resources = new Map<string, ResourceDefinition>();

  register(definition: ResourceDefinition): void {
    const existing = this.resources.get(definition.subject);
    if (existing && existing !== definition) {
      // allow(plain-error): two modules that declare one subject stop the start, before any client
      throw new Error(
        `Resource "${definition.subject}" is already registered with a different definition`,
      );
    }
    this.resources.set(definition.subject, definition);
  }

  registerAll(definitions: readonly ResourceDefinition[]): void {
    for (const definition of definitions) this.register(definition);
  }

  get(subject: string): ResourceDefinition | undefined {
    return this.resources.get(subject);
  }

  /**
   * Like {@link get}, but throws. Use from code that cannot proceed without the
   * declaration, so a missing one surfaces as a clear error rather than an
   * unfiltered query.
   */
  getOrThrow(subject: string): ResourceDefinition {
    const definition = this.resources.get(subject);
    if (!definition) {
      // allow(plain-error): a subject no module declares is a wiring fault that no client can act on
      throw new Error(
        `Resource "${subject}" is not registered. Declare it with defineResource() and pass it to AuthzModule.forFeature().`,
      );
    }
    return definition;
  }

  all(): readonly ResourceDefinition[] {
    return [...this.resources.values()].sort((a, b) => a.subject.localeCompare(b.subject));
  }

  /** Grouped and sorted, ready for the role builder. */
  byGroup(): readonly ResourceGroup[] {
    const groups = new Map<string, ResourceDefinition[]>();
    for (const resource of this.all()) {
      const bucket = groups.get(resource.group);
      if (bucket) bucket.push(resource);
      else groups.set(resource.group, [resource]);
    }
    return [...groups.entries()]
      .map(([group, resources]) => ({ group, resources }))
      .sort((a, b) => a.group.localeCompare(b.group));
  }

  knownRules(): readonly { action: string; subject: string }[] {
    return this.all().flatMap((resource) =>
      resource.actions.map((action) => ({
        action: action.name,
        subject: resource.subject,
      })),
    );
  }
}
