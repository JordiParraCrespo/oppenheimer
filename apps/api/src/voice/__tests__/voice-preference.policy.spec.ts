import { chosenFirst } from '../domain/voice-preference.policy';

const groq = { id: 'groq' };
const openai = { id: 'openai' };
const elevenlabs = { id: 'elevenlabs' };

/** What breaks this: the workspace's choice tried last, or the only one tried. */
describe('chosenFirst', () => {
  it('tries the chosen provider first and keeps the others after it in their order', () => {
    expect(chosenFirst([groq, openai, elevenlabs], 'elevenlabs')).toEqual([
      elevenlabs,
      groq,
      openai,
    ]);
  });

  it('keeps the usual order when nothing is chosen, or what was chosen is not there', () => {
    expect(chosenFirst([groq, openai], null)).toEqual([groq, openai]);
    expect(chosenFirst([groq, openai], 'elevenlabs')).toEqual([groq, openai]);
  });
});
