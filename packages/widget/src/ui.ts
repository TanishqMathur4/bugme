import { MAX_MESSAGE_LENGTH } from "@bugme/shared/limits";
import { safely } from "./safely.js";
import { styles } from "./styles.js";

export interface Ui {
  open(): void;
  remove(): void;
}

const template = `
<button class="launcher" type="button" aria-haspopup="dialog">Report a bug</button>
<dialog aria-labelledby="title">
  <h2 id="title">Report a bug</h2>
  <form>
    <label for="message">What went wrong?</label>
    <textarea id="message" rows="5" maxlength="${MAX_MESSAGE_LENGTH}" required></textarea>
    <p class="note">Your report includes this page's address, your browser, your window size and recent errors on the page.</p>
  </form>
  <p class="status" role="status"></p>
  <div class="actions">
    <button class="secondary close" type="button">Cancel</button>
    <button class="submit" type="submit">Send report</button>
  </div>
</dialog>
`;

/** Adds the button and form to the page. `send` returns the report ID, or throws. */
export function createUi(send: (message: string) => Promise<string>): Ui {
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
  };

  const onSubmit = async () => {
    if (submit.disabled || !form.reportValidity()) return;
    submit.disabled = true;
    status.textContent = "Sending…";
    try {
      const id = await send(message.value);
      form.reset();
      form.hidden = submit.hidden = true;
      close.textContent = "Close";
      status.textContent = `Thanks, your report was sent. Report ID: ${id}`;
    } catch {
      status.textContent = "Your report could not be sent. Your text is still here, so you can try again.";
    } finally {
      submit.disabled = false;
    }
  };

  launcher.addEventListener("click", () => safely(open, undefined));
  close.addEventListener("click", () => safely(() => dialog.close(), undefined));
  submit.addEventListener("click", () => void onSubmit().catch(() => undefined));
  form.addEventListener("submit", (event) => event.preventDefault());

  // Keeps typing in the form from triggering the page's keyboard shortcuts.
  for (const type of ["keydown", "keypress", "keyup"]) {
    root.addEventListener(type, (event) => event.stopPropagation());
  }

  document.body.append(host);
  return { open, remove: () => host.remove() };
}

function find<T extends Element>(root: ShadowRoot, selector: string): T {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error(`BugMe: ${selector} is missing`);
  return element;
}
