import { BotsLanding } from './bots-landing-greeting/bots-landing-greeting';

/** `/bots`: the first bot's chat when there is one, else the greeting that makes it. */
export function BotsLandingScreen() {
  return <BotsLanding />;
}
