export interface Config {
  port: number;
  dbPath: string;
  entraTenantId: string;
  entraClientId: string;
  authDisabled: boolean;
  clientDist: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const authDisabled = env.AUTH_DISABLED === 'true';
  if (authDisabled && env.NODE_ENV === 'production') {
    console.warn(
      '[docdrop] WARNING: AUTH_DISABLED=true in production — the API trusts the x-debug-user header. Do not expose this instance.'
    );
  }
  return {
    port: Number(env.PORT ?? 3001),
    dbPath: env.DB_PATH ?? './data/docdrop.sqlite',
    entraTenantId: env.ENTRA_TENANT_ID ?? '',
    entraClientId: env.ENTRA_CLIENT_ID ?? '',
    authDisabled,
    clientDist: env.CLIENT_DIST ?? new URL('../../client/dist', import.meta.url).pathname,
  };
}
