const LegacyHttpCommunication = require('./src/http');
const {
  HttpCommunication: KeepAliveHttpCommunication,
  CircuitOpenError,
  CircuitBreakerDefaultFallbackFunction,
} = require('./src/http/base');
const QError = require('./src/helpers/error');

// Entry point of the plain tags (v0.1.x): `HttpCommunication` keeps the
// v0.0.11 - v0.0.15 behaviour. The keepalive tags point "main" at keepalive.js.
module.exports = {
  HttpCommunication: LegacyHttpCommunication,
  LegacyHttpCommunication,
  KeepAliveHttpCommunication,
  BaseHttpCommunication: KeepAliveHttpCommunication,
  CircuitOpenError,
  CircuitBreakerDefaultFallbackFunction,
  QError,
};
