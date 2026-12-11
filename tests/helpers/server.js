const http = require('http');

/**
 * A local HTTP server that records every request and answers with whatever
 * the current handler returns.
 */
function startServer() {
  const requests = [];
  let handler = (req, res) => json(res, 200, { ok: true });

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      const record = {
        method: req.method,
        url: req.url,
        headers: req.headers,
        body,
        remotePort: req.socket.remotePort,
      };
      requests.push(record);
      handler(req, res, record);
    });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        url: `http://127.0.0.1:${port}`,
        requests,
        last: () => requests[requests.length - 1],
        reply: (fn) => { handler = fn; },
        reset: () => {
          requests.length = 0;
          handler = (req, res) => json(res, 200, { ok: true });
        },
        close: () => new Promise((r) => {
          server.closeAllConnections();
          server.close(r);
        }),
      });
    });
  });
}

function json(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function text(res, status, body, contentType = 'text/plain') {
  res.writeHead(status, { 'Content-Type': contentType, 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

module.exports = { startServer, json, text };
