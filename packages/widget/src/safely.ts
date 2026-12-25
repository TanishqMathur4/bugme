/** Runs widget code so that a bug in it never reaches the host page. */
export function safely<T>(run: () => T, fallback: T): T {
  try {
    return run();
  } catch {
    return fallback;
  }
}
