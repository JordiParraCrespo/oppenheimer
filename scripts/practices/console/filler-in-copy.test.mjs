import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linesIn } from '../support/harness.mjs';
import practice from './filler-in-copy.mjs';

/** The messages that are a hit, of these in one language. */
function fillers(language, messages) {
  const text = JSON.stringify({ ...messages }, null, 2);
  const lines = linesIn(practice, `packages/translations/${language}/tasks.json`, text);
  return lines.map((line) => messages[line - 2]);
}
/** That every message is a hit. */
const areFillers = (language, messages) => assert.deepEqual(fillers(language, messages), messages);
/** That none is. */
const pass = (language, messages) => assert.deepEqual(fillers(language, messages), []);

test('words that say nothing are hits, in each language', () => {
  areFillers('en', ['Please sign in again.', 'Oops', 'Sorry, that failed.', 'Simple but powerful']);
  areFillers('es', ['Inicia sesión, por favor.', 'Lo sentimos', 'Simple pero potente']);
});

test('a button that does not name its result is a hit, and the same word in a sentence is not', () => {
  areFillers('en', ['Submit', 'OK', 'Learn more']);
  areFillers('es', ['Aceptar', 'Más información']);
  pass('en', ['Submit for review', 'The agent will submit a pull request.']);
  pass('es', ['Enviar', 'No hay más información de este host.']);
});

test('telling people to click is a hit, and a double-click or a count of clicks is not', () => {
  areFillers('en', ['Click to edit', 'Open the menu, then click Rename.', 'Hover for details']);
  areFillers('es', ['Haz clic para editar']);
  pass('en', ['Double-click to zoom in.', 'Your clicks and keys reach it.', 'One click a day']);
  pass('es', ['Doble clic para acercar.', 'Sin escribir, hacer clic ni desplazarte']);
});

test('a dash between clauses is a hit, and an empty value, a range or a signature is not', () => {
  areFillers('en', ['Token expired — generate a new one.', 'It is offline - try later.']);
  pass('en', ['—', '{{from}}–{{to}} of {{total}}', '— The Oppenheimer team', 'Run `opp --json`']);
});

test('an exclamation mark, an emoji and an arrow at the end are hits, and an arrow in a path is not', () => {
  areFillers('en', ['Task created!', 'All set 🎉', 'See the board →']);
  areFillers('es', ['¡Tarea creada!']);
  pass('en', ['Settings → Mail', '→']);
});
