// Checks the public surface of the entry point in this checkout (not SCW_TARGET).
const entry = require('../index');

const NAMES = ['CircuitOpenError', 'HttpCommunication', 'KeepAliveHttpCommunication', 'LegacyHttpCommunication', 'QError'];

describe('entry point', () => {
  it('exports both classes; HttpCommunication is the plain one', () => {
    expect(Object.keys(entry).sort()).toEqual(NAMES);
    expect(entry.HttpCommunication).toBe(entry.LegacyHttpCommunication);
    expect(entry.KeepAliveHttpCommunication).not.toBe(entry.LegacyHttpCommunication);
  });
});
