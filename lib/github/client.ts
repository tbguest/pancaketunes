import "server-only";

/**
 * Thin GitHub API wrapper. Nothing in here is ever imported by a client
 * component — `server-only` makes that a build error rather than a leak.
 */

export type GitHubConfig = {
  token: string;
  owner: string;
  repo: string;
  branch: string;
};

export class GitHubError extends Error {
  /**
   * `message` is the technical version for the logs. `status` is 0 when GitHub
   * never answered, and `detail` is GitHub's own explanation, if it gave one.
   */
  constructor(
    message: string,
    readonly status: number,
    readonly detail = "",
  ) {
    super(message);
    this.name = "GitHubError";
  }

  /** What to show the person who pressed Save. */
  get userMessage(): string {
    if (this.status === 0) {
      return "Couldn't reach GitHub, so this may not have saved. Check whether it did, then try again.";
    }
    if (this.status === 401) {
      return "GitHub rejected the app's access token. It has probably expired and needs replacing.";
    }
    if (this.status === 429 || /rate limit/i.test(this.detail)) {
      return "GitHub is limiting requests right now. Wait a few minutes and try again.";
    }
    if (this.status === 403 || this.status === 404) {
      return "GitHub refused access. Check that the app's token can read and write this repository.";
    }
    if (this.status >= 500) {
      return "GitHub is having trouble right now. Wait a minute and try again.";
    }
    return `GitHub rejected the change: ${this.detail || `error ${this.status}`}`;
  }
}

/** Thrown when a write is rejected because the file changed underneath us. */
export class ConflictError extends Error {
  constructor(message = "This item was changed by someone else. Refresh and try again.") {
    super(message);
    this.name = "ConflictError";
  }
}

let cachedConfig: GitHubConfig | null | undefined;

/**
 * Returns null when GitHub isn't configured, which is the signal to fall back
 * to the local filesystem adapter during development.
 */
export function getGitHubConfig(): GitHubConfig | null {
  if (cachedConfig !== undefined) return cachedConfig;

  const token = process.env.GITHUB_TOKEN;
  const repository = process.env.GITHUB_REPOSITORY;

  if (!token || !repository) {
    cachedConfig = null;
    return null;
  }

  const [owner, repo] = repository.split("/");
  if (!owner || !repo) {
    throw new Error(`GITHUB_REPOSITORY must look like "owner/repo", got "${repository}"`);
  }

  cachedConfig = { token, owner, repo, branch: process.env.GITHUB_BRANCH || "main" };
  return cachedConfig;
}

function headers(config: GitHubConfig) {
  return {
    Authorization: `Bearer ${config.token}`,
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "Content-Type": "application/json",
  };
}

/** `fetch` that reports a dropped connection as a GitHubError. */
async function send(url: string, init: RequestInit): Promise<Response> {
  try {
    // Data freshness is managed by our own cache in lib/data.ts.
    return await fetch(url, { ...init, cache: "no-store" });
  } catch (error) {
    throw new GitHubError(`Could not reach GitHub: ${String(error)}`, 0);
  }
}

/** GitHub error bodies are JSON with a `message`; proxies may send HTML. */
function errorDetail(body: string): string {
  try {
    const parsed: unknown = JSON.parse(body);
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      "message" in parsed &&
      typeof parsed.message === "string"
    ) {
      return parsed.message;
    }
  } catch {
    // Not JSON, so there is nothing readable to pass on.
  }
  return "";
}

/**
 * 409 and 422 usually mean the file moved on, but GitHub also uses them for
 * branch rules and invalid requests, where "refresh and try again" is bad advice.
 */
function isConflict(status: number, detail: string): boolean {
  if (status === 409) return !/repository rule/i.test(detail);
  // Creating a file that already exists: `"sha" wasn't supplied.`
  return status === 422 && /"sha" wasn't supplied/i.test(detail);
}

export async function restRequest<T>(
  config: GitHubConfig,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const response = await send(`https://api.github.com${path}`, {
    ...init,
    headers: { ...headers(config), ...(init.headers ?? {}) },
  });

  if (!response.ok) {
    const body = await response.text();
    const detail = errorDetail(body);
    if (isConflict(response.status, detail)) throw new ConflictError();
    throw new GitHubError(
      `GitHub ${init.method ?? "GET"} ${path} failed (${response.status}): ${body.slice(0, 300)}`,
      response.status,
      detail,
    );
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export async function graphqlRequest<T>(
  config: GitHubConfig,
  query: string,
  variables: Record<string, unknown>,
): Promise<T> {
  const response = await send("https://api.github.com/graphql", {
    method: "POST",
    headers: headers(config),
    body: JSON.stringify({ query, variables }),
  });

  if (!response.ok) {
    const body = await response.text();
    throw new GitHubError(
      `GitHub GraphQL failed (${response.status}): ${body.slice(0, 300)}`,
      response.status,
      errorDetail(body),
    );
  }

  const payload = (await response.json()) as { data?: T; errors?: Array<{ message: string }> };
  if (payload.errors?.length) {
    const detail = payload.errors.map((e) => e.message).join("; ");
    throw new GitHubError(`GitHub GraphQL error: ${detail}`, 500, detail);
  }
  if (!payload.data) throw new GitHubError("GitHub GraphQL returned no data", 500);

  return payload.data;
}
