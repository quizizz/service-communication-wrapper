const { startServer, json } = require('../helpers/server');
const { target, mod, HttpCommunication } = require('../helpers/target');

const describeIf = target.breaker === 'none' ? describe.skip : describe;

let server;
beforeAll(async () => { server = await startServer(); });
afterAll(async () => { await server.close(); });
beforeEach(() => server.reset());

const store = { getStore: () => ({ traceId: 't' }) };
// plain clients keep the wrapper defaults (no axiosConfig) so that a 5xx becomes a QError
const axiosConfig = target.mode === 'keepalive' ? { axiosConfig: { timeout: 2000 } } : {};
const make = (extra = {}) => new HttpCommunication({ name: 'cb', contextStorage: store, ...axiosConfig, ...extra });

describeIf('circuit breaker', () => {
  it('without circuitBreakerConfig: off when opt-in, on when default-on', async () => {
    server.reply((req, res) => json(res, 500, { error: 'boom' }));
    const client = make();
    await expect(client.get(`${server.url}/a`)).rejects.toMatchObject({ name: 'QuizizzError' });
    const second = await client.get(`${server.url}/a`).catch((e) => e);
    if (target.breaker === 'opt-in') {
      expect(second.name).toBe('QuizizzError');
      expect(server.requests).toHaveLength(2);
    } else {
      expect(second.message).toBe('circuit open');
      expect(server.requests).toHaveLength(1);
    }
  });

  it('with circuitBreakerConfig: one failure opens the circuit (default 90% threshold)', async () => {
    server.reply((req, res) => json(res, 500, { error: 'boom' }));
    const client = make({ circuitBreakerConfig: {} });
    await expect(client.get(`${server.url}/a`)).rejects.toMatchObject({ message: 'boom' });
    const err = await client.post(`${server.url}/b`, { body: { x: 1 } }, { 'X-H': '1' }).catch((e) => e);
    expect(err).toBeInstanceOf(mod.CircuitOpenError);
    expect(err.message).toBe('circuit open');
    expect(err).toMatchObject({ method: 'post', route: `${server.url}/b`, request: { body: { x: 1 } }, headers: { 'X-H': '1' } });
    expect(server.requests).toHaveLength(1);
  });

  it('successful responses pass through the breaker', async () => {
    server.reply((req, res) => json(res, 200, { v: 1 }));
    const client = make({ circuitBreakerConfig: {} });
    await expect(client.get(`${server.url}/ok`, { query: { a: '1' } })).resolves.toEqual({ v: 1 });
    expect(server.last().url).toBe('/ok?a=1');
  });

  it('disable: true turns it off', async () => {
    server.reply((req, res) => json(res, 500, { error: 'boom' }));
    const client = make({ circuitBreakerConfig: { disable: true } });
    await client.get(`${server.url}/a`).catch(() => {});
    await expect(client.get(`${server.url}/a`)).rejects.toMatchObject({ name: 'QuizizzError' });
    expect(server.requests).toHaveLength(2);
  });

  it('options.timeout rejects slow calls', async () => {
    server.reply((req, res) => setTimeout(() => json(res, 200, {}), 300));
    const client = make({ circuitBreakerConfig: { options: { timeout: 50 } } });
    await expect(client.get(`${server.url}/slow`)).rejects.toThrow(/Timed out after 50ms/);
  });

  it('a custom fallbackFunction gets the request and the error', async () => {
    server.reply((req, res) => json(res, 500, { error: 'boom' }));
    const calls = [];
    const client = make({
      circuitBreakerConfig: {
        fallbackFunction: (req, error) => { calls.push([req, error.message]); return { fallback: true }; },
      },
    });
    await expect(client.get(`${server.url}/f`, { query: { a: '1' } })).resolves.toEqual({ fallback: true });
    // headers: {} here, undefined in v0.0.23 (its get() had no default)
    expect(calls).toHaveLength(1);
    expect(calls[0][0]).toMatchObject({ method: 'get', route: `${server.url}/f`, request: { query: { a: '1' } } });
    expect(calls[0][1]).toBe('boom');
  });

  it('metricsRegistry registers opossum metrics in the given prom-client registry', async () => {
    // eslint-disable-next-line global-require
    const { Registry } = require('prom-client');
    const registry = new Registry();
    const client = make({ circuitBreakerConfig: { metricsRegistry: registry } });
    await client.get(`${server.url}/m`);
    const text = await registry.metrics();
    expect(text).toMatch(/circuit/);
    expect(text).toMatch(/success/);
    expect(client.metrics).toBeDefined();
    if (client.metrics.clear) client.metrics.clear();
  });
});
