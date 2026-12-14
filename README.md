# @quizizz/service-communication

A wrapper for HTTP calls between internal services. It forwards the request context
(`X-Q-TRACEID`, `X-Q-USERID`, `X-Q-AB-ROUTE`, `X-Q-DEBUG`, `X-Q-REQUEST-CONTEXT-TOKEN`)
from an `AsyncLocalStorage` and turns error responses into a `QError`.

Runs on axios 1.x. Tested on Node 22, 24 and 26.

## Two flavours, one codebase

Services pin this repo by git tag. Older releases came from two branches whose
`HttpCommunication` behaves differently, so each release is cut twice from the
same commit. Only `main`/`types` in package.json differ between the two tags.

| Tag | `HttpCommunication` behaves like | Replaces |
|---|---|---|
| `v0.1.0` | the plain v0.0.x releases | `#v0.0.11` … `#v0.0.15` (usually `@quizizz/service-communication`) |
| `v0.1.0-keepalive` | the keepalive branches and v0.0.23 | `#feat/keepalive-experimental-1.0`, `#feat/keepalive-experimental-1.1`, `#v0.0.23` (usually `-v2` / `-v3` aliases) |

```json
"@quizizz/service-communication": "github:quizizz/service-communication-wrapper#v0.1.0",
"@quizizz/service-communication-v2": "github:quizizz/service-communication-wrapper#v0.1.0-keepalive"
```

Both entries export both classes: `LegacyHttpCommunication` (plain) and
`KeepAliveHttpCommunication`, plus `CircuitOpenError` and `QError`.

### What differs

| | plain (`v0.1.0`) | keepalive (`v0.1.0-keepalive`) |
|---|---|---|
| `axiosConfig` given | **replaces** the wrapper defaults, so axios' own `validateStatus` applies: a non-2xx rejects with an `AxiosError` (`err.response.status`) | **merged** over axios' and the wrapper defaults: responses up to 504 become a `QError` (or go to `errorHandler`) |
| `axiosConfig` not given | wrapper defaults: JSON, statuses up to 504 become a `QError` | a bare `axios.Axios` instance: bodies are neither serialised nor parsed (send strings, get strings). Unchanged from the keepalive branches |
| HTTP client | the global axios instance | `this.axiosClient` (own instance; interceptors and agents apply) |

Common to both:

- Headers (wrapper defaults, context headers and the per-call `headers` argument)
  are only sent when `contextStorage.getStore()` returns a context. Without one,
  per-call headers are dropped. This is how every earlier release behaved.
- `request.query` replaces any query string already in the route.
- `errorHandler(params, response)` replaces the default error handling when given.
- The opossum circuit breaker is **opt-in**: pass `circuitBreakerConfig` (without
  `disable: true`). Defaults: `timeout` 5000, `resetTimeout` 10000,
  `errorThresholdPercentage` 90. With `metricsRegistry` (a prom-client `Registry`)
  opossum-prometheus metrics are registered. opossum is only loaded when enabled.

### Moving from v0.0.23

v0.0.23 turned the breaker on by default. To keep it, pass `circuitBreakerConfig: {}`
(or your options) where you construct the client. Clients that passed
`circuitBreakerConfig: { disable: true }` need no change.

v0.0.23 also handled JSON when no `axiosConfig` was given. The keepalive tag follows
the keepalive branches there: without `axiosConfig` bodies are neither serialised nor
parsed. Pass `axiosConfig` (`{}` is enough) to keep JSON handling.

## Usage

```js
const { AsyncLocalStorage } = require('async_hooks');
const { HttpCommunication } = require('@quizizz/service-communication');

const contextStorage = new AsyncLocalStorage();

// express middleware
app.use((req, res, next) => {
  contextStorage.run(HttpCommunication.getRequestContext(req), next);
});

const quiz = new HttpCommunication({ name: 'quiz-service', contextStorage });
const data = await quiz.get(`${QUIZ_URL}/v1/quiz/${id}`, { query: { lean: 'true' } });
await quiz.post(`${QUIZ_URL}/v1/quiz`, { body: { name: 'x' } }, { 'X-Extra': '1' });
```

## Development

```sh
npm ci
npm test              # specs against this checkout (plain entry)
SCW_TARGET=keepalive npm test
npm run test:types    # compile-checks types/*.d.ts against consumer usage
npm run audit:prod
```

The specs use a local HTTP server. They also run against old releases for parity:
install one (`npm i github:quizizz/service-communication-wrapper#v0.0.15` in a
scratch folder), then

```sh
SCW_TARGET=v0.0.15 SCW_ENTRY=/path/to/node_modules/@quizizz/service-communication npm test
```

`tests/helpers/target.js` lists the known differences of each old release.

## Releasing

1. Bump `version`, merge to `master`, tag `vX.Y.Z` on the merge commit.
2. `node scripts/keepalive-variant.js` on a branch `release/vX.Y.Z-keepalive` off that
   commit, commit, and tag `vX.Y.Z-keepalive`.
