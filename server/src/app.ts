import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import rateLimit from '@fastify/rate-limit';
import { existsSync } from 'node:fs';
import type { AppConfig } from '@docdrop/shared';
import type { Config } from './config.js';
import { openDb } from './db.js';
import { NotesStore } from './notesStore.js';
import { PatStore } from './patStore.js';
import { buildAuthHook } from './auth.js';
import { registerSyncRoutes } from './routes/sync.js';
import { registerSearchRoutes } from './routes/search.js';
import { registerTokenRoutes } from './routes/tokens.js';

export async function buildServer(config: Config): Promise<FastifyInstance> {
  const app = Fastify({
    logger: { level: process.env.LOG_LEVEL ?? 'info' },
    bodyLimit: 10 * 1024 * 1024, // markdown notes can be large; cap a push batch at 10 MB
  });

  const db = openDb(config.dbPath);
  const store = new NotesStore(db);
  const pats = new PatStore(db);
  app.addHook('onClose', async () => db.close());

  app.get('/api/health', async () => ({ ok: true }));

  app.get('/api/config', async (): Promise<AppConfig> => ({
    auth:
      !config.authDisabled && config.entraTenantId && config.entraClientId
        ? { tenantId: config.entraTenantId, clientId: config.entraClientId }
        : null,
  }));

  // authenticated API surface (rate limit scoped here — static assets are exempt,
  // since a service-worker precache alone is >100 requests)
  await app.register(async (api) => {
    await api.register(rateLimit, { max: 300, timeWindow: '1 minute' });
    api.addHook('preHandler', buildAuthHook(config, { verifyPat: (t) => pats.verify(t) }));
    registerSyncRoutes(api, store);
    registerSearchRoutes(api, store);
    registerTokenRoutes(api, pats);
  });

  // Serve the built SPA in production (client/dist exists); dev uses the Vite proxy instead.
  if (existsSync(config.clientDist)) {
    await app.register(fastifyStatic, { root: config.clientDist });
    app.setNotFoundHandler((req, reply) => {
      if (req.method === 'GET' && !req.url.startsWith('/api/')) {
        return reply.sendFile('index.html');
      }
      return reply.code(404).send({ error: 'not found' });
    });
  }

  return app;
}
