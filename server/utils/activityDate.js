function utcDayStart(date) {
  const value = new Date(date)
  return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()))
}

function splitIntervalByUtcDay(start, end) {
  const parts = []
  let cursor = new Date(start)
  const finish = new Date(end)
  while (cursor < finish) {
    const dayStart = utcDayStart(cursor)
    const nextDay = new Date(dayStart)
    nextDay.setUTCDate(nextDay.getUTCDate() + 1)
    const partEnd = finish < nextDay ? finish : nextDay
    parts.push({ activityDate: dayStart, seconds: Math.max(0, Math.floor((partEnd - cursor) / 1000)) })
    cursor = partEnd
  }
  return parts.filter((part) => part.seconds > 0)
}

module.exports = { utcDayStart, splitIntervalByUtcDay }
