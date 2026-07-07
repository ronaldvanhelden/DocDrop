import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { SignJWT, exportJWK, generateKeyPair, createLocalJWKSet } from 'jose';
import { buildAuthHook } from '../src/auth.js';
import { loadConfig } from '../src/config.js';

const TENANT = '11111111-2222-3333-4444-555555555555';
const CLIENT = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

async function makeApp() {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = await exportJWK(publicKey);
  jwk.kid = 'test-key';
  const jwks = createLocalJWKSet({ keys: [jwk] });

  const config = loadConfig({
    ENTRA_TENANT_ID: TENANT,
    ENTRA_CLIENT_ID: CLIENT,
    DB_PATH: ':memory:',
  } as NodeJS.ProcessEnv);

  const app = Fastify({ logger: false });
  app.addHook('preHandler', buildAuthHook(config, { jwks }));
  app.get('/whoami', async (req) => ({ user: req.userId }));

  const sign = (claims: Record<string, unknown>, opts: { issuer?: string; audience?: string } = {}) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
      .setIssuedAt()
      .setExpirationTime('5m')
      .setIssuer(opts.issuer ?? `https://login.microsoftonline.com/${TENANT}/v2.0`)
      .setAudience(opts.audience ?? `api://${CLIENT}`)
      .sign(privateKey);

  return { app, sign };
}

test('valid token: oid becomes the user identity', async () => {
  const { app, sign } = await makeApp();
  const token = await sign({ oid: 'user-oid-123' });
  const res = await app.inject({ url: '/whoami', headers: { authorization: `Bearer ${token}` } });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().user, 'user-oid-123');
});

test('bare client-id audience is also accepted', async () => {
  const { app, sign } = await makeApp();
  const token = await sign({ oid: 'u1' }, { audience: CLIENT });
  const res = await app.inject({ url: '/whoami', headers: { authorization: `Bearer ${token}` } });
  assert.equal(res.statusCode, 200);
});

test('wrong issuer is rejected', async () => {
  const { app, sign } = await makeApp();
  const token = await sign({ oid: 'u1' }, { issuer: 'https://login.microsoftonline.com/other-tenant/v2.0' });
  const res = await app.inject({ url: '/whoami', headers: { authorization: `Bearer ${token}` } });
  assert.equal(res.statusCode, 401);
});

test('wrong audience is rejected', async () => {
  const { app, sign } = await makeApp();
  const token = await sign({ oid: 'u1' }, { audience: 'api://someone-else' });
  const res = await app.inject({ url: '/whoami', headers: { authorization: `Bearer ${token}` } });
  assert.equal(res.statusCode, 401);
});

test('token without oid is rejected', async () => {
  const { app, sign } = await makeApp();
  const token = await sign({ name: 'no oid here' });
  const res = await app.inject({ url: '/whoami', headers: { authorization: `Bearer ${token}` } });
  assert.equal(res.statusCode, 401);
});

test('missing bearer header is rejected', async () => {
  const { app } = await makeApp();
  const res = await app.inject({ url: '/whoami' });
  assert.equal(res.statusCode, 401);
});
