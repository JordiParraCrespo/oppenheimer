#!/usr/bin/env node
/**
 * The frontend layout contract, checked. Everything here is a rule that broke
 * in a project built from this starter once it was left to prose:
 *
 *  - a module of the console and a feature of the phone app are named after a
 *    module of the kernel or of the app's product package (or are on the app's
 *    short allowlist), never after a screen
 *  - a module, directly under `apps/web/src`, holds units and what they share; a
 *    folder is entered through the file with its name, and hooks, helpers,
 *    dialogs and specs have a place each (`module-layout.mjs`)
 *  - a feature holds only the kind directories, and a kind directory holds
 *    files, never a sub-directory; so does a concern of a platform kit
 *  - a file is what its kind directory says: a hook's own name in `hooks/`, no
 *    markup in `lib/`; in an app also a spec in `__tests__/`, a dialog in `dialogs/`
 *  - in both apps, what is handed what it shows calls no hook that reads
 *    (`reading-hooks.mjs`)
 *  - nothing in the console calls one of React's effects (`react-effects.mjs`)
 *  - a route file composes; past 120 lines it contains
 *  - the console's ground and page frame are the shell's: no screen paints
 *    the ground, draws `EditorPage` or rebuilds the frame by hand
 *  - an app never re-creates a file the platform kit already ships
 *  - every workspace package carries a README.md and an AGENTS.md, every
 *    frontend app, `packages/frontend` and each platform kit an
 *    ARCHITECTURE.md, and every AGENTS.md points at a rule file
 *
 * Each rule is a class in `structure/`, which says why; `structure/apps.mjs` is
 * what the apps and the kits are, and `structure/debt.mjs` what still breaks a rule.
 *
 * Run: pnpm check:structure
 */
import { RuleCheck } from '../../lib/rule-check.mjs';
import { counted } from '../../lib/text.mjs';
import { AppConfig } from './structure/app-config.mjs';
import { STRUCTURE_DEBT } from './structure/debt.mjs';
import { DeclaredUnits } from './structure/declared-units.mjs';
import { Features } from './structure/features.mjs';
import { FrontendTree } from './structure/frontend-tree.mjs';
import { KitConcerns } from './structure/kit-concerns.mjs';
import { KitCopies } from './structure/kit-copies.mjs';
import { LaterFailure } from './structure/later-failure.mjs';
import { ListReads } from './structure/list-reads.mjs';
import { ModuleLayout } from './structure/module-layout.mjs';
import { OneComponent } from './structure/one-component.mjs';
import { PackageDocuments } from './structure/package-documents.mjs';
import { PageFrame } from './structure/page-frame.mjs';
import { Polling } from './structure/polling.mjs';
import { QueryStateSlots } from './structure/query-state-slots.mjs';
import { QueryStaysHome } from './structure/query-stays-home.mjs';
import { ReactEffects } from './structure/react-effects.mjs';
import { ReadingHooks } from './structure/reading-hooks.mjs';
import { RouteLength } from './structure/route-length.mjs';
import { SharedQueries } from './structure/shared-queries.mjs';
import { SkeletonShape } from './structure/skeleton-shape.mjs';
import { SLAB_DEBT } from './structure/skeleton-slab-debt.mjs';
import { StrayCode } from './structure/stray-code.mjs';

export class FrontendStructure extends RuleCheck {
  name = 'Frontend structure';
  advice = 'See .agents/rules/frontend-architecture.md';
  rules = [
    Features,
    KitConcerns,
    ModuleLayout,
    DeclaredUnits,
    ReadingHooks,
    QueryStaysHome,
    RouteLength,
    AppConfig,
    KitCopies,
    StrayCode,
    OneComponent,
    PageFrame,
    SharedQueries,
    Polling,
    LaterFailure,
    QueryStateSlots,
    SkeletonShape,
    ReactEffects,
    ListReads,
    PackageDocuments,
  ];
  debt = STRUCTURE_DEBT;
  debtFile = 'scripts/checks/frontend/structure/debt.mjs';
  slabDebt = SLAB_DEBT;

  read() {
    return new FrontendTree(this.checkout, { slabDebt: this.slabDebt });
  }

  summary() {
    const { apps, packages } = this.tree;
    return `${counted(apps.length, 'app')} and ${counted(packages.length, 'package')} conform`;
  }
}

await FrontendStructure.runIfMain(import.meta.url);
