import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { LocalJsonDb } from './server/localJsonDb';
import { isSharedDbKey } from './src/shared/storageKeys';

const isBundledDist = typeof __dirname !== 'undefined' && path.basename(__dirname) === 'dist';
const APP_ROOT = isBundledDist ? path.resolve(__dirname, '..') : process.cwd();
dotenv.config({ path: path.join(APP_ROOT, '.env') });

interface SseClient {
  id: string;
  res: express.Response;
}

function getLanIpv4Addresses(): string[] {
  const interfaces = os.networkInterfaces();
  const preferred: string[] = [];
  const fallback: string[] = [];

  for (const netList of Object.values(interfaces)) {
    if (!netList) continue;
    for (const net of netList) {
      if (net.family !== 'IPv4' || net.internal) continue;
      if (net.address.startsWith('169.254.')) {
        fallback.push(net.address);
      } else {
        preferred.push(net.address);
      }
    }
  }
  const chosen = preferred.length > 0 ? preferred : fallback;
  return Array.from(new Set(chosen));
}

async function startServer() {
  const app = express();
  const parsedPort = Number(process.env.PORT);
  const PORT = Number.isFinite(parsedPort) && parsedPort > 0 && parsedPort <= 65535
    ? Math.floor(parsedPort)
    : 3000;
  const HOST = process.env.HOST || '0.0.0.0';
  const resolvedDbDir = path.resolve(APP_ROOT, process.env.DB_DIR || 'data');

  const db = new LocalJsonDb({ dbDir: resolvedDbDir });
  const sseClients = new Set<SseClient>();

  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });

  app.use(express.json({ limit: '50mb' }));

  const broadcastSse = (eventName: string, payload: unknown) => {
    const serialized = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const client of sseClients) {
      try {
        client.res.write(serialized);
      } catch {
        sseClients.delete(client);
      }
    }
  };

  // Heartbeat keep-alive every 25 seconds so LAN routers/browsers keep SSE open
  const heartbeatTimer = setInterval(() => {
    for (const client of sseClients) {
      try {
        client.res.write(': ping\n\n');
      } catch {
        sseClients.delete(client);
      }
    }
  }, 25_000);
  if (typeof heartbeatTimer.unref === 'function') {
    heartbeatTimer.unref();
  }

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    const lanIps = getLanIpv4Addresses();
    const rev = db.getRevisionInfo();
    res.json({
      status: 'ok',
      service: 'Fin Die Regrinding & Cost Saving Management API',
      version: '2.5.0',
      port: PORT,
      revision: rev.revision,
      updatedAt: rev.updatedAt,
      lastBackupAt: rev.lastBackupAt,
      lanUrls: lanIps.map(ip => `http://${ip}:${PORT}`),
      timestamp: new Date().toISOString()
    });
  });

  // Full DB snapshot
  app.get('/api/db/snapshot', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(db.getSnapshot());
  });

  // Lightweight revision probe
  app.get('/api/db/revision', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(db.getRevisionInfo());
  });

  // Atomic key-value batch write + SSE broadcast
  app.post('/api/db/kv', async (req, res) => {
    try {
      const body = req.body;
      if (!body || typeof body !== 'object' || Array.isArray(body)) {
        res.status(400).json({ error: 'Request body must be a JSON object' });
        return;
      }

      const rawUpdates = (body as { updates?: unknown }).updates;
      if (!rawUpdates || typeof rawUpdates !== 'object' || Array.isArray(rawUpdates)) {
        res.status(400).json({ error: 'updates must be a plain key-value object' });
        return;
      }

      const sanitizedUpdates: Record<string, string | null> = {};
      for (const [key, val] of Object.entries(rawUpdates as Record<string, unknown>)) {
        if (!Object.prototype.hasOwnProperty.call(rawUpdates, key) || !isSharedDbKey(key)) {
          res.status(400).json({ error: 'Unsupported storage key in updates payload' });
          return;
        }
        if (val === null) {
          sanitizedUpdates[key] = null;
        } else if (typeof val === 'string') {
          sanitizedUpdates[key] = val;
        } else {
          res.status(400).json({ error: `Value for key "${key}" must be a string or null` });
          return;
        }
      }

      const rawClientId = (body as { clientId?: unknown }).clientId;
      const clientId = typeof rawClientId === 'string' && rawClientId.trim()
        ? rawClientId.trim().slice(0, 80)
        : 'unknown';
      const ifEmpty = Boolean((body as { ifEmpty?: unknown }).ifEmpty);

      const result = await db.applyUpdates(sanitizedUpdates, { ifEmpty });

      if (result.applied) {
        broadcastSse('db:patch', {
          type: 'db:patch',
          clientId,
          revision: result.revision,
          updatedAt: result.updatedAt,
          updatedKeys: result.updatedKeys,
          data: result.appliedUpdates
        });
      }

      res.json({
        success: true,
        applied: result.applied,
        revision: result.revision,
        updatedAt: result.updatedAt,
        updatedKeys: result.updatedKeys
      });
    } catch (err) {
      console.error('[API /api/db/kv] Error:', err);
      res.status(500).json({ error: 'Internal database write error' });
    }
  });

  // Real-time SSE broadcast stream
  app.get('/api/db/events', (req, res) => {
    const clientId = typeof req.query.clientId === 'string' ? req.query.clientId : `anon-${Date.now()}`;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const client: SseClient = { id: clientId, res };
    sseClients.add(client);

    const rev = db.getRevisionInfo();
    res.write(`event: connected\ndata: ${JSON.stringify({ type: 'connected', revision: rev.revision, updatedAt: rev.updatedAt })}\n\n`);

    req.on('close', () => {
      sseClients.delete(client);
    });
  });

  // Server storage status + LAN URLs + backup list
  app.get('/api/db/status', (_req, res) => {
    try {
      const lanIps = getLanIpv4Addresses();
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        port: PORT,
        host: HOST,
        lanUrls: lanIps.map(ip => `http://${ip}:${PORT}`),
        stats: db.getDbStats(),
        backups: db.listBackupsSync()
      });
    } catch (err) {
      console.error('[API /api/db/status] Error:', err);
      res.status(500).json({ error: 'Failed to read database status' });
    }
  });

  // List available backup files
  app.get('/api/db/backups', (_req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        backupDir: db.backupDir,
        backups: db.listBackupsSync()
      });
    } catch (err) {
      console.error('[API /api/db/backups] Error:', err);
      res.status(500).json({ error: 'Failed to list backups' });
    }
  });

  // Download live central database JSON snapshot
  app.get('/api/db/export', (_req, res) => {
    try {
      const now = new Date();
      const pad = (n: number) => String(n).padStart(2, '0');
      const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
      const fileName = `findie-db-export-${stamp}.json`;
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.send(JSON.stringify(db.getFullFilePayload(), null, 2));
    } catch (err) {
      console.error('[API /api/db/export] Error:', err);
      res.status(500).json({ error: 'Failed to export database' });
    }
  });

  // Download a specific backup file safely
  app.get('/api/db/backups/:fileName/download', (req, res) => {
    try {
      const rawParam = req.params.fileName;
      const fileName = typeof rawParam === 'string' ? rawParam.trim() : '';
      const safePath = db.resolveSafeBackupPath(fileName);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.download(safePath, path.basename(safePath));
    } catch {
      res.status(400).json({ error: 'Invalid or missing backup file' });
    }
  });

  // Trigger immediate manual backup
  app.post('/api/db/backup', async (_req, res) => {
    try {
      const backup = await db.createManualBackup();
      res.json({
        success: true,
        backup,
        totalBackups: db.listBackupsSync().length
      });
    } catch (err) {
      console.error('[API /api/db/backup] Error:', err);
      res.status(500).json({ error: 'Backup failed' });
    }
  });

  // Restore from an existing backup file on disk
  app.post('/api/db/restore', async (req, res) => {
    try {
      const fileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : '';
      if (!fileName) {
        res.status(400).json({ error: 'fileName is required' });
        return;
      }
      const result = await db.restoreFromBackup(fileName);
      if (result.applied) {
        broadcastSse('db:patch', {
          type: 'db:patch',
          clientId: 'server-restore',
          revision: result.revision,
          updatedAt: result.updatedAt,
          updatedKeys: result.updatedKeys,
          data: result.appliedUpdates
        });
      }
      res.json({
        success: true,
        revision: result.revision,
        updatedAt: result.updatedAt
      });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to restore backup' });
    }
  });

  // Import & restore from an uploaded JSON backup file
  app.post('/api/db/import', async (req, res) => {
    try {
      const backupPayload = req.body?.backup;
      if (!backupPayload) {
        res.status(400).json({ error: 'backup JSON payload is required' });
        return;
      }
      const result = await db.importSnapshotData(backupPayload);
      if (result.applied) {
        broadcastSse('db:patch', {
          type: 'db:patch',
          clientId: 'server-import',
          revision: result.revision,
          updatedAt: result.updatedAt,
          updatedKeys: result.updatedKeys,
          data: result.appliedUpdates
        });
      }
      res.json({
        success: true,
        revision: result.revision,
        updatedAt: result.updatedAt,
        restoredKeysCount: result.updatedKeys.length
      });
    } catch (err: any) {
      res.status(400).json({ error: err?.message || 'Failed to import backup' });
    }
  });

  // Return JSON 404 for unknown API endpoints instead of SPA index.html
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  // Return JSON error instead of HTML stack traces for malformed API request bodies
  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Invalid JSON payload' });
      return;
    }
    if (req.path.startsWith('/api')) {
      console.error('[API Error]', err);
      res.status(500).json({ error: 'Internal server error' });
      return;
    }
    next(err);
  });

  // Vite development middleware or static production serving
  const isProduction = process.env.NODE_ENV === 'production' || isBundledDist;
  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: process.env.DISABLE_HMR === 'true' ? null : undefined,
      },
      appType: 'spa',
    });

    // When HMR is disabled (middlewareMode + hmr: false), Vite's built-in /@vite/client
    // still attempts a WebSocket connection to fallback port 24678, which fails behind
    // HTTPS reverse proxies. Serve a WebSocket-free ESM client preserving CSS/HMR exports.
    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.send(`import '/@vite/env';

class ErrorOverlay extends (globalThis.HTMLElement || class {}) {}

const sheetsMap = new Map();
if ("document" in globalThis) {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}

const cspNonce = "document" in globalThis
  ? document.querySelector("meta[property=csp-nonce]")?.nonce
  : undefined;
let lastInsertedStyle;

function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    if (cspNonce) {
      style.setAttribute("nonce", cspNonce);
    }
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => {
        lastInsertedStyle = undefined;
      }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement("afterend", style);
    }
    lastInsertedStyle = style;
  } else {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}

function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}

const hotDataMap = new Map();
function createHotContext(ownerPath) {
  if (!hotDataMap.has(ownerPath)) {
    hotDataMap.set(ownerPath, {});
  }
  return {
    get data() {
      return hotDataMap.get(ownerPath);
    },
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}

function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") {
    return url;
  }
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return \`\${pathname}?\${queryToInject}\${search ? "&" + search.slice(1) : ""}\${hash || ""}\`;
}

export { ErrorOverlay, createHotContext, injectQuery, removeStyle, updateStyle };
`);
    });

    app.use(vite.middlewares);
  } else {
    const distPath = path.join(APP_ROOT, 'dist');
    const indexHtmlPath = path.join(distPath, 'index.html');
    if (!fs.existsSync(indexHtmlPath)) {
      throw new Error(`Production web build not found at ${indexHtmlPath}. Please run "npm run build" first.`);
    }
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html')) {
            res.setHeader('Cache-Control', 'no-store');
          }
        }
      })
    );
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
      res.setHeader('Cache-Control', 'no-store');
      res.sendFile(indexHtmlPath);
    });
  }

  const server = app.listen(PORT, HOST, () => {
    const lanIps = getLanIpv4Addresses();
    console.log('================================================================');
    console.log(`[Fin Die Regrind Pro] Central Server running!`);
    console.log(`  Mode      : ${isProduction ? 'production' : 'development'}`);
    console.log(`  Local URL : http://localhost:${PORT}`);
    if (lanIps.length > 0) {
      for (const ip of lanIps) {
        console.log(`  LAN URL   : http://${ip}:${PORT}   <-- Open from other PCs`);
      }
    }
    console.log(`  App Root  : ${APP_ROOT}`);
    console.log(`  DB File   : ${db.dbFile}`);
    console.log(`  Backups   : ${db.backupDir} (keep max ${db.maxBackupFiles})`);
    console.log('================================================================');
  });

  server.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`[ERROR] Port ${PORT} is already in use. Close the existing server or change PORT in .env.`);
    } else {
      console.error('[ERROR] Server failed to bind:', err);
    }
    process.exit(1);
  });

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n[Fin Die Regrind Pro] Received ${signal}, shutting down cleanly...`);
    clearInterval(heartbeatTimer);
    for (const client of sseClients) {
      try {
        client.res.end();
      } catch {
        // ignore closed streams
      }
    }
    sseClients.clear();
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 3000).unref();
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGBREAK', () => shutdown('SIGBREAK'));
}

startServer().catch(err => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
