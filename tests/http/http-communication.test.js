const http = require('http');
const { AsyncLocalStorage } = require('async_hooks');
const { startServer, json, text } = require('../helpers/server');
const { target, HttpCommunication, makeClient } = require('../helpers/target');

const plain = target.mode === 'plain';
const keepalive = target.mode === 'keepalive';
const itIf = (cond) => (cond ? it : it.skip);

const ctx = {
  traceId: 'trace-123',
  userId: 'user-1',
  ab: 'ab-route',
  debug: 'true',
  requestContextToken: 'rct-1',
};

function storage(store) {
  return { getStore: () => store };
}

let server;

beforeAll(async () => {
  server = await startServer();
});

afterAll(async () => {
  await server.close();
});

beforeEach(() => server.reset());

describe('request building', () => {
  it('get() sends query params and returns the parsed body', async () => {
    server.reply((req, res) => json(res, 200, { hello: 'world' }));
    const client = makeClient({ contextStorage: storage(ctx) });

    const data = await client.get(`${server.url}/v1/items`, { query: { a: '1', b: 'x y' } });

    expect(data).toEqual({ hello: 'world' });
    expect(server.last().method).toBe('GET');
    expect(server.last().url).toBe('/v1/items?a=1&b=x+y');
  });

  it('get() without a request argument works', async () => {
    const client = makeClient({ contextStorage: storage(ctx) });
    await expect(client.get(`${server.url}/v1/items`)).resolves.toEqual({ ok: true });
    expect(server.last().url).toBe('/v1/items');
  });

  it('a query string already in the route is replaced by request.query (and dropped without one)', async () => {
    const client = makeClient({ contextStorage: storage(ctx) });
    await client.get(`${server.url}/v1/items?keep=1`, {});
    expect(server.last().url).toBe('/v1/items');
    await client.get(`${server.url}/v1/items?keep=1`, { query: { q: '2' } });
    expect(server.last().url).toBe('/v1/items?q=2');
  });

  it('array query values are joined with commas (URLSearchParams)', async () => {
    const client = makeClient({ contextStorage: storage(ctx) });
    await client.get(`${server.url}/v1/items`, { query: { ids: ['a', 'b'] } });
    expect(server.last().url).toBe('/v1/items?ids=a%2Cb');
  });

  it.each(['post', 'put', 'patch', 'delete'])('%s() sends a JSON body and the query', async (method) => {
    server.reply((req, res, rec) => json(res, 200, { echo: JSON.parse(rec.body || 'null') }));
    const client = makeClient({ contextStorage: storage(ctx) });

    const data = await client[method](`${server.url}/v1/thing`, { query: { q: '1' }, body: { n: 1, s: 'x' } });

    expect(data).toEqual({ echo: { n: 1, s: 'x' } });
    expect(server.last().method).toBe(method.toUpperCase());
    expect(server.last().url).toBe('/v1/thing?q=1');
    expect(server.last().headers['content-type']).toMatch(/^application\/json/);
  });

  it('a request without a body sends no body', async () => {
    const client = makeClient({ contextStorage: storage(ctx) });
    await client.post(`${server.url}/v1/thing`, { query: {} });
    expect(server.last().body).toBe('');
  });

  it('a pre-serialised string body is sent as is', async () => {
    const client = makeClient({ contextStorage: storage(ctx) });
    await client.put(`${server.url}/v1/thing`, { body: JSON.stringify({ a: 1 }) });
    expect(server.last().body).toBe('{"a":1}');
    expect(server.last().headers['content-type']).toMatch(/^application\/json/);
  });

  itIf(!target.requestRequired)('post() without a request argument sends an empty request', async () => {
    const client = makeClient({ contextStorage: storage(ctx) });
    await expect(client.post(`${server.url}/v1/thing`)).resolves.toEqual({ ok: true });
    expect(server.last().body).toBe('');
  });

  itIf(target.requestRequired)('post() without a request argument throws a TypeError (v0.0.x)', async () => {
    const client = makeClient({ contextStorage: storage(ctx) });
    await expect(client.post(`${server.url}/v1/thing`)).rejects.toThrow(TypeError);
  });
});

describe('headers', () => {
  it('forwards the request context as X-Q-* headers, plus per-call headers', async () => {
    const client = makeClient({ contextStorage: storage(ctx) });
    await client.get(`${server.url}/h`, {}, { 'X-Custom': 'c1' });
    const h = server.last().headers;
    expect(h['x-q-traceid']).toBe('trace-123');
    expect(h['x-q-userid']).toBe('user-1');
    expect(h['x-q-ab-route']).toBe('ab-route');
    expect(h['x-q-debug']).toBe('true');
    expect(h['x-custom']).toBe('c1');
    if (target.requestContextToken) {
      expect(h['x-q-request-context-token']).toBe('rct-1');
    } else {
      expect(h['x-q-request-context-token']).toBeUndefined();
    }
  });

  it('per-call headers override context headers', async () => {
    const client = makeClient({ contextStorage: storage(ctx) });
    await client.get(`${server.url}/h`, {}, { 'X-Q-USERID': 'override' });
    expect(server.last().headers['x-q-userid']).toBe('override');
  });

  it('works with a real AsyncLocalStorage', async () => {
    const als = new AsyncLocalStorage();
    const client = makeClient({ contextStorage: als });
    await als.run({ traceId: 'als-trace', userId: 'u2' }, () => client.get(`${server.url}/h`));
    expect(server.last().headers['x-q-traceid']).toBe('als-trace');
    expect(server.last().headers['x-q-userid']).toBe('u2');
  });

  it('without a context store, no X-Q-* headers are sent and per-call headers are dropped', async () => {
    const client = makeClient({ contextStorage: storage(undefined) });
    await client.get(`${server.url}/h`, {}, { 'X-Custom': 'c1' });
    const h = server.last().headers;
    expect(h['x-q-traceid']).toBeUndefined();
    expect(h['x-custom']).toBeUndefined();
  });

  it('without contextStorage at all, requests still work', async () => {
    const client = makeClient({});
    await expect(client.post(`${server.url}/h`, { body: { a: 1 } })).resolves.toEqual({ ok: true });
    expect(server.last().body).toBe('{"a":1}');
  });

  itIf(!target.traceFallbackThrows)('a context without traceId gets a random 64-hex trace id', async () => {
    const client = makeClient({ contextStorage: storage({ userId: 'u' }) });
    await client.get(`${server.url}/h`);
    expect(server.last().headers['x-q-traceid']).toMatch(/^[0-9a-f]{64}$/);
  });

  itIf(target.traceFallbackThrows)('a context without traceId throws (v0.0.11/12, keepalive-1.0 bug)', async () => {
    const client = makeClient({ contextStorage: storage({ userId: 'u' }) });
    await expect(client.get(`${server.url}/h`)).rejects.toThrow(TypeError);
  });

  it('axiosConfig.headers are sent with a context store', async () => {
    const client = makeClient({
      contextStorage: storage(ctx),
      axiosConfig: { headers: { 'Content-Type': 'application/json', 'User-Agent': 'scw-test' } },
    });
    await client.get(`${server.url}/h`);
    expect(server.last().headers['user-agent']).toBe('scw-test');
  });
});

describe('responses and errors', () => {
  it('4xx with an error body throws a QError carrying the upstream error', async () => {
    server.reply((req, res) => json(res, 404, { error: 'quiz not found', errorType: 'quiz.NOT_FOUND' }));
    const client = makeClient({ contextStorage: storage(ctx) });

    const err = await client.post(`${server.url}/q`, { query: { a: '1' }, body: { x: 1 } }).catch((e) => e);

    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe('QuizizzError');
    expect(err.message).toBe('quiz not found');
    expect(err.type).toBe('quiz.NOT_FOUND');
    expect(err.cause).toMatchObject({
      service: 'TestService',
      data: { error: 'quiz not found', errorType: 'quiz.NOT_FOUND' },
      request: { query: { a: '1' }, body: { x: 1 } },
      method: 'post',
      route: `${server.url}/q`,
      type: 'quiz.NOT_FOUND',
    });
    if (target.statusInCause) {
      expect(err.cause.status).toBe(404);
    }
  });

  it('4xx with a body but no errorType defaults the type to server.UKW', async () => {
    server.reply((req, res) => json(res, 400, { error: 'bad' }));
    const client = makeClient({ contextStorage: storage(ctx) });
    const err = await client.get(`${server.url}/q`).catch((e) => e);
    expect(err.type).toBe('server.UKW');
    expect(err.message).toBe('bad');
  });

  it('5xx without a body throws the UNKOWN_ERROR QError', async () => {
    server.reply((req, res) => { res.writeHead(503); res.end(); });
    const client = makeClient({ contextStorage: storage(ctx) });
    const err = await client.get(`${server.url}/q`).catch((e) => e);
    expect(err.name).toBe('QuizizzError');
    expect(err.message).toBe('Unknown internal service error');
    expect(err.type).toBe('TestService_internal_service.UNKOWN_ERROR');
    expect(err.cause).toMatchObject({ service: 'TestService', status: 503, text: 'Service Unavailable', method: 'get' });
  });

  it('a status above 504 rejects with an AxiosError', async () => {
    server.reply((req, res) => json(res, 520, { error: 'cf' }));
    const client = makeClient({ contextStorage: storage(ctx) });
    const err = await client.get(`${server.url}/q`).catch((e) => e);
    expect(err.isAxiosError).toBe(true);
    expect(err.response.status).toBe(520);
    expect(err.response.data).toEqual({ error: 'cf' });
  });

  it('with axiosConfig, a 4xx rejects the way the release always did', async () => {
    server.reply((req, res) => json(res, 429, { error: 'slow down', errorType: 'rate.LIMIT' }));
    const client = makeClient({ contextStorage: storage(ctx), axiosConfig: { timeout: 2000 } });
    const err = await client.get(`${server.url}/q`).catch((e) => e);
    if (plain) {
      // axiosConfig replaced validateStatus, so axios itself rejects
      expect(err.isAxiosError).toBe(true);
      expect(err.response.status).toBe(429);
      expect(err.response.data).toEqual({ error: 'slow down', errorType: 'rate.LIMIT' });
    } else {
      expect(err.name).toBe('QuizizzError');
      expect(err.type).toBe('rate.LIMIT');
    }
  });

  it('a non-JSON body is returned as a string', async () => {
    server.reply((req, res) => text(res, 200, '<html>hi</html>', 'text/html'));
    const client = makeClient({ contextStorage: storage(ctx) });
    await expect(client.get(`${server.url}/q`)).resolves.toBe('<html>hi</html>');
  });

  it('a 204 returns an empty string', async () => {
    server.reply((req, res) => { res.writeHead(204); res.end(); });
    const client = makeClient({ contextStorage: storage(ctx) });
    await expect(client.delete(`${server.url}/q`, {})).resolves.toBe('');
  });

  it('a timeout rejects with ECONNABORTED and a "timeout" message', async () => {
    server.reply((req, res) => setTimeout(() => json(res, 200, { late: true }), 300));
    const client = makeClient({ contextStorage: storage(ctx), axiosConfig: { timeout: 50 } });
    const err = await client.get(`${server.url}/slow`).catch((e) => e);
    expect(err.isAxiosError).toBe(true);
    expect(err.code).toBe('ECONNABORTED');
    expect(err.message).toContain('timeout');
  });

  it('a refused connection rejects with ECONNREFUSED', async () => {
    const tmp = http.createServer();
    await new Promise((r) => tmp.listen(0, '127.0.0.1', r));
    const { port } = tmp.address();
    await new Promise((r) => tmp.close(r));
    const client = makeClient({ contextStorage: storage(ctx) });
    const err = await client.get(`http://127.0.0.1:${port}/x`).catch((e) => e);
    expect(err.code).toBe('ECONNREFUSED');
  });

  it('an invalid route throws', async () => {
    const client = makeClient({ contextStorage: storage(ctx) });
    await expect(client.get('/relative/path')).rejects.toThrow(/Invalid URL/);
  });

  itIf(target.errorHandler)('errorHandler replaces the default error handling', async () => {
    server.reply((req, res) => json(res, 409, { error: 'conflict' }));
    const seen = [];
    const client = makeClient({
      contextStorage: storage(ctx),
      axiosConfig: {},
      errorHandler: (params, response) => {
        seen.push([params, response.status, response.data]);
        if (response.status >= 400) throw new Error(`custom ${response.status}`);
      },
    });
    if (plain) {
      // with axiosConfig given, axios rejects before errorHandler runs
      const err = await client.post(`${server.url}/e`, { body: { a: 1 } }, { 'X-A': '1' }).catch((e) => e);
      expect(err.isAxiosError).toBe(true);
      expect(seen).toHaveLength(0);
    } else {
      await expect(client.post(`${server.url}/e`, { body: { a: 1 } }, { 'X-A': '1' })).rejects.toThrow('custom 409');
      expect(seen).toEqual([[
        { method: 'post', route: `${server.url}/e`, request: { body: { a: 1 } }, headers: { 'X-A': '1' } },
        409,
        { error: 'conflict' },
      ]]);
    }
  });

  itIf(target.errorHandler)('errorHandler also sees successful responses', async () => {
    const seen = [];
    const client = makeClient({ contextStorage: storage(ctx), errorHandler: (p, r) => seen.push(r.status) });
    await expect(client.get(`${server.url}/ok`)).resolves.toEqual({ ok: true });
    expect(seen).toEqual([200]);
  });

  itIf(!target.errorHandler)('errorHandler is ignored (v0.0.x)', async () => {
    server.reply((req, res) => json(res, 409, { error: 'conflict' }));
    const client = makeClient({ contextStorage: storage(ctx), errorHandler: () => {} });
    const err = await client.get(`${server.url}/e`).catch((e) => e);
    expect(err.name).toBe('QuizizzError');
  });
});

describe('axiosConfig handling', () => {
  it('without axiosConfig the wrapper defaults apply', () => {
    const client = makeClient({ axiosConfig: undefined });
    expect(client.axiosConfig.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(client.axiosConfig.responseType).toBe('json');
    expect(client.axiosConfig.validateStatus(504)).toBe(true);
    expect(client.axiosConfig.validateStatus(505)).toBe(false);
  });

  itIf(plain)('a given axiosConfig replaces the defaults (plain)', () => {
    const axiosConfig = { timeout: 10 };
    const client = makeClient({ axiosConfig });
    expect(client.axiosConfig).toEqual({ timeout: 10 });
  });

  itIf(keepalive)('a given axiosConfig is merged over the defaults (keepalive)', () => {
    const client = makeClient({ axiosConfig: { timeout: 10 } });
    expect(client.axiosConfig.timeout).toBe(10);
    expect(client.axiosConfig.responseType).toBe('json');
    expect(client.axiosConfig.validateStatus(404)).toBe(true);
    expect(typeof client.axiosConfig.transformRequest).not.toBe('undefined');
  });

  itIf(keepalive && target.rawWithoutAxiosConfig)('keepalive without axiosConfig: raw axios instance (no JSON transforms)', async () => {
    const client = makeClient({ contextStorage: storage(ctx), axiosConfig: undefined });
    // response bodies are not parsed
    await expect(client.get(`${server.url}/raw`)).resolves.toBe('{"ok":true}');
    // object bodies cannot be serialised, string bodies can
    await expect(client.post(`${server.url}/raw`, { body: { a: 1 } })).rejects.toThrow(/Data after transformation must be a string/);
    await expect(client.post(`${server.url}/raw`, { body: '{"a":1}' })).resolves.toBe('{"ok":true}');
    expect(server.last().body).toBe('{"a":1}');
    expect(server.last().headers['content-type']).toBe('application/json');
  });

  it('a keep-alive agent reuses the connection', async () => {
    const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
    const client = makeClient({ contextStorage: storage(ctx), axiosConfig: { httpAgent: agent, timeout: 2000 } });
    await client.get(`${server.url}/1`);
    await client.get(`${server.url}/2`);
    await client.get(`${server.url}/3`);
    const ports = server.requests.map((r) => r.remotePort);
    expect(new Set(ports).size).toBe(1);
    expect(server.requests.every((r) => r.headers.connection === 'keep-alive')).toBe(true);
    agent.destroy();
  });

  it('axiosConfig.baseURL does not override an absolute route', async () => {
    const client = makeClient({ contextStorage: storage(ctx), axiosConfig: { baseURL: 'http://169.254.169.254', timeout: 2000 } });
    await expect(client.get(`${server.url}/abs`)).resolves.toBeDefined();
    expect(server.last().url).toBe('/abs');
  });

  itIf(target.axiosClient)('axiosClient interceptors apply to every request', async () => {
    const client = makeClient({ contextStorage: storage(ctx), axiosConfig: { timeout: 2000 } });
    client.axiosClient.interceptors.request.use((config) => {
      config.headers['X-Intercepted'] = 'yes';
      return config;
    });
    let calls = 0;
    client.axiosClient.interceptors.response.use((r) => { calls += 1; return r; });
    await client.get(`${server.url}/i`);
    expect(server.last().headers['x-intercepted']).toBe('yes');
    expect(calls).toBe(1);
  });

  itIf(target.axiosClient)('a retry interceptor can re-send through axiosClient.request (quiz-service http-retry)', async () => {
    let n = 0;
    server.reply((req, res) => { n += 1; return n === 1 ? json(res, 502, { error: 'bad gw' }) : json(res, 200, { ok: n }); });
    const client = makeClient({ contextStorage: storage(ctx), axiosConfig: { timeout: 2000 } });
    client.axiosClient.interceptors.response.use(async (response) => {
      if (response.status >= 500 && !response.config.retried) {
        return client.axiosClient.request({ ...response.config, retried: true });
      }
      return response;
    });
    await expect(client.post(`${server.url}/r`, { body: { a: 1 } })).resolves.toEqual({ ok: 2 });
    expect(server.requests.map((r) => r.body)).toEqual(['{"a":1}', '{"a":1}']);
  });
});

describe('getRequestContext', () => {
  const fakeReq = (headers, extra = {}) => ({
    get: (k) => headers[k.toLowerCase()],
    ...extra,
  });

  it('reads the X-Q-* headers', () => {
    const c = HttpCommunication.getRequestContext(fakeReq({
      'x-q-traceid': 't1', 'x-q-userid': 'u1', 'x-q-ab-route': 'ab', 'x-q-debug': '1', 'x-q-request-context-token': 'tok',
    }), { custom: 'v' });
    expect(c.traceId).toBe('t1');
    expect(c.userId).toBe('u1');
    expect(c.ab).toBe('ab');
    expect(c.debug).toBe('1');
    expect(c.spanId).toMatch(/^[0-9a-f]{16}$/);
    expect(typeof c.reqStartTime).toBe('number');
    expect(c.custom).toBe('v');
    expect(c.requestContextToken).toBe(target.requestContextToken ? 'tok' : undefined);
  });

  it('prefers req.user.id and generates a trace id', () => {
    const c = HttpCommunication.getRequestContext(fakeReq({ 'x-q-userid': 'hdr' }, { user: { id: 42 }, route: { path: '/v1/x/:id' } }));
    expect(c.userId).toBe('42');
    expect(c.traceId).toMatch(/^[0-9a-f]{32}$/);
    expect(c.path).toBe(target.routePath ? '/v1/x/:id' : undefined);
  });

  it('custom values override computed ones', () => {
    const c = HttpCommunication.getRequestContext(fakeReq({ 'x-q-traceid': 't1' }), { traceId: 'mine' });
    expect(c.traceId).toBe('mine');
  });

  it('generateHexString', () => {
    expect(HttpCommunication.generateHexString(4)).toMatch(/^[0-9a-f]{8}$/);
  });
});
