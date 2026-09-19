import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Config } from './config.js';

declare module 'fastify' {
  interface FastifyRequest {
    userId: string;
  }
}

export interface AuthHookOptions {
  /** Test-only local JWKS override, in place of the remote Entra key set. */
  jwks?: JWTVerifyGetKey;
  /** Resolve a Personal Access Token to its user id, or null if unknown/revoked. */
  verifyPat?: (token: string) => string | null;
}

/**
 * Bearer JWT validation against the Entra tenant's JWKS. A Personal Access Token
 * (Bearer ddp_…) is checked first and works in every mode; with AUTH_DISABLED the
 * x-debug-user header is trusted instead (local dev / sync testing only).
 */
export function buildAuthHook(config: Config, opts: AuthHookOptions = {}) {
  let jwks: JWTVerifyGetKey | null = opts.jwks ?? null;

  return async function authHook(req: FastifyRequest, reply: FastifyReply): Promise<void> {
    // A PAT is recognizable by its prefix and can never be a valid JWT, so resolve
    // it (or reject it) up front, independent of AUTH_DISABLED / Entra configuration.
    const bearer = req.headers.authorization;
    if (bearer?.startsWith('Bearer ddp_')) {
      const userId = opts.verifyPat?.(bearer.slice('Bearer '.length));
      if (!userId) {
        return reply.code(401).send({ error: 'invalid or revoked token' });
      }
      req.userId = userId;
      return;
    }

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
