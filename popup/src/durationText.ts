// Readable duration text used by the cleaning policy editor. A duration is
// stored in minutes and shown as e.g. '6 days 23 hours'; the user may type
// the same form, short units ('30d', '2h 30m'), or a plain minute number.

const minuteByUnit: Record<string, number> = {
  m: 1,
  min: 1,
  mins: 1,
  minute: 1,
  minutes: 1,
  h: 60,
  hr: 60,
  hrs: 60,
  hour: 60,
  hours: 60,
  d: 1440,
  day: 1440,
  days: 1440,
  w: 10080,
  week: 10080,
  weeks: 10080
}

export function formatDuration(minuteValue: number) {
  const minuteRounded = Math.round(minuteValue)
  const day = Math.floor(minuteRounded / 1440)
  const hour = Math.floor((minuteRounded % 1440) / 60)
  const minute = minuteRounded % 60
  const parts: string[] = []
  if (day > 0) parts.push(`${day} ${day === 1 ? 'day' : 'days'}`)
  if (hour > 0) parts.push(`${hour} ${hour === 1 ? 'hour' : 'hours'}`)
  if (minute > 0 || parts.length === 0) {
    parts.push(`${minute} ${minute === 1 ? 'minute' : 'minutes'}`)
  }
  return parts.join(' ')
}

// Returns the minute count, or null when the text is not a duration.
export function parseDuration(text: string): number | null {
  const textNormalized = text.trim().toLowerCase()
  if (textNormalized === '') return null
  if (/^\d+(\.\d+)?$/.test(textNormalized)) return Number(textNormalized)
  let minuteTotal = 0
  let textRest = textNormalized
  const partPattern = /^(\d+(?:\.\d+)?)\s*([a-z]+)\s*/
  while (textRest.length > 0) {
    const match = textRest.match(partPattern)
    if (!match) return null
    const unitMinute = minuteByUnit[match[2]]
    if (unitMinute === undefined) return null
    minuteTotal += Number(match[1]) * unitMinute
    textRest = textRest.slice(match[0].length)
  }
  return minuteTotal > 0 ? minuteTotal : null
}
