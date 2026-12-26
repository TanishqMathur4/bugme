/** Collects request durations so their p95 can be logged now and then. */
export class LatencyRecorder {
  #durations: number[] = [];

  add(milliseconds: number): void {
    this.#durations.push(milliseconds);
  }

  /** Summary since the last call, or undefined if there were no requests. */
  flush(): { count: number; p95Ms: number } | undefined {
    const sorted = this.#durations.sort((a, b) => a - b);
    this.#durations = [];
    const p95 = sorted[Math.ceil(sorted.length * 0.95) - 1];
    return p95 === undefined ? undefined : { count: sorted.length, p95Ms: Math.round(p95) };
  }
}
