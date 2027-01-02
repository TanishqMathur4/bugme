// Entry point of the npm package.
import { initWith, type Widget, type WidgetOptions } from "./widget.js";

export type { Widget, WidgetOptions };

/**
 * Starts recording errors and adds the report button. Never throws.
 * Calling it again returns the same widget until that one is destroyed.
 */
export function init(options: WidgetOptions): Widget {
  return initWith(takeScreenshot, options);
}

/** The site's bundler puts this import in a file of its own, loaded when the form opens. */
async function takeScreenshot(): Promise<HTMLCanvasElement> {
  const { capture } = await import("./screenshot.js");
  return capture();
}
