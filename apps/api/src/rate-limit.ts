/**
 * Allows a number of requests per key in each time window.
 * Counts live in memory, so they are per API process and reset on restart.
 */
export class RateLimiter {
  #windows = new Map<string, { count: number; endsAt: number }>();
  #nextCleanup = 0;

  constructor(
    private readonly limit: number,
    private readonly windowMs = 60_000,
  ) {}

  /** Counts a request. Returns 0 if it is allowed, or the seconds to wait. */
  hit(key: string, now = Date.now()): number {
    this.#cleanUp(now);
    let window = this.#windows.get(key);
    if (!window || window.endsAt <= now) {
      window = { count: 0, endsAt: now + this.windowMs };
      this.#windows.set(key, window);
    }
    window.count += 1;
    return window.count <= this.limit ? 0 : Math.ceil((window.endsAt - now) / 1000);
  }

  #cleanUp(now: number): void {
    if (now < this.#nextCleanup) return;
    this.#nextCleanup = now + this.windowMs;
    for (const [key, window] of this.#windows) {
      if (window.endsAt <= now) this.#windows.delete(key);
    }
  }
}
