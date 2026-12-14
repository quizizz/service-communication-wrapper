const exported = require('./index');

// Entry point of the keepalive tags (v0.1.x-keepalive): `HttpCommunication`
// keeps the feat/keepalive-experimental-1.x / v0.0.23 behaviour.
module.exports = {
  ...exported,
  HttpCommunication: exported.KeepAliveHttpCommunication,
};
