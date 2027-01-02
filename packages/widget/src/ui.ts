import { MAX_MESSAGE_LENGTH } from "@bugme/shared/limits";
import { safely } from "./safely.js";
import { styles } from "./styles.js";

export interface Ui {
  open(): void;
  remove(): void;
}

export interface SentReport {
  id: string;
  /** The report arrived, but its screenshot did not. */
  screenshotFailed: boolean;
}

const template = `
<button class="launcher" type="button" aria-haspopup="dialog">Report a bug</button>
<dialog aria-labelledby="title">
  <h2 id="title">Report a bug</h2>
  <form>
    <label for="message">What went wrong?</label>
    <textarea id="message" rows="5" maxlength="${MAX_MESSAGE_LENGTH}" required></textarea>
    <p class="note">Your report includes this page's address, your browser, your window size and recent errors on the page.</p>
    <div class="screenshot" hidden>
      <p class="note" role="status"></p>
      <div class="preview"></div>
      <button class="secondary remove" type="button" hidden>Remove screenshot</button>
    </div>
  </form>
  <p class="status" role="status"></p>
  <div class="actions">
    <button class="secondary close" type="button">Cancel</button>
    <button class="submit" type="submit">Send report</button>
  </div>
</dialog>
`;

/**
 * Adds the button and form to the page. `send` throws if the report did not arrive.
 * Without `takeScreenshot`, the form has no screenshot.
 */
export function createUi(
  send: (message: string, screenshot?: HTMLCanvasElement) => Promise<SentReport>,
  takeScreenshot?: () => Promise<HTMLCanvasElement>,
): Ui {
  const host = document.createElement("div");
  host.setAttribute("data-bugme", "");
  // Inline and important, so page rules such as "div { display: none }" can't win.
  host.style.setProperty("all", "initial", "important");

  // A stylesheet object also works on sites whose CSP blocks inline styles.
  const root = host.attachShadow({ mode: "open" });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(styles);
  root.adoptedStyleSheets = [sheet];
  root.append(document.createRange().createContextualFragment(template));

  const launcher = find<HTMLButtonElement>(root, ".launcher");
  const dialog = find<HTMLDialogElement>(root, "dialog");
  const form = find<HTMLFormElement>(root, "form");
  const message = find<HTMLTextAreaElement>(root, "textarea");
  const status = find<HTMLElement>(root, ".status");
  const close = find<HTMLButtonElement>(root, ".close");
  const submit = find<HTMLButtonElement>(root, ".submit");

  const screenshot = find<HTMLElement>(root, ".screenshot");
  const screenshotNote = find<HTMLElement>(screenshot, ".note");
  const preview = find<HTMLElement>(screenshot, ".preview");
  const remove = find<HTMLButtonElement>(screenshot, ".remove");

  let screenshotRemoved = false; // stays removed until the report is sent
  let latestCapture = 0;
  let previewed: HTMLCanvasElement | undefined; // only an image the user has seen is sent

  const clearScreenshot = () => {
    latestCapture++; // a capture still running is now out of date
    previewed = undefined;
    preview.replaceChildren();
    screenshot.hidden = remove.hidden = true;
  };

  const addScreenshot = async () => {
    if (!takeScreenshot || screenshotRemoved) return;
    clearScreenshot();
    const thisCapture = latestCapture;
    screenshot.hidden = false;
    screenshotNote.textContent = "Taking a screenshot…";
    try {
      await nextPaint(); // drawing the page is slow, so let the form appear first
      const canvas = await takeScreenshot();
      if (thisCapture !== latestCapture) return;
      canvas.removeAttribute("style");
      canvas.setAttribute("role", "img");
      canvas.setAttribute("aria-label", "Screenshot of this page");
      // The canvas itself, because a CSP can block image URLs made by scripts.
      preview.replaceChildren(canvas);
      previewed = canvas;
      screenshotNote.textContent = "This screenshot is sent too. What you typed on the page is masked.";
      remove.hidden = false;
    } catch {
      // The report is still useful without an image.
      if (thisCapture === latestCapture) clearScreenshot();
    }
  };

  const showForm = () => {
    form.hidden = submit.hidden = false;
    close.textContent = "Cancel";
    status.textContent = "";
  };

  const open = () => {
    if (dialog.open) return;
    if (form.hidden) showForm();
    dialog.showModal();
    message.focus();
    void addScreenshot();
  };

  const onSubmit = async () => {
    if (submit.disabled || !form.reportValidity()) return;
    submit.disabled = remove.disabled = true;
    status.textContent = "Sending…";
    try {
      const { id, screenshotFailed } = await send(message.value, previewed);
      form.reset();
      clearScreenshot();
      screenshotRemoved = false;
      form.hidden = submit.hidden = true;
      close.textContent = "Close";
      status.textContent = `Thanks, your report was sent${screenshotFailed ? ", but without the screenshot" : ""}. Report ID: ${id}`;
    } catch {
      status.textContent = "Your report could not be sent. Your text is still here, so you can try again.";
    } finally {
      submit.disabled = remove.disabled = false;
    }
  };

  launcher.addEventListener("click", () => safely(open, undefined));
  close.addEventListener("click", () => safely(() => dialog.close(), undefined));
  dialog.addEventListener("close", () => safely(clearScreenshot, undefined));
  remove.addEventListener("click", () =>
    safely(() => {
      screenshotRemoved = true;
      clearScreenshot();
      message.focus(); // the focused button is gone
    }, undefined),
  );
  submit.addEventListener("click", () => void onSubmit().catch(() => undefined));
  form.addEventListener("submit", (event) => event.preventDefault());

  // Keeps typing in the form from triggering the page's keyboard shortcuts.
  for (const type of ["keydown", "keypress", "keyup"]) {
    root.addEventListener(type, (event) => event.stopPropagation());
  }

  document.body.append(host);
  return { open, remove: () => host.remove() };
}

/** Hidden tabs never paint, so this does not wait for long. */
function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => setTimeout(resolve));
    setTimeout(resolve, 200);
  });
}

function find<T extends Element>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error(`BugMe: ${selector} is missing`);
  return element;
}
