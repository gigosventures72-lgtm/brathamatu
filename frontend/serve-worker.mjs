import http from 'node:http';
import worker from './.output/server/index.mjs';
const server = http.createServer(async (req, res) => {
  try {
    const url = 'http://localhost' + req.url;
    const request = new Request(url, { method: req.method, headers: req.headers });
    const response = await worker.fetch(request, {}, { waitUntil: () => {}, passThroughOnException: () => {} });
    const headers = {};
    response.headers.forEach((v, k) => { headers[k] = v; });
    res.writeHead(response.status, headers);
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (e) {
    res.writeHead(500); res.end(String(e && e.stack || e));
  }
});
server.listen(4173, () => console.log('listening 4173'));
