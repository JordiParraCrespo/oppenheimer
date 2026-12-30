import { AgentMark } from '@oppenheimer/design-system-web';
import { AudioLines, MapPin } from '@oppenheimer/design-system-web/icons';
import { isBotProvider, type ModelProvider } from '@oppenheimer/shared/schemas/model-provider';
import { botProviderMark } from '../../../lib/bot-engine';

/**
 * A provider's mark. One that only hears and speaks (Groq, ElevenLabs) has no
 * agent mark, and is drawn with a sound wave; Google Places, a key a bot's
 * tools call with, with a map pin.
 */
export function ModelProviderMark({ provider }: { provider: ModelProvider }) {
  if (isBotProvider(provider)) {
    return <AgentMark agent={botProviderMark(provider)} className="size-4" />;
  }
  if (provider === 'google_places') {
    return <MapPin aria-hidden className="size-4 text-fg-subtle" />;
  }
  return <AudioLines aria-hidden className="size-4 text-fg-subtle" />;
}
