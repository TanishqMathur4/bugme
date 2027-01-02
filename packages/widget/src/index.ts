import type { CreateReportRequest } from "@bugme/shared";
import { Api, createIdempotencyKey, RefusedError } from "./api.js";
import { readContext } from "./context.js";
import { captureErrors, ErrorBuffer } from "./errors.js";
import { takeScreenshot } from "./load-screenshot.js";
import { safely } from "./safely.js";
import { createUi, type Ui } from "./ui.js";

export interface WidgetOptions {
  /** Public key of your project, starting with pk_. */
  projectKey: string;
  /** Address of the BugMe API, such as https://api.example.com. */
  apiUrl: string;
  /**
   * Shows a masked screenshot of the page in the form. Off by default, because the image
   * is only a preview for now: it is not sent with the report yet.
   */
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

/**
 * Starts recording errors and adds the report button. Never throws.
 * Calling it again returns the same widget until that one is destroyed.
 */
export function init(options: WidgetOptions): Widget {
  if (typeof window === "undefined") return inactiveWidget; // server rendering
  current ??= safely(() => start(options), undefined);
  return current ?? inactiveWidget;
}

function start({ projectKey, apiUrl, screenshots }: WidgetOptions): Widget {
  const api = new Api(apiUrl, projectKey);
  const buffer = new ErrorBuffer();
  let ui: Ui | undefined;
  let openWhenReady = false;
  let destroyed = false;

  // Record errors right away, even while the page and the config are still loading.
  const stopCapturing = captureErrors(buffer);

  let unsent: { report: CreateReportRequest; key: string } | undefined;
  const send = async (message: string): Promise<string> => {
    // Sending the same text again after a failure repeats the key, in case the first one arrived.
    if (unsent?.report.message !== message) {
      unsent = {
        report: { message, context: readContext(buffer.list()) },
        key: createIdempotencyKey(),
      };
    }
    const id = await api.sendReport(unsent.report, unsent.key).catch((error: unknown) => {
      warnIfRefused(error);
      throw error;
    });
    unsent = undefined;
    return id;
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
