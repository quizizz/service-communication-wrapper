/*
 * Which implementation the specs run against.
 *
 * By default the specs run against this checkout. To check parity with an old
 * release, install it somewhere and point SCW_ENTRY at the module to require:
 *
 *   SCW_TARGET=v0.0.15 SCW_ENTRY=/tmp/old/node_modules/@quizizz/service-communication npm test
 *
 * SCW_TARGET selects the feature set expected from that release (see TARGETS).
 */
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');

const base = {
  // 'plain': axiosConfig replaces the defaults, global axios.
  // 'keepalive': axiosConfig merged with the defaults, own axios instance.
  mode: 'plain',
  // getRequestContext() reads x-q-request-context-token and the header is forwarded
  requestContextToken: true,
  // getRequestContext() returns req.route.path
  routePath: true,
  // constructor option errorHandler is used
  errorHandler: true,
  // QError cause carries the response status when the body has data
  statusInCause: true,
  // circuit breaker: 'none' | 'opt-in' | 'default-on'
  breaker: 'opt-in',
  // a context without traceId throws (bug in v0.0.11, v0.0.12 and feat/keepalive-experimental-1.0)
  traceFallbackThrows: false,
  // post()/put()/... without a request argument throws a TypeError (v0.0.x)
  requestRequired: false,
  // instance exposes axiosClient
  axiosClient: false,
  // keepalive mode without axiosConfig is a bare axios instance (no JSON transforms)
  rawWithoutAxiosConfig: true,
};

const TARGETS = {
  // this checkout
  'plain': { ...base, entry: path.join(ROOT, 'index.js') },
  'keepalive': { ...base, mode: 'keepalive', axiosClient: true, entry: path.join(ROOT, 'index.js'), className: 'KeepAliveHttpCommunication' },

  // old releases
  'v0.0.11': { ...base, requestContextToken: false, routePath: false, errorHandler: false, statusInCause: false, breaker: 'none', requestRequired: true, traceFallbackThrows: true },
  'v0.0.12': { ...base, routePath: false, errorHandler: false, statusInCause: false, breaker: 'none', requestRequired: true, traceFallbackThrows: true },
  'v0.0.13': { ...base, routePath: false, errorHandler: false, statusInCause: false, breaker: 'none', requestRequired: true },
  'v0.0.15': { ...base, errorHandler: false, statusInCause: false, breaker: 'none', requestRequired: true },
  'keepalive-1.0': { ...base, mode: 'keepalive', requestContextToken: false, routePath: false, breaker: 'none', traceFallbackThrows: true, requestRequired: true, axiosClient: true },
  'keepalive-1.1': { ...base, mode: 'keepalive', requestContextToken: false, routePath: false, breaker: 'none', requestRequired: true, axiosClient: true },
  // v0.0.23 always merges axios' defaults, so it parses JSON even without axiosConfig
  'v0.0.23': { ...base, mode: 'keepalive', breaker: 'default-on', axiosClient: true, rawWithoutAxiosConfig: false },
};

const name = process.env.SCW_TARGET || 'plain';
const target = TARGETS[name];
if (!target) {
  throw new Error(`unknown SCW_TARGET ${name}`);
}
const entry = process.env.SCW_ENTRY || target.entry;

// eslint-disable-next-line import/no-dynamic-require
const mod = require(entry);
const HttpCommunication = (target.className && !process.env.SCW_ENTRY && mod[target.className])
  || mod.HttpCommunication || mod.HTTPCommunication;

/**
 * Builds a client. For the release where the breaker is on by default
 * (v0.0.23) the common specs turn it off unless the spec asks for it, so that a
 * single 4xx does not open the circuit for the next spec.
 */
function makeClient(opts = {}) {
  const config = { name: 'TestService', ...opts };
  // Keepalive consumers always pass an axiosConfig: without one the keepalive
  // client is a bare axios instance that neither serialises nor parses JSON
  // (covered by its own spec, which passes axiosConfig: undefined explicitly).
  if (target.mode === 'keepalive' && !('axiosConfig' in opts)) {
    config.axiosConfig = {};
  }
  if (target.breaker === 'default-on' && !('circuitBreakerConfig' in opts)) {
    config.circuitBreakerConfig = { disable: true };
  }
  return new HttpCommunication(config);
}

module.exports = { target, targetName: name, mod, HttpCommunication, makeClient };
