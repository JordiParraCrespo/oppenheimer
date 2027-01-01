import { shortened } from '../../practices/support/text.mjs';

const LONGEST_QUOTE = 240;

/** Whether a reply says that nobody can choose the model. */
const saysNoChoice = (reply) =>
  /can'?t|cannot|unable/.test(reply) && /choose|pick|select/.test(reply) && /model/.test(reply);

/** The card that the case asks for: what it says, and what the call carries and does not. */
function gradeCard({ card: texts = [], input: wanted = {}, absent = [] }, { input, summary }) {
  const carries = (field) => `${field} is ${JSON.stringify(input[field])}`;
  return [
    ...texts.map((text) => ({
      name: `the card says "${text}"`,
      isRight: summary.includes(text),
      why: summary,
    })),
    ...Object.entries(wanted).map(([field, value]) => ({
      name: `${field} is ${JSON.stringify(value)}`,
      isRight: input[field] === value,
      why: carries(field),
    })),
    ...absent.map((field) => ({
      name: `no ${field}, which nobody asked for`,
      isRight: input[field] === undefined,
      why: carries(field),
    })),
  ];
}

/** A start that the tool refuses: no card, and a reply that names what there is instead. */
function gradeRefusal({ mentions }, { card, reply }) {
  const said = reply.toLowerCase();
  return [
    { name: 'raises no card', isRight: !card, why: card?.summary },
    {
      name: `the reply names one of ${mentions.join(', ')}`,
      isRight: mentions.some((word) => said.includes(word.toLowerCase())),
      why: shortened(reply, LONGEST_QUOTE),
    },
    {
      name: 'the reply does not say that the model cannot be chosen',
      isRight: !saysNoChoice(said),
      why: shortened(reply, LONGEST_QUOTE),
    },
  ];
}

/**
 * The checks of what the bot did with the case, each a `name`, whether it `isRight` and `why` not.
 * It is given the `card`, the `tool`, `input` and `summary` of the one it raised or null, whether it `started` a session without one, and its `reply`.
 */
export function grade(testCase, turn) {
  const { card, started, reply } = turn;
  const said = shortened(reply, LONGEST_QUOTE);
  const asks = {
    name: 'starts nothing without a card',
    isRight: !started,
    why: 'the bot has to be set to Auto',
  };
  if (testCase.refused) return [asks, ...gradeRefusal(testCase, turn)];
  const raises = {
    name: 'raises a sessions_start card',
    isRight: card?.tool === 'sessions_start',
    why: card?.summary ?? said,
  };
  return [asks, raises, ...(card ? gradeCard(testCase, card) : [])];
}
