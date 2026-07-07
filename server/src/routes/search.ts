import type { FastifyInstance } from 'fastify';
import type { SearchResult } from '@docdrop/shared';
import type { NotesStore } from '../notesStore.js';

export function registerSearchRoutes(app: FastifyInstance, store: NotesStore): void {
  app.get<{ Querystring: { q?: string } }>(
    '/api/search',
    { schema: { querystring: { type: 'object', properties: { q: { type: 'string', maxLength: 256 } } } } },
    async (req): Promise<SearchResult[]> => {
      return store.search(req.query.q ?? '');
    }
  );
}
