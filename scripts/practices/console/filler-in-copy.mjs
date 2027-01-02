/**
 * The words and marks a model adds to a message by reflex, in every language. A
 * word that a message can also mean is not here: a screen is unlocked, and in
 * Spanish a file is sent with "Enviar".
 */
import { isCopy, languageOf, messagesIn } from '../support/messages.mjs';

/** The English ones, and the same said in Spanish. */
const WORDS = {
  en: [
    /\b(please|oops|sorry|learn more|no setup required|powered by ai)\b/i,
    /\b(seamless|effortless|powerful|leverage|supercharge)\w*/i,
    /^(submit|ok)$/i,
    // How to use the screen: `Click to edit`, not a `double-click` or `your clicks`.
    /(?<=^|[.:(] |, |\b(and|or|then) )click\b|^hover\b/i,
  ],
  es: [
    /\b(por favor|ups|lo siento|lo sentimos|perdona|perdón|disculpas?)\b/i,
    /\b(potente|sin esfuerzo|sin fricciones)\b/i,
    /^(aceptar|vale|ok)$|^(más información|saber más)\b/i,
    /\b(haz|haga) clic\b|^pasa (por encima|el (ratón|cursor))\b/i,
  ],
};

/** The same in every language. */
const MARKS = [
  /\w!|¡/,
  // A dash between clauses, or a hyphen in its place. A lone `—` is an empty value.
  /(?<=\S\s*)—|(?<=\S )--?(?= )/,
  /(?<=\S\s*)→$/,
  /\p{Emoji_Presentation}/u,
];

export default {
  rule: '.agents/rules/interface-design.md#Copy and decoration that read as generated',
  fix:
    'Take it out and say what is left: `This link expired. Request a new one.` A dash becomes a ' +
    'full stop or a colon, and a button names its result, `Create project`.',
  reads: isCopy,
  file(file) {
    const fillers = [...(WORDS[languageOf(file.path)] ?? []), ...MARKS];
    for (const { key, text, line } of messagesIn(file)) {
      const found = fillers.map((filler) => text.match(filler)?.[0]).filter(Boolean);
      if (found.length > 0) file.hit(line, `"${found.join('", "')}" in ${key}`);
    }
  },
};
