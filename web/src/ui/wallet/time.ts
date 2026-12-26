/** Durations and waits, in words. */

/** Writes a duration in its largest exact unit. */
export function duration(seconds: number): string {
  for (const [unit, length] of [
    ["day", 86_400],
    ["hour", 3_600],
    ["minute", 60],
  ] as const) {
    if (seconds >= length && seconds % length === 0) {
      const count = seconds / length;
      return `${count} ${unit}${count === 1 ? "" : "s"}`;
    }
  }
  return `${seconds} seconds`;
}

/** Says when something happens, from the seconds left before it. */
export function waitText(seconds: number): string {
  if (seconds < 120) return `in ${seconds} s`;
  if (seconds < 7_200) return `in ${Math.ceil(seconds / 60)} min`;
  return `on ${new Date(Date.now() + seconds * 1000).toLocaleString()}`;
}
