// Compile-only check of the declarations against the ways consumers use them.
import http from 'http';
import https from 'https';
import { AsyncLocalStorage } from 'async_hooks';
import { HttpCommunication } from '@quizizz/service-communication';
import { KeepAliveHttpCommunication as HttpCommunicationV2, KeepAliveHttpCommunication, CircuitOpenError } from '@quizizz/service-communication-v2';

const als = new AsyncLocalStorage<Record<string, unknown>>();

// plain (v0.0.x) style
const plain = new HttpCommunication({ name: 'svc', contextStorage: als, axiosConfig: { timeout: 1000 } });
const plainNoCfg = new HttpCommunication({ name: 'svc', contextStorage: { getStore: () => {} } });

async function plainCalls(): Promise<void> {
  const a = await plain.get<{ id: string }>('http://x/v1', { query: { a: '1' } });
  const id: string = a.id;
  await plain.post('http://x/v1', { query: {}, body: { a: 1 } }, { 'X-A': '1' });
  await plain.put('http://x/v1', { body: JSON.stringify({ a: 1 }) });
  await plain.patch('http://x/v1', { query: { a: '1' }, body: {} });
  await plain.delete('http://x/v1', { query: {}, body: {} });
  await plainNoCfg.get('http://x/v1');
  void id;
}

// express middleware style
function middleware(req: { get(k: string): any; user?: { id?: string } }) {
  const ctx = HttpCommunication.getRequestContext(req, { userAgent: 'ua' });
  const t: string = ctx.traceId;
  return als.run(ctx, () => t);
}

// keepalive / v3 style
const v2 = new HttpCommunicationV2({
  name: 'svc',
  contextStorage: als,
  axiosConfig: {
    timeout: 1000,
    httpAgent: new http.Agent({ keepAlive: true }),
    httpsAgent: new https.Agent({ keepAlive: true }),
    headers: { 'Content-Type': 'application/json', 'User-Agent': 'ua' },
  },
  errorHandler: (params, response) => {
    if (response.status >= 400) throw new Error(String(params.route));
  },
  circuitBreakerConfig: {
    options: { timeout: 5000, errorThresholdPercentage: 90, resetTimeout: 5000 },
    metricsRegistry: {},
  },
});
const v3: KeepAliveHttpCommunication = v2;

// quiz-service http-retry.ts derives types from axiosClient
type AxiosClient = HttpCommunicationV2['axiosClient'];
type OnResponse = NonNullable<Parameters<AxiosClient['interceptors']['response']['use']>[0]>;
type AxiosClientResponse = Parameters<OnResponse>[0];
type RetryableRequestConfig = AxiosClientResponse['config'] & { retryAttempt?: number };
const attach = (client: AxiosClient): void => {
  client.interceptors.response.use(async (r) => {
    const cfg: RetryableRequestConfig = r.config;
    return cfg.retryAttempt ? r : client.request<unknown, AxiosClientResponse>({ ...cfg, retryAttempt: 1 } as RetryableRequestConfig);
  });
};
attach(v3.axiosClient);

async function v2Calls(): Promise<void> {
  try {
    await v2.post<{ ok: boolean }>('http://x', { body: { a: 1 } });
  } catch (e) {
    if (e instanceof CircuitOpenError) {
      const r: string = e.route;
      void r;
    }
  }
}

void plainCalls; void middleware; void v2Calls;

// a config typed with another axios version (structurally different AxiosRequestConfig)
type ForeignAxiosConfig = { timeout?: number; adapter?: (config: { foreign: true }) => Promise<unknown> };
const foreign: ForeignAxiosConfig = { timeout: 1 };
new HttpCommunicationV2({ name: 'svc', axiosConfig: foreign });
new HttpCommunication({ name: 'svc', axiosConfig: foreign });

// classes-service spreads the context into a store whose debug is a boolean
type AsyncStore = { traceId?: string; debug?: boolean; action?: string };
const store: AsyncStore = { ...HttpCommunicationV2.getRequestContext({ get: () => undefined }), action: 'x' };
void store;
