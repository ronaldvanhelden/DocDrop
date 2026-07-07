import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Config } from './config.js';

declare module 'fastify' {
  interface FastifyRequest {
    userId: string;
  }
}

/**
 * Bearer JWT validation against the Entra tenant's JWKS. With AUTH_DISABLED
 * the x-debug-user header is trusted instead (local dev / sync testing only).
 */
export function buildAuthHook(config: Config, jwksOverride?: JWTVerifyGetKey) {
  let jwks: JWTVerifyGetKey | null = jwksOverride ?? null;

  return async function authHook(req: FastifyRequest, reply: FastifyReply): Promise<void> {
    if (config.authDisabled) {
      const user = req.headers['x-debug-user'];
      if (typeof user !== 'string' || !user) {
        return reply.code(401).send({ error: 'missing x-debug-user header (AUTH_DISABLED mode)' });
      }
      req.userId = user;
      return;
    }

    if (!config.entraTenantId || !config.entraClientId) {
      return reply.code(500).send({ error: 'server auth is not configured (set ENTRA_TENANT_ID / ENTRA_CLIENT_ID)' });
    }

    const auth = req.headers.authorization;
    if (!auth?.startsWith('Bearer ')) {
      return reply.code(401).send({ error: 'missing bearer token' });
    }

    jwks ??= createRemoteJWKSet(
      new URL(`https://login.microsoftonline.com/${config.entraTenantId}/discovery/v2.0/keys`)
    );

    try {
      const { payload } = await jwtVerify(auth.slice('Bearer '.length), jwks, {
        issuer: `https://login.microsoftonline.com/${config.entraTenantId}/v2.0`,
        // Entra emits either the App ID URI or the bare client id as audience
        audience: [`api://${config.entraClientId}`, config.entraClientId],
      });
      const oid = payload.oid;
      if (typeof oid !== 'string' || !oid) {
        return reply.code(401).send({ error: 'token missing oid claim' });
      }
      req.userId = oid;
    } catch (err) {
      req.log.info({ err }, 'token rejected');
      return reply.code(401).send({ error: 'invalid token' });
    }
  };
}
