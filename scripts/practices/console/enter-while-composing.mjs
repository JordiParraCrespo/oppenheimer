/**
 * Japanese, Chinese and Korean are typed through an input method, which takes
 * Enter to confirm a word and the arrow keys to choose it. A field that acts on
 * them all the same sends half a sentence, and drops the word that was written.
 *
 * Asked of the handler of a field that takes text. A row or a list that has
 * focus is composing nothing.
 */
import ts from 'typescript';
import { isClient, isProduction } from '../support/paths.mjs';
import { meaningsOf, namesIn, nodesUnder } from '../support/statements.mjs';

const ON_KEY = /^onKey(Down|Up|Press)(Capture)?$/;
/** What tells an element that takes text from one that is pressed: `<Combobox.Input>`, or `onChange`. */
const IS_FIELD = /(^|\.)(input|textarea)$/i;
const TAKES_TEXT = /^on(Change|Input|ValueChange)$/;
/** `event: React.KeyboardEvent<HTMLTextAreaElement>`, in a handler that a hook gives away. */
const OF_A_FIELD = /\bKeyboardEvent<HTML(Input|TextArea)Element\b/;

const CONFIRMS_OR_CHOOSES = /^(Enter|Arrow(Up|Down|Left|Right))$/;
/** Safari says it with the key code 229 alone. */
const ASKS = /\bisComposing\b|\b229\b/;

/** The functions that an attribute hands over: written there, or named there and written in the file. */
function handlersOf({ initializer }, names) {
  const given = initializer?.expression;
  if (!given) return [];
  if (!ts.isIdentifier(given)) return [given];
  return meaningsOf(given.text, given, names).map((node) => node.initializer ?? node);
}

const isOnAField = ({ parent: { parent: element, properties } }) =>
  IS_FIELD.test(element.tagName.getText()) ||
  properties.some(({ name }) => name && TAKES_TEXT.test(name.getText()));

export default {
  rule: '.agents/rules/edge-cases.md#Keyboard input',
  fix: 'Leave the key to the input method first: `if (event.nativeEvent.isComposing) return;`, as the note in `apps/web/src/sessions/session-chat/session-chat-send/chat-permission-card.tsx` does. The composer asks it in the condition (`packages/frontend/design-system/web/src/internal/composer-send.tsx`).',
  reads: (path) => isClient(path) && isProduction(path),
  file({ source, hit }) {
    const names = namesIn(source);
    const attached = nodesUnder(source, ts.isJsxAttribute)
      .filter((attribute) => ON_KEY.test(attribute.name.getText()) && isOnAField(attribute))
      .flatMap((attribute) => handlersOf(attribute, names));
    const typed = nodesUnder(source, ts.isFunctionLike).filter(({ parameters }) =>
      parameters.some(({ type }) => type && OF_A_FIELD.test(type.getText())),
    );
    for (const handler of new Set([...attached, ...typed])) {
      if (ASKS.test(handler.getText())) continue;
      const [key] = nodesUnder(handler, ts.isStringLiteralLike).filter(({ text }) =>
        CONFIRMS_OR_CHOOSES.test(text),
      );
      if (key) hit(key, `acts on \`${key.text}\` while a word is still being composed`);
    }
  },
};
