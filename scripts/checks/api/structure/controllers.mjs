import { basename } from 'node:path';
import { FileRule } from '../../../lib/rule-check.mjs';
import { SLICE_CONTROLLER } from './layout.mjs';

const LINE_CAP = 110;
const CLASS = /^@Controller\([\s\S]*?^export class (\w+)/m;

/**
 * Whether a controller has the words of its slice in their order. Where another module took that
 * name, it has its own module's in it: `FindAuthzCatalogHttpController` in `find-catalog`.
 */
const isNamedAfterSlice = (name, slice) =>
  new RegExp(`^${slice.replaceAll('-', '.*')}.*HttpController$`, 'i').test(name);

/** A controller dispatches and maps, and its class is named after its use case. */
export class Controllers extends FileRule {
  files() {
    return this.tree.moduleFiles.filter(({ path }) => SLICE_CONTROLLER.test(path));
  }

  *breachesIn(file) {
    const name = file.text.match(CLASS)?.[1];
    if (name && !isNamedAfterSlice(name, basename(file.path, '.http.controller.ts'))) {
      yield {
        kind: 'controller-not-named-after-slice',
        says: `its class is called ${name}. The generated client names the operation after the class, so it has the words of its slice: FindHostsHttpController in find-hosts`,
      };
    }
    if (file.lineCount > LINE_CAP) {
      yield {
        kind: 'controller-over-cap',
        says: `${file.lineCount} lines; a controller dispatches and maps (cap ${LINE_CAP}). The work belongs in the handler`,
      };
    }
  }
}
