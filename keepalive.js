const LegacyHttpCommunication = require('./src/http');
const {
  HttpCommunication: KeepAliveHttpCommunication,
  CircuitOpenError,
  CircuitBreakerDefaultFallbackFunction,
} = require('./src/http/base');
const QError = require('./src/helpers/error');

// Entry point of the keepalive tags (v0.1.x-keepalive): `HttpCommunication`
// keeps the feat/keepalive-experimental-1.x / v0.0.23 behaviour.
module.exports = {
  HttpCommunication: KeepAliveHttpCommunication,
  HTTPCommunication: KeepAliveHttpCommunication,
  LegacyHttpCommunication,
  KeepAliveHttpCommunication,
  BaseHttpCommunication: KeepAliveHttpCommunication,
  CircuitOpenError,
  CircuitBreakerDefaultFallbackFunction,
  QError,
};
