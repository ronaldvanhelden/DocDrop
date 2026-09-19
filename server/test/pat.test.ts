import { test } from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import { SignJWT, exportJWK, generateKeyPair, createLocalJWKSet } from 'jose';
import { openDb } from '../src/db.js';
import { PatStore } from '../src/patStore.js';
import { buildAuthHook } from '../src/auth.js';
import { loadConfig } from '../src/config.js';
import { buildServer } from '../src/app.js';

const TENANT = '11111111-2222-3333-4444-555555555555';
const CLIENT = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

function whoamiApp(config: ReturnType<typeof loadConfig>, pats: PatStore, jwks?: ReturnType<typeof createLocalJWKSet>) {
  const app = Fastify({ logger: false });
  app.addHook('preHandler', buildAuthHook(config, { jwks, verifyPat: (t) => pats.verify(t) }));
  app.get('/whoami', async (req) => ({ user: req.userId }));
  return app;
}

test('PatStore: create returns a ddp_ token that verifies to its user', () => {
  const pats = new PatStore(openDb(':memory:'));
  const { id, token } = pats.create('alice', 'laptop');
  assert.ok(token.startsWith('ddp_'));
  assert.equal(pats.verify(token), 'alice');
  const listed = pats.list('alice');
  assert.equal(listed.length, 1);
  assert.equal(listed[0].id, id);
  assert.equal(listed[0].label, 'laptop');
  assert.ok(listed[0].last_used_at !== null); // verify() touched it
});

test('PatStore: unknown token does not verify', () => {
  const pats = new PatStore(openDb(':memory:'));
  assert.equal(pats.verify('ddp_nope'), null);
});

test('PatStore: revoke is owner-scoped and stops verification', () => {
  const pats = new PatStore(openDb(':memory:'));
  const { id, token } = pats.create('alice');
  assert.equal(pats.revoke(id, 'bob'), false); // not bob's token
  assert.equal(pats.verify(token), 'alice');
  assert.equal(pats.revoke(id, 'alice'), true);
  assert.equal(pats.verify(token), null);
});

test('auth hook: valid PAT resolves userId with AUTH_DISABLED and no debug header', async () => {
  const pats = new PatStore(openDb(':memory:'));
  const { token } = pats.create('carol');
  const app = whoamiApp(loadConfig({ AUTH_DISABLED: 'true' } as NodeJS.ProcessEnv), pats);
  const res = await app.inject({ url: '/whoami', headers: { authorization: `Bearer ${token}` } });
  assert.equal(res.statusCode, 200);
  assert.equal(res.json().user, 'carol');
});

test('auth hook: revoked/unknown PAT is 401 (does not fall through to JWT)', async () => {
  const pats = new PatStore(openDb(':memory:'));
  const config = loadConfig({ ENTRA_TENANT_ID: TENANT, ENTRA_CLIENT_ID: CLIENT } as NodeJS.ProcessEnv);
  const app = whoamiApp(config, pats);
  const res = await app.inject({ url: '/whoami', headers: { authorization: 'Bearer ddp_bogus' } });
  assert.equal(res.statusCode, 401);
});

test('auth hook: PAT works alongside a configured Entra tenant; JWTs still validate', async () => {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = await exportJWK(publicKey);
  jwk.kid = 'test-key';
  const jwks = createLocalJWKSet({ keys: [jwk] });

  const pats = new PatStore(openDb(':memory:'));
  const { token: pat } = pats.create('dave');
  const config = loadConfig({ ENTRA_TENANT_ID: TENANT, ENTRA_CLIENT_ID: CLIENT } as NodeJS.ProcessEnv);
  const app = whoamiApp(config, pats, jwks);

  const patRes = await app.inject({ url: '/whoami', headers: { authorization: `Bearer ${pat}` } });
  assert.equal(patRes.json().user, 'dave');

  const jwt = await new SignJWT({ oid: 'entra-oid' })
    .setProtectedHeader({ alg: 'RS256', kid: 'test-key' })
    .setIssuedAt()
    .setExpirationTime('5m')
    .setIssuer(`https://login.microsoftonline.com/${TENANT}/v2.0`)
    .setAudience(`api://${CLIENT}`)
    .sign(privateKey);
  const jwtRes = await app.inject({ url: '/whoami', headers: { authorization: `Bearer ${jwt}` } });
  assert.equal(jwtRes.json().user, 'entra-oid');
});

test('HTTP: /api/tokens create → list → use → revoke round-trip (AUTH_DISABLED)', async () => {
  const app = await buildServer(
    loadConfig({ DB_PATH: ':memory:', AUTH_DISABLED: 'true', CLIENT_DIST: '/nonexistent' } as NodeJS.ProcessEnv)
  );

  const created = await app.inject({
    method: 'POST',
    url: '/api/tokens',
    headers: { 'x-debug-user': 'erin', 'content-type': 'application/json' },
    payload: { label: 'cli' },
  });
  assert.equal(created.statusCode, 200);
  const { id, token } = created.json();
  assert.ok(token.startsWith('ddp_'));

  const list = await app.inject({ method: 'GET', url: '/api/tokens', headers: { 'x-debug-user': 'erin' } });
  assert.equal(list.json().length, 1);
  assert.equal(list.json()[0].token, undefined); // secret never listed

  // the PAT authenticates a real sync call
  const pull = await app.inject({ method: 'GET', url: '/api/sync/pull?since=0', headers: { authorization: `Bearer ${token}` } });
  assert.equal(pull.statusCode, 200);

  const del = await app.inject({ method: 'DELETE', url: `/api/tokens/${id}`, headers: { 'x-debug-user': 'erin' } });
  assert.equal(del.statusCode, 204);
  const after = await app.inject({ method: 'GET', url: '/api/sync/pull?since=0', headers: { authorization: `Bearer ${token}` } });
  assert.equal(after.statusCode, 401);

  await app.close();
});

test('HTTP: a user cannot revoke another user\'s token', async () => {
  const app = await buildServer(
    loadConfig({ DB_PATH: ':memory:', AUTH_DISABLED: 'true', CLIENT_DIST: '/nonexistent' } as NodeJS.ProcessEnv)
  );
  const created = await app.inject({
    method: 'POST',
    url: '/api/tokens',
    headers: { 'x-debug-user': 'frank', 'content-type': 'application/json' },
    payload: {},
  });
  const { id } = created.json();
  const del = await app.inject({ method: 'DELETE', url: `/api/tokens/${id}`, headers: { 'x-debug-user': 'mallory' } });
  assert.equal(del.statusCode, 404);
  await app.close();
});
