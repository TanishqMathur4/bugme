type Capture = typeof import("./screenshot.js").capture;

// Only readable while the script first runs. Undefined during server rendering.
const script = typeof document === "undefined" ? null : document.currentScript;
const screenshotUrl =
  script instanceof HTMLScriptElement && script.src ? new URL("screenshot.js", script.src).href : undefined;

let loading: Promise<Capture> | undefined;

/** Loads the screenshot code the first time, then draws the page. */
export async function takeScreenshot(): Promise<HTMLCanvasElement> {
  loading ??= load().catch((error: unknown) => {
    loading = undefined; // try again the next time the form opens
    throw error;
  });
  const capture = await loading;
  return capture();
}

function load(): Promise<Capture> {
  return new Promise((resolve, reject) => {
    if (!screenshotUrl) throw new Error("BugMe: the address of screenshot.js is unknown");
    const element = document.createElement("script");
    element.src = screenshotUrl;
    element.onload = () => {
      element.remove();
      const { BugMeScreenshot } = window as { BugMeScreenshot?: { capture: Capture } };
      if (BugMeScreenshot) resolve(BugMeScreenshot.capture);
      else reject(new Error("BugMe: screenshot.js did not start"));
    };
    element.onerror = () => {
      element.remove();
      reject(new Error("BugMe: screenshot.js did not load"));
    };
    document.head.append(element);
  });
}
