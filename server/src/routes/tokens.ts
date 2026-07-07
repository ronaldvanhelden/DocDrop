import type { FastifyInstance } from 'fastify';
import type { CreatePatResponse, PatMeta } from '@docdrop/shared';
import type { PatStore } from '../patStore.js';

const createSchema = {
  body: {
    type: 'object',
    properties: {
      label: { type: 'string', maxLength: 100, default: '' },
    },
  },
} as const;

/**
 * Personal Access Token management, scoped to the authenticated user (req.userId
 * is resolved by the auth hook — Entra oid, debug user, or an existing PAT).
 */
export function registerTokenRoutes(app: FastifyInstance, pats: PatStore): void {
  app.post<{ Body: { label?: string } }>(
    '/api/tokens',
    { schema: createSchema },
    async (req): Promise<CreatePatResponse> => {
      const label = req.body?.label ?? '';
      const now = Date.now();
      const { id, token } = pats.create(req.userId, label, now);
      return { id, token, label, created_at: now, last_used_at: null };
    }
  );

  app.get('/api/tokens', async (req): Promise<PatMeta[]> => pats.list(req.userId));

  app.delete<{ Params: { id: string } }>('/api/tokens/:id', async (req, reply) => {
    if (!pats.revoke(req.params.id, req.userId)) {
      return reply.code(404).send({ error: 'token not found' });
    }
    return reply.code(204).send();
  });
}
