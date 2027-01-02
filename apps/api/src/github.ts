import type { CapturedError, ReportContext } from "@bugme/shared";
import type { GetToken } from "./github-auth.js";
import type { Job, Repo } from "./store.js";

export type Report = Omit<Job["report"], "createdAt">;

export interface GitHub {
  /** Creates the issue and returns its number. */
  createIssue(repo: Repo, report: Report): Promise<number>;
  /** Finds the issue an earlier attempt created, in case its response was lost. */
  findIssue(repo: Repo, report: Job["report"]): Promise<number | undefined>;
}

interface GitHubOptions {
  getToken: GetToken;
  apiUrl: string;
  /** Address of our own API, for screenshot links. */
  publicApiUrl: string;
  fetch?: typeof fetch;
}

interface Issue {
  number: number;
  body: string | null;
}

const TITLE_LENGTH = 80;
const TIMEOUT_MS = 10_000;
const PAGE_SIZE = 100;
const MAX_PAGES = 5;

export function createGitHub({ getToken, apiUrl, publicApiUrl, fetch: send = fetch }: GitHubOptions): GitHub {
  const request = async (repo: Repo, query: string, expectedStatus: number, issue?: object) => {
    const url = `${apiUrl}/repos/${encodeURIComponent(repo.owner)}/${encodeURIComponent(repo.repo)}/issues${query}`;
    const response = await send(url, {
      method: issue ? "POST" : "GET",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${await getToken(repo)}`,
        "Content-Type": "application/json",
        "User-Agent": "bugme-api",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      ...(issue ? { body: JSON.stringify(issue) } : {}),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // Exact, because creating in a renamed repo redirects and can end in a misleading 200.
    if (response.status !== expectedStatus) {
      const detail = (await response.text()).slice(0, 500);
      throw new Error(`GitHub answered ${response.status}: ${detail}`);
    }
    return response.json();
  };

  return {
    async createIssue(repo, report) {
      const issue = { title: issueTitle(report.message), body: issueBody(report, publicApiUrl) };
      const created = (await request(repo, "", 201, issue)) as Issue;
      return created.number;
    },

    async findIssue(repo, report) {
      // A minute earlier than the report, in case GitHub's clock is behind ours.
      const since = new Date(report.createdAt.getTime() - 60_000).toISOString();
      for (let page = 1; page <= MAX_PAGES; page++) {
        const query = `?state=all&sort=created&direction=desc&since=${since}&per_page=${PAGE_SIZE}&page=${page}`;
        const issues = (await request(repo, query, 200)) as Issue[];
        const match = issues.find((issue) => issue.body?.trimEnd().endsWith(reportIdLine(report.id)));
        if (match) return match.number;
        if (issues.length < PAGE_SIZE) return undefined;
      }
      return undefined;
    },
  };
}

function reportIdLine(id: string): string {
  return `BugMe report ID: \`${id}\``;
}

export function issueTitle(message: string): string {
  const firstLine = message.split(/\r?\n/, 1)[0] ?? "";
  const characters = Array.from(firstLine);
  return characters.length > TITLE_LENGTH
    ? `${characters.slice(0, TITLE_LENGTH - 1).join("")}…`
    : firstLine;
}

export function issueBody({ id, message, context, screenshotToken }: Report, publicApiUrl: string): string {
  const parts = [codeBlock(message)];
  if (screenshotToken) {
    // A link, not an image: GitHub would keep a public copy of an image.
    parts.push(`[View screenshot](${publicApiUrl}/v1/screenshots/${screenshotToken}) (deleted after 90 days)`);
  }
  if (context) {
    parts.push("### Context", codeBlock(contextText(context)));
    if (context.errors.length > 0) {
      parts.push(
        `### Recent errors (${context.errors.length}, oldest first)`,
        codeBlock(context.errors.map(errorText).join("\n\n")),
      );
    }
  }
  parts.push(reportIdLine(id));
  return parts.join("\n\n");
}

function contextText({ url, userAgent, viewport }: ReportContext): string {
  return [
    `Page:     ${url}`,
    `Browser:  ${userAgent}`,
    `Viewport: ${viewport.width} x ${viewport.height}`,
  ].join("\n");
}

function errorText({ time, type, message, stack }: CapturedError): string {
  return `[${time}] ${type}: ${message}${stack ? `\n${stack}` : ""}`;
}

/** Everything a visitor sends goes in a code block, so @mentions, links and images do nothing. */
function codeBlock(text: string): string {
  const backtickRuns = text.match(/`+/g) ?? [];
  const longest = Math.max(0, ...backtickRuns.map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}text\n${text}\n${fence}`;
}
