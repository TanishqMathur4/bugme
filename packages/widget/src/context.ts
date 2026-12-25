import type { CapturedError, ReportContext } from "@bugme/shared";
import { MAX_URL_LENGTH, MAX_USER_AGENT_LENGTH } from "@bugme/shared/limits";

export function readContext(errors: CapturedError[]): ReportContext {
  const { protocol, host, pathname } = window.location;
  return {
    // Built from parts, so the query string and fragment are never included.
    url: `${protocol}//${host}${pathname}`.slice(0, MAX_URL_LENGTH),
    userAgent: navigator.userAgent.slice(0, MAX_USER_AGENT_LENGTH),
    viewport: { width: window.innerWidth, height: window.innerHeight },
    errors,
  };
}
