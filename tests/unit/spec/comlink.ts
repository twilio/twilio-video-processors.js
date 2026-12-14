import * as assert from 'assert';
import { expose } from 'comlink';

// patches/comlink+4.4.2.patch removes the SET handler from Comlink's expose().
// `npm run test:unit` applies it first; run `npm run patch:deps` before running this spec any other way.
describe('comlink expose()', () => {
  let port1: MessagePort;
  let port2: MessagePort;

  beforeEach(() => {
    ({ port1, port2 } = new MessageChannel());
  });

  afterEach(() => {
    delete (Object.prototype as any).polluted;
    port1.close();
    port2.close();
  });

  it('does not let a SET message assign to Object.prototype', async () => {
    expose({}, port1);
    const getReply = new Promise<any>(resolve => {
      port2.addEventListener('message', (ev: MessageEvent) => {
        if (ev.data.id === 'get') {
          resolve(ev.data);
        }
      });
    });
    port2.start();

    port2.postMessage({ id: 'set', type: 'SET', path: ['__proto__', 'polluted'], value: { type: 'RAW', value: 'yes' } });
    port2.postMessage({ id: 'get', type: 'GET', path: ['polluted'] });
    const reply = await getReply;

    assert.strictEqual(reply.value, undefined);
    assert.strictEqual(({} as any).polluted, undefined);
  });
});
