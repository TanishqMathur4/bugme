/** Never copied into a screenshot: our own button and form, and other documents we can't mask safely. */
export function isLeftOut(element: Element): boolean {
  return element.matches("[data-bugme], iframe, frame, object, embed");
}

// Always the same length, so a mask doesn't show how long the text is or whether there is any.
const MASK = "••••••";
const BUTTON_TYPES = ["button", "submit", "reset", "image"];
const EDITABLE = '[contenteditable]:not([contenteditable="false" i]), [role="textbox"]';

/**
 * Removes private content from a copy of the page: everything typed or picked in a form,
 * and every element marked data-bugme-hide. Only call this on a copy, because it changes it.
 */
export function maskPrivateContent(root: Document | ShadowRoot): void {
  for (const element of root.querySelectorAll<HTMLElement>("*")) {
    if (element.shadowRoot) maskPrivateContent(element.shadowRoot);

    if (element.matches(`[data-bugme-hide], ${EDITABLE}`)) hide(element);
    // Tag names, because the copy lives in another frame where instanceof does not work.
    else if (element.localName === "input") maskInput(element as HTMLInputElement);
    else if (element.localName === "textarea") (element as HTMLTextAreaElement).value = MASK;
    else if (element.localName === "select") maskSelect(element as HTMLSelectElement);
  }
}

function maskInput(input: HTMLInputElement): void {
  if (BUTTON_TYPES.includes(input.type) || input.type === "hidden") return;
  if (input.type === "checkbox" || input.type === "radio") return hide(input);
  input.type = "text"; // dates, numbers and colours can't hold the mask
  input.value = MASK;
}

function maskSelect(select: HTMLSelectElement): void {
  const option = select.ownerDocument.createElement("option");
  option.textContent = MASK;
  select.replaceChildren(option);
}

/** Leaves an empty space of the same size. Goes through descendants because they can turn visibility back on. */
function hide(element: HTMLElement): void {
  element.style.setProperty("visibility", "hidden", "important");
  const roots = element.shadowRoot ? [element, element.shadowRoot] : [element];
  for (const root of roots) {
    for (const child of root.querySelectorAll<HTMLElement>("*")) hide(child);
  }
}
