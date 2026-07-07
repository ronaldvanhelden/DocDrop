import type { FastifyInstance } from 'fastify';
import type { PullResponse, PushRequest, PushResponse } from '@docdrop/shared';
import type { NotesStore } from '../notesStore.js';

const pushSchema = {
  body: {
    type: 'object',
    required: ['changes'],
    properties: {
      changes: {
        type: 'array',
        maxItems: 500,
        items: {
          type: 'object',
          required: ['id', 'path', 'title', 'content', 'updated_at', 'deleted', 'rev'],
          properties: {
            id: { type: 'string', minLength: 1, maxLength: 64 },
            path: { type: 'string', maxLength: 1024 },
            title: { type: 'string', maxLength: 512 },
            content: { type: 'string', maxLength: 1_000_000 },
            updated_at: { type: 'integer', minimum: 0 },
            deleted: { type: 'integer', enum: [0, 1] },
            rev: { type: 'integer', minimum: 0 },
          },
          additionalProperties: true,
        },
      },
    },
  },
} as const;

const pullSchema = {
  querystring: {
    type: 'object',
    properties: {
      since: { type: 'integer', minimum: 0, default: 0 },
      limit: { type: 'integer', minimum: 1, maximum: 500, default: 200 },
    },
  },
} as const;

export function registerSyncRoutes(app: FastifyInstance, store: NotesStore): void {
  app.post<{ Body: PushRequest }>('/api/sync/push', { schema: pushSchema }, async (req): Promise<PushResponse> => {
    return { results: store.applyChanges(req.body.changes, req.userId) };
  });

  app.get<{ Querystring: { since: number; limit: number } }>(
    '/api/sync/pull',
    { schema: pullSchema },
    async (req): Promise<PullResponse> => {
      const { since, limit } = req.query;
      return { ...store.pull(since, limit), serverTime: Date.now() };
    }
  );
}
