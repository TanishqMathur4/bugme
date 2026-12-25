export interface Report {
  id: string;
  message: string;
}

export type CreateIssue = (report: Report) => Promise<void>;

interface GitHubOptions {
  token: string;
  owner: string;
  repo: string;
  fetch?: typeof fetch;
}

const TITLE_LENGTH = 80;
const TIMEOUT_MS = 10_000;

export function createGitHubIssues(options: GitHubOptions): CreateIssue {
  const send = options.fetch ?? fetch;
  const url = `https://api.github.com/repos/${encodeURIComponent(options.owner)}/${encodeURIComponent(options.repo)}/issues`;

  return async (report) => {
    const response = await send(url, {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${options.token}`,
        "Content-Type": "application/json",
        "User-Agent": "bugme-api",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      body: JSON.stringify({ title: issueTitle(report.message), body: issueBody(report) }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    // Only 201 means "created". A renamed repo redirects, which can end in a misleading 200.
    if (response.status !== 201) {
      const detail = (await response.text()).slice(0, 500);
      throw new Error(`GitHub answered ${response.status}: ${detail}`);
    }
  };
}

export function issueTitle(message: string): string {
  const firstLine = message.split(/\r?\n/, 1)[0] ?? "";
  const characters = Array.from(firstLine);
  return characters.length > TITLE_LENGTH
    ? `${characters.slice(0, TITLE_LENGTH - 1).join("")}…`
    : firstLine;
}

/** Puts the message in a code block, so @mentions, links and images in it do nothing. */
export function issueBody(report: Report): string {
  const backtickRuns = report.message.match(/`+/g) ?? [];
  const longest = Math.max(0, ...backtickRuns.map((run) => run.length));
  const fence = "`".repeat(Math.max(3, longest + 1));
  return `${fence}text\n${report.message}\n${fence}\n\nBugMe report ID: \`${report.id}\``;
}
