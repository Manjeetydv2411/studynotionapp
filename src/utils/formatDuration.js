/**
 * Formats a duration in seconds to a human-readable string.
 * No 24-hour rollover. No truncation.
 *
 * Examples:
 *   0       → "0s"
 *   45      → "45s"
 *   135     → "2m 15s"
 *   3600    → "1h 0m 0s"
 *   5425    → "1h 30m 25s"
 *   90625   → "25h 10m 25s"
 *   3600000 → "1000h 0m 0s"
 */
export const formatDuration = (seconds) => {
  if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds < 0) {
    return "0s"
  }

  const totalSeconds = Math.floor(seconds)
  const h = Math.floor(totalSeconds / 3600)
  const m = Math.floor((totalSeconds % 3600) / 60)
  const s = totalSeconds % 60

  if (h > 0) {
    return `${h}h ${m}m ${s}s`
  }
  if (m > 0) {
    return `${m}m ${s}s`
  }
  return `${s}s`
}
