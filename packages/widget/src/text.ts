/** Removes query strings and fragments from any URLs in the text, since they can hold tokens. */
export function stripQueries(text: string): string {
  return (
    text
      // Full URLs. Keeps the :line:column that stack traces put after the URL.
      .replace(/(\bhttps?:\/\/[^\s?#"'`()<>]+)[?#][^\s"'`()<>]*/g, (match, base: string) => {
        const position = /(?::\d+){1,2}$/.exec(match)?.[0] ?? "";
        return base + position;
      })
      // Relative URLs such as /login?token=abc.
      .replace(/[?#][^\s"'`()<>?#=]*=[^\s"'`()<>]*/g, "")
  );
}

/** Turns console.error arguments into text, filling in placeholders such as %s. */
export function formatArguments(args: readonly unknown[]): string {
  const rest = [...args];
  let text = "";
  if (typeof rest[0] === "string") {
    text = (rest.shift() as string).replace(/%[sdifoOc%]/g, (placeholder) => {
      if (placeholder === "%%") return "%";
      if (rest.length === 0) return placeholder;
      const value = describe(rest.shift());
      return placeholder === "%c" ? "" : value; // %c is only styling
    });
  }
  return [text, ...rest.map(describe)].filter((part) => part !== "").join(" ");
}

export function describe(value: unknown): string {
  if (typeof value === "string") return value;
  if (isErrorLike(value)) return `${value.name}: ${value.message}`;
  if (typeof value !== "object" || value === null) return String(value);

  // Stop early on large objects, so logging one never slows the page down.
  let remaining = 200;
  try {
    return JSON.stringify(value, (_key, inner: unknown) => {
      if (remaining-- <= 0) throw new Error("too large");
      return inner;
    });
  } catch {
    return Object.prototype.toString.call(value);
  }
}

interface ErrorLike {
  name: string;
  message: string;
  stack?: unknown;
}

/** Unlike instanceof, this also works for errors from another frame. */
export function isErrorLike(value: unknown): value is ErrorLike {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as ErrorLike).name === "string" &&
    typeof (value as ErrorLike).message === "string" &&
    "stack" in value
  );
}
