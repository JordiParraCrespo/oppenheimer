#!/usr/bin/env node
/**
 * The API module contract, checked. `apps/api` is a Domain-Driven Hexagon, and
 * a hexagon only holds if every module is cut the same way — otherwise the
 * layer a file belongs to becomes a matter of taste, and taste drifts.
 *
 * One shape, for every module, with no empty directories: a directory is
 * required only once it has something to hold, but what it may hold, and what
 * that file may be called, is fixed.
 *
 *  - a module's root carries its wiring and nothing else: the module, its DI
 *    tokens, its CASL resource
 *  - a mapper is in the layer it serves: the one that reads and writes rows in
 *    database/, the one that builds the answer in dtos/, a vendor's in
 *    infrastructure/
 *  - a module too large to read holds smaller ones in its `modules/`, each cut
 *    like any other and holding none itself
 *  - every other file lives in one of the layer directories of
 *    `structure/layout.mjs`, and its name says which layer it is in
 *  - a use case is a directory under commands/ or queries/, and every file in
 *    it is named after it, and so is its controller's class
 *  - there is no services/ bucket: a thing is domain logic, a port, an
 *    adapter, or a use case
 *  - an HTTP route is declared in a use-case controller, never anywhere else
 *  - a controller dispatches and maps; a handler orchestrates. Both have caps
 *  - a mapper translates between shapes and builds nothing of the domain's:
 *    it imports no domain event, and it has a cap too
 *  - a response DTO is built in a mapper: nowhere else constructs one or
 *    casts a value into one
 *  - a GET that answers a bare array names what keeps it small; a list the
 *    workspace grows is paged
 *  - time is worked out with `Time` and `Duration`: a raw `Date.now()` is read
 *    only in the files that `structure/clock-readers.mjs` names, and never added
 *    to or subtracted from
 *
 * Each rule is a class in `structure/`, which says why; `structure/layout.mjs` is
 * the shape itself, and `structure/ledger.mjs` what is known to break it.
 *
 * Run: pnpm check:api-structure
 */
import { RuleCheck } from '../../lib/rule-check.mjs';
import { ApiTree } from './structure/api-tree.mjs';
import { Clock } from './structure/clock.mjs';
import { CLOCK_READS } from './structure/clock-readers.mjs';
import { Controllers } from './structure/controllers.mjs';
import { Handlers } from './structure/handlers.mjs';
import { LayerFiles } from './structure/layer-files.mjs';
import { LEDGER } from './structure/ledger.mjs';
import { LedgerReasons } from './structure/ledger-reasons.mjs';
import { ListRoutes } from './structure/list-routes.mjs';
import { Mappers } from './structure/mappers.mjs';
import { ModuleFolders } from './structure/module-folders.mjs';
import { ModuleRoot } from './structure/module-root.mjs';
import { Responses } from './structure/responses.mjs';
import { Routes } from './structure/routes.mjs';
import { Slices } from './structure/slices.mjs';

export class ApiStructure extends RuleCheck {
  name = 'API structure';
  advice = 'See apps/api/ARCHITECTURE.md';
  rules = [
    ModuleRoot,
    ModuleFolders,
    LayerFiles,
    Slices,
    Controllers,
    Handlers,
    Mappers,
    Responses,
    Routes,
    ListRoutes,
    Clock,
    LedgerReasons,
  ];
  debt = LEDGER;
  debtFile = 'scripts/checks/api/structure/ledger.mjs';
  clockReads = CLOCK_READS;
  src = 'apps/api/src';

  read() {
    return new ApiTree(this.checkout, this.src, {
      ledger: this.debt,
      clockReads: this.clockReads,
    });
  }

  problems() {
    return this.checkout.has(this.src) ? super.problems() : [];
  }

  summary() {
    if (!this.tree) return 'apps/api is not part of this project';
    const owed = this.debt.length ? `, with ${this.debt.length} ledgered violations` : '';
    return `${this.tree.modules.length} modules conform${owed}`;
  }
}

await ApiStructure.runIfMain(import.meta.url);
