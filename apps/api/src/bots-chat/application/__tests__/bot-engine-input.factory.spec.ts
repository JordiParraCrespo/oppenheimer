import { engineSteerOf } from '../turns/bot-engine-input.factory';

/**
 * The engine hands a steer back by its id once the model has it, and the
 * transcript places the message that id names: any other id loses the message.
 */
it('hands a steer to the engine under the message it came in', () => {
  expect(engineSteerOf({ turnId: 'turn-2', messageId: 'message-2', text: 'Stop' })).toEqual({
    id: 'message-2',
    text: 'Stop',
  });
});
