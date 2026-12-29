import { type StoredTexts, storedTexts } from '@oppenheimer/frontend-web';

/**
 * The message being written to each session's agent, kept while the person is
 * away from its chat (the kit's `storedTexts`), as New session keeps its task
 * and a bot's chat its draft: another session, a closed tab or a reload loses
 * no half-written message.
 */
export const sessionDrafts: StoredTexts = storedTexts('oppenheimer.session-draft.');
