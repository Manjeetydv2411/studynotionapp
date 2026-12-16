const { utcDayStart } = require("./activityDate")

function addDays(date, days) { const value = new Date(date); value.setUTCDate(value.getUTCDate() + days); return value }
function dateKey(date) { return utcDayStart(date).toISOString().slice(0, 10) }
function clampPercentage(actual, goal) { return goal > 0 ? Math.min(100, (actual / goal) * 100) : 0 }
function normalizeDuration(value) {
  if (typeof value === "number" && Number.isFinite(value)) return Math.max(0, value)
  if (typeof value !== "string") return 0
  const text = value.trim()
  if (!text) return 0
  if (/^\d+(\.\d+)?$/.test(text)) return Math.max(0, Number(text))
  const parts = text.split(":").map(Number)
  if (parts.some((part) => !Number.isFinite(part) || part < 0)) return 0
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2]
  if (parts.length === 2) return parts[0] * 60 + parts[1]
  return 0
}
function dateRange(end, days) { const last = utcDayStart(end); return { start: addDays(last, -(days - 1)), endExclusive: addDays(last, 1) } }
function zeroFill(rows, start, days) {
  const map = new Map(rows.map((row) => [dateKey(row.activityDate), row]))
  return Array.from({ length: days }, (_, index) => { const date = addDays(start, index); const row = map.get(dateKey(date)); return { date: dateKey(date), learningSeconds: row?.totalLearningSeconds || 0, completedLectureCount: row?.completedLectureCount || 0 } })
}
function streakStats(rows, referenceDate = new Date()) {
  const today = utcDayStart(referenceDate)
  const todayKey = dateKey(today)
  const active = [...new Set(
    rows
      .filter(row => row.totalLearningSeconds > 0 || row.completedLectureCount > 0)
      .map(row => dateKey(row.activityDate))
      .filter(date => date <= todayKey)
  )].sort()
  if (!active.length) {
    return {
      currentStreakDays: 0,
      longestStreakDays: 0,
      lastActiveDate: null,
      totalActiveLearningDays: 0
    }
  }
  let longest = 1, run = 1
  for (let i = 1; i < active.length; i++) {
    const expected = dateKey(addDays(new Date(`${active[i - 1]}T00:00:00Z`), 1))
    run = expected === active[i] ? run + 1 : 1
    longest = Math.max(longest, run)
  }
  const last = new Date(`${active[active.length - 1]}T00:00:00Z`)
  const difference = today - last
  let current = 0
  if (difference >= 0 && difference <= 86400000) {
    current = 1
    for (let i = active.length - 2; i >= 0; i--) {
      const expected = dateKey(addDays(new Date(`${active[i + 1]}T00:00:00Z`), -1))
      if (expected !== active[i]) break
      current++
    }
  }
  return {
    currentStreakDays: current,
    longestStreakDays: longest,
    lastActiveDate: active[active.length - 1],
    totalActiveLearningDays: active.length
  }
}
module.exports = { addDays, dateKey, clampPercentage, normalizeDuration, dateRange, zeroFill, streakStats }
