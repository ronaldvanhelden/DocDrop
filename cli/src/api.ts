import type { PullResponse, PushChange, PushResponse } from '@docdrop/shared';

const MAX_RETRIES = 4;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const backoffMs = (attempt: number) => 500 * 2 ** attempt;

/** Thin HTTP client for the DocDrop sync API, authenticated by a Personal Access Token. */
export class DocDropClient {
  private readonly base: string;

  constructor(server: string, private token: string) {
    this.base = server.replace(/\/+$/, '');
  }

  private async request(path: string, init: RequestInit): Promise<Response> {
    const url = this.base + path;
    const headers = { ...(init.headers ?? {}), Authorization: `Bearer ${this.token}` };
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await fetch(url, { ...init, headers });
      } catch (err) {
        if (attempt >= MAX_RETRIES) throw err;
        await sleep(backoffMs(attempt));
        continue;
      }
      // ride out rate limits (429) and transient server errors (5xx)
      if ((res.status === 429 || res.status >= 500) && attempt < MAX_RETRIES) {
        const retryAfter = Number(res.headers.get('retry-after'));
        await sleep(Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : backoffMs(attempt));
        continue;
      }
      return res;
    }
  }

  private async check(res: Response, what: string): Promise<Response> {
    if (res.ok) return res;
    if (res.status === 401) throw new Error('authentication failed — check your token (DOCDROP_TOKEN / --token)');
    throw new Error(`${what} failed: ${res.status} ${res.statusText}`);
  }

  async pull(since: number, limit: number): Promise<PullResponse> {
    const res = await this.check(await this.request(`/api/sync/pull?since=${since}&limit=${limit}`, {}), 'pull');
    return (await res.json()) as PullResponse;
  }

  async push(changes: PushChange[]): Promise<PushResponse> {
    const res = await this.check(
      await this.request('/api/sync/push', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ changes }),
      }),
      'push'
    );
    return (await res.json()) as PushResponse;
  }
}
