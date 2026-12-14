// Checks the public surface of both entry points in this checkout (not SCW_TARGET).
const plain = require('../index');
const keepalive = require('../keepalive');

const NAMES = ['CircuitOpenError', 'HttpCommunication', 'KeepAliveHttpCommunication', 'LegacyHttpCommunication', 'QError'];

describe('entry points', () => {
  it('index.js maps HttpCommunication to the plain class', () => {
    expect(Object.keys(plain).sort()).toEqual(NAMES);
    expect(plain.HttpCommunication).toBe(plain.LegacyHttpCommunication);
  });

  it('keepalive.js maps HttpCommunication to the keepalive class', () => {
    expect(Object.keys(keepalive).sort()).toEqual(NAMES);
    expect(keepalive.HttpCommunication).toBe(keepalive.KeepAliveHttpCommunication);
    expect(keepalive.LegacyHttpCommunication).toBe(plain.LegacyHttpCommunication);
  });
});
