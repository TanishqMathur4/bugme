import type { CreateReportRequest } from "@bugme/shared";
import { Api, createIdempotencyKey, RefusedError } from "./api.js";
import { readContext } from "./context.js";
import { captureErrors, ErrorBuffer } from "./errors.js";
import { safely } from "./safely.js";
import type { capture } from "./screenshot.js";
import { createUi, type SentReport, type Ui } from "./ui.js";
import { toImage, uploadImage } from "./upload.js";

export interface WidgetOptions {
  /** Public key of your project, starting with pk_. */
  projectKey: string;
  /** Address of the BugMe API, such as https://api.example.com. */
  apiUrl: string;
  /** Adds a masked screenshot of the page, which the user can remove. On by default. */
  screenshots?: boolean;
}

export interface Widget {
  /** Opens the report form. */
  open(): void;
  /** Removes the button, the form and all listeners. */
  destroy(): void;
}

/** Show the button after this long even if the API has not answered. */
const CONFIG_WAIT_MS = 3000;

const inactiveWidget: Widget = { open: () => undefined, destroy: () => undefined };
let current: Widget | undefined;

/** Each build finds the screenshot code in its own way, so it is passed in. */
export function initWith(takeScreenshot: typeof capture, options: WidgetOptions): Widget {
  if (typeof window === "undefined") return inactiveWidget; // server rendering
  current ??= safely(() => start(takeScreenshot, options), undefined);
  return current ?? inactiveWidget;
}

function start(takeScreenshot: typeof capture, { projectKey, apiUrl, screenshots = true }: WidgetOptions): Widget {
  const api = new Api(apiUrl, projectKey);
  const buffer = new ErrorBuffer();
  let ui: Ui | undefined;
  let openWhenReady = false;
  let destroyed = false;

  // Record errors right away, even while the page and the config are still loading.
  const stopCapturing = captureErrors(buffer);

  let unsent: { report: CreateReportRequest; key: string } | undefined;
  const send = async (message: string, screenshot?: HTMLCanvasElement): Promise<SentReport> => {
    const image = screenshot && (await toImage(screenshot).catch(() => undefined));
    // Sending the same text again after a failure repeats the key, in case the first one arrived.
    if (unsent?.report.message !== message) {
      unsent = {
        report: { message, context: readContext(buffer.list()) },
        key: createIdempotencyKey(),
      };
    }
    const report = { ...unsent.report, ...(image ? { screenshot: true } : {}) };
    const { id, upload } = await api.sendReport(report, unsent.key).catch((error: unknown) => {
      warnIfRefused(error);
      throw error;
    });
    unsent = undefined;
    if (!screenshot) return { id, screenshotFailed: false };
    try {
      if (!image || !upload) throw new Error("BugMe: there is nowhere to upload the screenshot");
      await uploadImage(upload, image);
      await api.completeReport(id);
      return { id, screenshotFailed: false };
    } catch {
      return { id, screenshotFailed: true }; // the report itself has arrived
    }
  };

  void Promise.all([shouldShow(api), documentReady()])
    .then(([show]) => {
      if (!show || destroyed) return;
      ui = createUi(send, screenshots ? takeScreenshot : undefined);
      if (openWhenReady) ui.open();
    })
    .catch(() => undefined);

  const widget: Widget = {
    open: () =>
      safely(() => {
        if (ui) ui.open();
        else openWhenReady = true;
      }, undefined),
    destroy: () =>
      safely(() => {
        if (destroyed) return;
        destroyed = true;
        current = undefined;
        stopCapturing();
        ui?.remove();
      }, undefined),
  };
  return widget;
}

/** False if the project is switched off or refuses this site. An unreachable API still shows the button. */
function shouldShow(api: Api): Promise<boolean> {
  const answer = api.isEnabled().catch((error: unknown) => {
    warnIfRefused(error);
    return !(error instanceof RefusedError);
  });
  const giveUp = new Promise<boolean>((resolve) => setTimeout(resolve, CONFIG_WAIT_MS, true));
  return Promise.race([answer, giveUp]);
}

function documentReady(): Promise<void> {
  if (document.body) return Promise.resolve();
  return new Promise((resolve) => {
    document.addEventListener("DOMContentLoaded", () => resolve(), { once: true });
  });
}

/** Tells the site's developer what to fix, such as a wrong key or a missing origin. */
function warnIfRefused(error: unknown): void {
  if (error instanceof RefusedError) console.warn(`BugMe: ${error.message}`);
}
