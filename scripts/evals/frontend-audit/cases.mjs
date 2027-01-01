import { join } from 'node:path';
import { Checkout } from '../../lib/checkout.mjs';

const HERE = new Checkout(import.meta.dirname);

export const loadCases = () => HERE.json('cases.json');

/** Holds the files of a case, each at the path in the repository that it is laid at. */
export const caseFolder = (id) => HERE.path(join('cases', id));
export const caseFiles = (id) => new Checkout(caseFolder(id)).filesUnder();
