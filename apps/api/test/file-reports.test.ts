import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Database } from "../src/db.js";
import { fileNextReport, retryDelay } from "../src/file-reports.js";
import type { GitHub } from "../src/github.js";
import { completeScreenshot, createReport } from "../src/store.js";
import { createProject, createTestDatabase } from "./database.js";

let db: Database;
let remove: () => Promise<void>;
let projectId: string;

beforeEach(async () => {
  vi.spyOn(console, "log").mockImplementation(() => undefined);
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  ({ db, remove } = await createTestDatabase());
  projectId = (await createProject(db)).id;
});
afterEach(() => remove());

function fakeGitHub() {
  return {
    createIssue: vi.fn<GitHub["createIssue"]>().mockResolvedValue(7),
    findIssue: vi.fn<GitHub["findIssue"]>().mockResolvedValue(undefined),
  };
}
const add = (key = "key") => createReport(db, projectId, key, { message: "It broke" });
const makeJobsDue = () => db.query("UPDATE jobs SET run_at = now()");
const state = async () => {
  const { rows } = await db.query(
    `SELECT r.status, r.issue_number, j.attempts, j.last_error, j.run_at > now() AS waiting
     FROM reports r LEFT JOIN jobs j ON j.report_id = r.id`,
  );
  return rows;
};

test("files a report once", async () => {
  const github = fakeGitHub();
  const { id } = await add();
  expect(await fileNextReport(db, github)).toBe(true);
  expect(await fileNextReport(db, github)).toBe(false);

  expect(github.createIssue).toHaveBeenCalledOnce();
  expect(github.createIssue.mock.calls[0]?.[1]).toMatchObject({ id, message: "It broke" });
  expect(await state()).toMatchObject([{ status: "open", issue_number: 7, attempts: null }]);
});

test("includes the screenshot only if it was uploaded", async () => {
  const github = fakeGitHub();
  const report = { message: "It broke", screenshot: true };
  const { id } = await createReport(db, projectId, "uploaded", report);
  await createReport(db, projectId, "never uploaded", report);
  expect(await fileNextReport(db, github)).toBe(false); // both still wait

  await completeScreenshot(db, projectId, id);
  await fileNextReport(db, github);
  expect(await fileNextReport(db, github)).toBe(false);
  await makeJobsDue(); // as if the wait is over
  await fileNextReport(db, github);
  const filed = github.createIssue.mock.calls.map(([, { screenshotToken }]) => screenshotToken);
  expect(filed).toEqual([expect.any(String), undefined]);
});

test("a GitHub outage only delays the issue", async () => {
  const github = fakeGitHub();
  github.createIssue.mockRejectedValueOnce(new Error("GitHub answered 503"));
  await add();

  await fileNextReport(db, github);
  expect(await state()).toEqual([
    { status: "pending", issue_number: null, attempts: 1, last_error: "GitHub answered 503", waiting: true },
  ]);
  expect(await fileNextReport(db, github)).toBe(false); // not due yet

  await makeJobsDue();
  await fileNextReport(db, github);
  expect(await state()).toMatchObject([{ status: "open", issue_number: 7 }]);
});

test("does not create a second issue if GitHub's first answer was lost", async () => {
  const github = fakeGitHub();
  github.createIssue.mockRejectedValueOnce(new Error("timeout"));
  github.findIssue.mockResolvedValue(42);
  await add();
  await fileNextReport(db, github);
  await makeJobsDue();
  await fileNextReport(db, github);

  expect(github.createIssue).toHaveBeenCalledOnce();
  expect(await state()).toMatchObject([{ status: "open", issue_number: 42 }]);
});

test("workers running at the same time never take the same job", async () => {
  const github = fakeGitHub();
  github.createIssue.mockImplementation(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    return 7;
  });
  for (let i = 0; i < 5; i++) await add(`key-${i}`);
  const worker = async () => {
    while (await fileNextReport(db, github));
  };
  await Promise.all([worker(), worker(), worker(), worker()]);

  const filed = github.createIssue.mock.calls.map(([, report]) => report.id);
  expect(filed).toHaveLength(5);
  expect(new Set(filed).size).toBe(5);
});

test("the delay doubles up to an hour", () => {
  expect(retryDelay(1, 1)).toBe(5);
  expect(retryDelay(1, 0)).toBe(2.5);
  expect(retryDelay(2, 1)).toBe(10);
  expect(retryDelay(50, 1)).toBe(3600);
});
