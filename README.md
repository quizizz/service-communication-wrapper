# @quizizz/service-communication

A wrapper for HTTP calls between internal services. It forwards the request context
(`X-Q-TRACEID`, `X-Q-USERID`, `X-Q-AB-ROUTE`, `X-Q-DEBUG`, `X-Q-REQUEST-CONTEXT-TOKEN`)
from an `AsyncLocalStorage` and turns error responses into a `QError`.

Runs on axios 1.x. Tested on Node 22, 24 and 26.

## Two classes, one tag

Services pin this repo by git tag (`#v0.1.0`). Older releases came from two lines whose
`HttpCommunication` behaved differently. Both behaviours now ship in every release as
two classes; import the one you need.

| Class | Behaves like | Replaces |
|---|---|---|
| `HttpCommunication` / `LegacyHttpCommunication` (plain) | the plain v0.0.x releases | `#v0.0.11` … `#v0.0.15` |
| `KeepAliveHttpCommunication` | the keepalive branches and v0.0.23 | `#feat/keepalive-experimental-1.0/1.1/1.2`, `#v0.0.23` |

```json
"@quizizz/service-communication": "github:quizizz/service-communication-wrapper#v0.1.0"
```

```ts
// plain (unchanged import)
import { HttpCommunication } from '@quizizz/service-communication';
// keepalive: import the class by name. Aliasing it keeps the rest of the file unchanged.
import { KeepAliveHttpCommunication as HttpCommunication } from '@quizizz/service-communication-v2';
```

Services that installed the keepalive line under an npm alias (`-v2`, `-v3`) can keep
the alias and pin it to the same tag. The entry also exports `CircuitOpenError` and `QError`.

### What differs

| | plain (`HttpCommunication`) | keepalive (`KeepAliveHttpCommunication`) |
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

v0.0.23 also handled JSON when no `axiosConfig` was given. `KeepAliveHttpCommunication`
follows the keepalive branches there: without `axiosConfig` bodies are neither serialised nor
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
npm test                       # specs against HttpCommunication (plain)
SCW_TARGET=keepalive npm test  # specs against KeepAliveHttpCommunication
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

Bump `version` in a PR, merge it to `master`, and tag `vX.Y.Z` on the merge commit.
Tags are never moved; services bump their pin to pick up a release.
