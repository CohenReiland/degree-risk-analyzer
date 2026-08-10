/**
 * Local dev server for the serverless relay functions (api/fetch-catalog.ts, api/parse-prereqs.ts,
 * api/parse-program.ts),
 * so the whole catalog-import feature is buildable and e2e-testable under `ng serve` with zero
 * hosting account — see docs/11-catalog-ingestion-spec.md. This file is only a Node
 * http <-> Web Request/Response adapter plus routing; it imports and calls the exact same
 * `handler(req: Request): Promise<Response>` functions Vercel calls in production, so dev and prod
 * behavior can't drift.
 *
 *   npm run dev:api          # serves on http://localhost:8787
 *
 * angular.json's serve config proxies /api/* to this port (proxy.conf.json), so running this
 * alongside `ng serve` reproduces the deployed app's same-origin /api/* routing exactly.
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

import fetchCatalog from '../api/fetch-catalog';
import parsePrereqs from '../api/parse-prereqs';
import parseProgram from '../api/parse-program';

const PORT = Number(process.env['DEV_API_PORT'] ?? 8787);

const routes: Record<string, (req: Request) => Promise<Response>> = {
  '/api/fetch-catalog': fetchCatalog,
  '/api/parse-prereqs': parsePrereqs,
  '/api/parse-program': parseProgram,
};

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function toWebRequest(req: IncomingMessage): Promise<Request> {
  const url = `http://${req.headers.host ?? `localhost:${PORT}`}${req.url}`;
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) {
    if (typeof value === 'string') headers.set(key, value);
    else if (Array.isArray(value)) headers.set(key, value.join(', '));
  }

  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  const body = hasBody ? await readBody(req) : undefined;

  return new Request(url, { method: req.method, headers, body });
}

async function sendWebResponse(webRes: Response, res: ServerResponse): Promise<void> {
  res.statusCode = webRes.status;
  webRes.headers.forEach((value, key) => {
    // Let Node recompute these for the re-serialized body rather than trust the upstream Response's
    // framing, which described a different (already-consumed) body stream.
    if (key.toLowerCase() === 'content-length' || key.toLowerCase() === 'content-encoding') return;
    res.setHeader(key, value);
  });
  res.end(await webRes.text());
}

const server = createServer((req, res) => {
  void (async () => {
    const pathname = (req.url ?? '').split('?')[0];
    const handler = routes[pathname];

    if (!handler) {
      res.statusCode = 404;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ code: 'BAD_REQUEST', detail: `no route for ${pathname}` }));
      return;
    }

    try {
      const webReq = await toWebRequest(req);
      const webRes = await handler(webReq);
      await sendWebResponse(webRes, res);
    } catch (err) {
      res.statusCode = 500;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ code: 'SERVER', detail: (err as Error).message }));
    }
  })();
});

server.listen(PORT, () => {
  console.log(`Dev API listening on http://localhost:${PORT}`);
  console.log('  GET  /api/fetch-catalog?url=...');
  console.log('  POST /api/parse-prereqs');
  console.log('  POST /api/parse-program');
});
