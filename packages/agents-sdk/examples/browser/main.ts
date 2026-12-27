import { ask, type ModelGateway } from './agent';
import { demoGateway } from './demo-gateway';

declare global {
  interface Window {
    /** Set by whatever embeds the page, before this script runs. */
    modelGateway?: ModelGateway;
  }
}

const CART = ['two lemons', 'a loaf of bread'];

const form = document.querySelector('form') as HTMLFormElement;
const answer = document.querySelector('output') as HTMLOutputElement;
const log = document.querySelector('pre') as HTMLPreElement;
const send = form.querySelector('[type=submit]') as HTMLButtonElement;
const stop = form.querySelector('[name=stop]') as HTMLButtonElement;

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const turn = new AbortController();
  const onStop = () => turn.abort();
  stop.addEventListener('click', onStop);
  send.disabled = true;
  stop.disabled = false;
  answer.textContent = '';
  log.textContent = '';
  const message = String(new FormData(form).get('message') ?? '');
  for await (const said of ask(window.modelGateway ?? demoGateway, message, CART, turn.signal)) {
    if (said.type === 'text.delta') answer.textContent += said.text;
    else log.textContent += `${JSON.stringify(said)}\n`;
  }
  stop.removeEventListener('click', onStop);
  send.disabled = false;
  stop.disabled = true;
});
