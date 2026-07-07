import {
  PublicClientApplication,
  InteractionRequiredAuthError,
  type AccountInfo,
} from '@azure/msal-browser';
import type { AppConfig } from '@docdrop/shared';

/**
 * Entra ID auth, offline-compatible: token acquisition returns null when
 * offline or signed out — the app stays fully usable and sync just waits.
 * When the server reports no Entra config (AUTH_DISABLED), we fall back to a
 * locally-chosen debug identity sent via the x-debug-user header.
 */
const CONFIG_KEY = 'docdrop-config';
let msal: PublicClientApplication | null = null;
let config: AppConfig | null = null;
let scopes: string[] = [];

async function fetchConfig(): Promise<AppConfig> {
  try {
    const res = await fetch('/api/config');
    if (res.ok) {
      const cfg = (await res.json()) as AppConfig;
      localStorage.setItem(CONFIG_KEY, JSON.stringify(cfg));
      return cfg;
    }
  } catch {
    // offline — fall through to cache
  }
  const cached = localStorage.getItem(CONFIG_KEY);
  return cached ? (JSON.parse(cached) as AppConfig) : { auth: null };
}

export async function initAuth(): Promise<void> {
  config = await fetchConfig();
  if (!config.auth) return; // dev mode / auth disabled

  const { tenantId, clientId } = config.auth;
  scopes = [`api://${clientId}/Notes.ReadWrite`];
  msal = new PublicClientApplication({
    auth: {
      clientId,
      authority: `https://login.microsoftonline.com/${tenantId}`,
      redirectUri: window.location.origin,
    },
    // localStorage so an installed PWA stays signed in across launches
    cache: { cacheLocation: 'localStorage' },
  });
  await msal.initialize();
  const result = await msal.handleRedirectPromise();
  if (result?.account) msal.setActiveAccount(result.account);
  else if (!msal.getActiveAccount() && msal.getAllAccounts().length > 0) {
    msal.setActiveAccount(msal.getAllAccounts()[0]);
  }
}

export function isAuthConfigured(): boolean {
  return config?.auth != null;
}

export function getAccount(): AccountInfo | null {
  return msal?.getActiveAccount() ?? null;
}

export async function signIn(): Promise<void> {
  if (!msal) return;
  await msal.loginRedirect({ scopes });
}

export async function signOut(): Promise<void> {
  if (!msal) return;
  await msal.logoutRedirect();
}

/** Headers for API calls: Bearer token, or x-debug-user in dev mode. Null = cannot authenticate right now. */
export async function getAuthHeaders(): Promise<Record<string, string> | null> {
  if (!config) return null;
  if (!config.auth) {
    let user = localStorage.getItem('docdrop-debug-user');
    if (!user) {
      user = `dev-${crypto.randomUUID().slice(0, 8)}`;
      localStorage.setItem('docdrop-debug-user', user);
    }
    return { 'x-debug-user': user };
  }
  if (!msal) return null;
  const account = msal.getActiveAccount();
  if (!account) return null;
  try {
    const result = await msal.acquireTokenSilent({ scopes, account });
    return { Authorization: `Bearer ${result.accessToken}` };
  } catch (err) {
    if (err instanceof InteractionRequiredAuthError && navigator.onLine) {
      await msal.acquireTokenRedirect({ scopes, account });
    }
    return null; // offline or interaction pending — sync waits
  }
}
