// A separate file, loaded when the form opens, because the library is far bigger than the widget.
import html2canvas from "html2canvas-pro";
import { isLeftOut, maskPrivateContent } from "./mask.js";

const IMAGE_TIMEOUT_MS = 3000;
const MAX_SCALE = 2;

/** Draws the visible part of the page. If masking fails there is no image at all. */
export function capture(): Promise<HTMLCanvasElement> {
  return html2canvas(document.documentElement, {
    x: window.scrollX,
    y: window.scrollY,
    width: window.innerWidth,
    height: window.innerHeight,
    scale: Math.min(window.devicePixelRatio, MAX_SCALE),
    ignoreElements: isLeftOut,
    onclone: maskPrivateContent,
    useCORS: true,
    imageTimeout: IMAGE_TIMEOUT_MS,
    logging: false,
  });
}
