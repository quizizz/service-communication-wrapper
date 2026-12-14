const LegacyHttpCommunication = require('./src/http');
const { HttpCommunication: KeepAliveHttpCommunication, CircuitOpenError } = require('./src/http/base');
const QError = require('./src/helpers/error');

// `HttpCommunication` is the plain class (v0.0.11 - v0.0.15 behaviour).
// Keepalive users (feat/keepalive-experimental-1.x / v0.0.23) import
// `KeepAliveHttpCommunication`.
module.exports = {
  HttpCommunication: LegacyHttpCommunication,
  LegacyHttpCommunication,
  KeepAliveHttpCommunication,
  CircuitOpenError,
  QError,
};
