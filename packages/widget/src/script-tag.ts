// Entry point of widget.js, which makes BugMe.init available to the page.
import { takeScreenshot } from "./load-screenshot.js";
import { initWith, type Widget, type WidgetOptions } from "./widget.js";

export function init(options: WidgetOptions): Widget {
  return initWith(takeScreenshot, options);
}
