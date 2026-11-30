import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { extname, join, normalize, resolve } from 'node:path';
import app from '../worker/index';
import type { Env } from '../worker/env';
import { SqliteD1Database } from './sqliteD1';

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const STATIC_DIR = resolve(process.env.STATIC_DIR || join(process.cwd(), 'dist'));
const MIGRATIONS_DIR = resolve(
  process.env.MIGRATIONS_DIR || join(process.cwd(), 'migrations'),
);
const SQLITE_DB_PATH =
  process.env.SQLITE_DB_PATH || join(process.cwd(), 'data', 'bolokhata.db');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const sqliteDb = new SqliteD1Database(SQLITE_DB_PATH);
sqliteDb.applyMigrations(MIGRATIONS_DIR);

const workerEnv: Env = {
  DB: sqliteDb,
  STORAGE_BACKEND: 'sqlite',
  GEMINI_API_KEY: process.env.GEMINI_API_KEY || '',
  GCP_TTS_API_KEY: process.env.GCP_TTS_API_KEY || '',
  GEMINI_MODEL: process.env.GEMINI_MODEL || 'gemini-3-flash-preview',
  GEMINI_TTS_MODEL:
    process.env.GEMINI_TTS_MODEL || 'gemini-3.1-flash-tts-preview',
  TTS_PRIMARY_PROVIDER:
    (process.env.TTS_PRIMARY_PROVIDER as Env['TTS_PRIMARY_PROVIDER']) || 'auto',
  DEMO_MODE: process.env.DEMO_MODE || 'auto',
};

async function readRequestBody(req: IncomingMessage): Promise<Uint8Array | undefined> {
  const method = (req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD') {
    return undefined;
  }

  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return chunks.length > 0 ? new Uint8Array(Buffer.concat(chunks)) : undefined;
}

function serveStaticFile(reqPath: string, res: ServerResponse): void {
  const safeRelative = normalize(reqPath).replace(/^(\.\.(\/|\\|$))+/, '');
  const trimmed = safeRelative === '/' ? 'index.html' : safeRelative.replace(/^\/+/, '');
  const candidatePath = resolve(STATIC_DIR, trimmed);

  if (
    candidatePath !== STATIC_DIR &&
    !candidatePath.startsWith(`${STATIC_DIR}/`) &&
    !candidatePath.startsWith(`${STATIC_DIR}\\`)
  ) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  let fileToServe = candidatePath;
  const hasFile =
    existsSync(fileToServe) && statSync(fileToServe).isFile();

  if (!hasFile) {
    const ext = extname(trimmed);
    if (ext && ext !== '.html') {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    fileToServe = join(STATIC_DIR, 'index.html');
  }

  if (!existsSync(fileToServe)) {
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end(
      'BoloKhata frontend build (./dist) not found. Run "npm run build" first.',
    );
    return;
  }

  const ext = extname(fileToServe).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const isImmutableAsset = fileToServe.includes(`${join(STATIC_DIR, 'assets')}`);

  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': isImmutableAsset
      ? 'public, max-age=31536000, immutable'
      : 'no-cache',
  });
  res.end(readFileSync(fileToServe));
}

const server = createServer(async (req, res) => {
  try {
    const rawUrl = req.url || '/';
    const parsedUrl = new URL(
      rawUrl,
      `http://${req.headers.host || `127.0.0.1:${PORT}`}`,
    );

    if (parsedUrl.pathname.startsWith('/api/')) {
      const headers = new Headers();
      for (const [key, val] of Object.entries(req.headers)) {
        if (val === undefined) continue;
        if (Array.isArray(val)) {
          for (const item of val) headers.append(key, item);
        } else {
          headers.set(key, val);
        }
      }

      const bodyBytes = await readRequestBody(req);
      const webReq = new Request(parsedUrl.toString(), {
        method: req.method || 'GET',
        headers,
        body: bodyBytes ? Buffer.from(bodyBytes) : undefined,
      });

      const webRes = await app.fetch(webReq, workerEnv);
      res.statusCode = webRes.status;
      webRes.headers.forEach((value, key) => {
        res.setHeader(key, value);
      });

      const buf = Buffer.from(await webRes.arrayBuffer());
      res.end(buf);
      return;
    }

    serveStaticFile(parsedUrl.pathname, res);
  } catch (err) {
    console.error('Node server error:', err);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Internal server error' }));
    } else {
      res.end();
    }
  }
});

server.listen(PORT, HOST, () => {
  const mode = workerEnv.GEMINI_API_KEY?.trim()
    ? 'Gemini Live + SQLite'
    : 'Prototype Demo AI (No API Key Required) + SQLite';
  console.log(
    `BoloKhata running at http://${HOST}:${PORT} [${mode}] (db: ${SQLITE_DB_PATH})`,
  );
});

function shutdown() {
  server.close(() => {
    sqliteDb.close();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
