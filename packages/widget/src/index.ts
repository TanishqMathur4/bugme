import { readContext } from "./context.js";
import { captureErrors, ErrorBuffer } from "./errors.js";
import { safely } from "./safely.js";
import { sendReport } from "./send.js";
import { createUi, type Ui } from "./ui.js";

export interface WidgetOptions {
  /** Address of the BugMe API, such as https://api.example.com. */
  apiUrl: string;
}

export interface Widget {
  /** Opens the report form. */
  open(): void;
  /** Removes the button, the form and all listeners. */
  destroy(): void;
}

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

function start({ apiUrl }: WidgetOptions): Widget {
  const buffer = new ErrorBuffer();
  let ui: Ui | undefined;
  let openWhenReady = false;

  const mount = () =>
    safely(() => {
      ui = createUi((message) =>
        sendReport(apiUrl, { message, context: readContext(buffer.list()) }),
      );
      if (openWhenReady) ui.open();
    }, undefined);

  // Record errors right away, even if the page is still loading.
  const stopCapturing = captureErrors(buffer);
  if (document.body) mount();
  else document.addEventListener("DOMContentLoaded", mount, { once: true });

  const widget: Widget = {
    open: () =>
      safely(() => {
        if (ui) ui.open();
        else openWhenReady = true;
      }, undefined),
    destroy: () =>
      safely(() => {
        if (current !== widget) return;
        current = undefined;
        document.removeEventListener("DOMContentLoaded", mount);
        stopCapturing();
        ui?.remove();
      }, undefined),
  };
  return widget;
}
