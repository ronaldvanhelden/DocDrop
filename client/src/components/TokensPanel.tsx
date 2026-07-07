import { useEffect, useState } from 'react';
import type { CreatePatResponse, PatMeta } from '@docdrop/shared';
import { useUiStore } from '../app/store';
import { getAuthHeaders } from '../auth/msal';

/**
 * Manage Personal Access Tokens: the credential the `docdrop` CLI uses to sync
 * notes to disk and back. The plaintext token is shown exactly once at creation.
 */
export function TokensPanel() {
  const { tokensOpen, setTokensOpen } = useUiStore();
  const [tokens, setTokens] = useState<PatMeta[]>([]);
  const [label, setLabel] = useState('');
  const [created, setCreated] = useState<CreatePatResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (tokensOpen) {
      setCreated(null);
      setError(null);
      setLabel('');
      void refresh();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tokensOpen]);

  const api = async (path: string, init?: RequestInit): Promise<Response> => {
    const headers = await getAuthHeaders();
    if (!headers) throw new Error('Sign in to manage tokens.');
    return fetch(path, { ...init, headers: { ...headers, ...(init?.headers ?? {}) } });
  };

  const refresh = async () => {
    try {
      const res = await api('/api/tokens');
      if (!res.ok) throw new Error(`Failed to load tokens (${res.status}).`);
      setTokens((await res.json()) as PatMeta[]);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await api('/api/tokens', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label: label.trim() }),
      });
      if (!res.ok) throw new Error(`Failed to create token (${res.status}).`);
      setCreated((await res.json()) as CreatePatResponse);
      setLabel('');
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (id: string) => {
    if (!confirm('Revoke this token? Any CLI using it will stop working.')) return;
    try {
      const res = await api(`/api/tokens/${id}`, { method: 'DELETE' });
      if (!res.ok && res.status !== 204) throw new Error(`Failed to revoke token (${res.status}).`);
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  if (!tokensOpen) return null;

  const cliHint = `DOCDROP_TOKEN=<token> docdrop pull ./vault --server ${window.location.origin}`;

  return (
    <div className="modal-backdrop" onClick={() => setTokensOpen(false)}>
      <div className="modal tokens-panel" onClick={(e) => e.stopPropagation()}>
        <div className="tokens-header">
          <h2>Access tokens</h2>
          <button className="tokens-close" title="Close" onClick={() => setTokensOpen(false)}>
            ✕
          </button>
        </div>
        <p className="tokens-intro">
          Personal Access Tokens let the <code>docdrop</code> CLI sync your notes to disk and back.
        </p>

        {error && <div className="tokens-error">{error}</div>}

        {created ? (
          <div className="tokens-reveal">
            <p>
              <strong>Copy your new token now</strong> — it won't be shown again.
            </p>
            <div className="tokens-reveal-row">
              <code>{created.token}</code>
              <button onClick={() => void navigator.clipboard?.writeText(created.token)}>Copy</button>
            </div>
            <p className="tokens-cli-hint">
              Use it with the CLI:
              <br />
              <code>{cliHint}</code>
            </p>
            <button className="tokens-done" onClick={() => setCreated(null)}>
              Done
            </button>
          </div>
        ) : (
          <div className="tokens-create">
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && !busy && void create()}
              placeholder="Label (e.g. laptop)"
              maxLength={100}
            />
            <button disabled={busy} onClick={() => void create()}>
              Create token
            </button>
          </div>
        )}

        <ul className="tokens-list">
          {tokens.map((t) => (
            <li key={t.id}>
              <span className="tokens-label">{t.label || '(no label)'}</span>
              <span className="tokens-meta">
                created {new Date(t.created_at).toLocaleDateString()}
                {t.last_used_at ? ` · last used ${new Date(t.last_used_at).toLocaleDateString()}` : ' · never used'}
              </span>
              <button className="tokens-revoke" title="Revoke" onClick={() => void revoke(t.id)}>
                ✕
              </button>
            </li>
          ))}
          {tokens.length === 0 && <li className="tokens-empty">No tokens yet.</li>}
        </ul>
      </div>
    </div>
  );
}
