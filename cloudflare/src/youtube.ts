// Minimal YouTube Data API v3 client for Workers, using fetch.

/**
 * The Workers Free plan allows 50 subrequests per invocation. Every call
 * here counts one, and stops cleanly before the limit so the run ends
 * with a report instead of an error.
 */
export class Budget {
  used = 0;
  constructor(readonly limit = 45) {}
  get left(): number {
    return this.limit - this.used;
  }
  take(): void {
    if (this.used >= this.limit) throw new BudgetExhausted();
    this.used += 1;
  }
}

export class BudgetExhausted extends Error {
  constructor() {
    super("Subrequest budget for this run is used up");
    this.name = "BudgetExhausted";
  }
}

export class YouTubeError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = "YouTubeError";
  }
}

export interface OAuthEnv {
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  GOOGLE_REFRESH_TOKEN?: string;
}

const API = "https://www.googleapis.com/youtube/v3";

export async function getAccessToken(env: OAuthEnv, budget: Budget, fetchFn: typeof fetch = fetch): Promise<string> {
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim();
  const refreshToken = env.GOOGLE_REFRESH_TOKEN?.trim();
  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error("Missing GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET or GOOGLE_REFRESH_TOKEN secret");
  }
  budget.take();
  const res = await fetchFn("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok) throw new YouTubeError(res.status, `Token refresh failed (${res.status})`);
  const data = (await res.json()) as { access_token?: string };
  if (!data.access_token) throw new Error("Token refresh returned no access_token");
  return data.access_token;
}

export class YouTube {
  constructor(
    private readonly token: string,
    readonly budget: Budget,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  private async call<T>(method: string, path: string, params: Record<string, string>, body?: unknown): Promise<T> {
    this.budget.take();
    const url = new URL(`${API}/${path}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const res = await this.fetchFn(url.toString(), {
      method,
      headers: {
        authorization: `Bearer ${this.token}`,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => "");
      throw new YouTubeError(res.status, `${method} ${path} failed (${res.status}) ${text.slice(0, 200)}`);
    }
    if (res.status === 204) return undefined as T;
    const text = await res.text();
    return (text ? JSON.parse(text) : undefined) as T;
  }

  get<T>(path: string, params: Record<string, string>): Promise<T> {
    return this.call<T>("GET", path, params);
  }
  post<T>(path: string, params: Record<string, string>, body?: unknown): Promise<T> {
    return this.call<T>("POST", path, params, body);
  }
  delete(path: string, params: Record<string, string>): Promise<void> {
    return this.call<void>("DELETE", path, params);
  }
}

export interface Page<T> {
  items?: T[];
  nextPageToken?: string;
}

/** Reads every page of a list call, stopping early when the budget runs low. */
export async function listAll<T>(
  yt: YouTube,
  path: string,
  params: Record<string, string>,
  reserve: number,
): Promise<{ items: T[]; complete: boolean }> {
  const items: T[] = [];
  let pageToken: string | undefined;
  do {
    if (yt.budget.left <= reserve) return { items, complete: false };
    const page = await yt.get<Page<T>>(path, { ...params, maxResults: "50", ...(pageToken ? { pageToken } : {}) });
    items.push(...(page.items ?? []));
    pageToken = page.nextPageToken;
  } while (pageToken);
  return { items, complete: true };
}
