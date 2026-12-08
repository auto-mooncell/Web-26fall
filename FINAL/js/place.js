// Where the sky is seen from: the chosen place, saved places, place search,
// the weather there, and clock times in that place's own time zone.

const PLACE_KEY = 'overhead.place'
const SAVED_KEY = 'overhead.saved'
const WEATHER_KEY = 'overhead.weather'
const WEATHER_TTL = 30 * 60 * 1000

export const DEFAULT_PLACE = {
  name: 'New York',
  detail: 'Washington Square, NY',
  lat: 40.7308,
  lon: -73.9973,
  timezone: 'America/New_York',
}

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) : fallback
  } catch {
    return fallback
  }
}

export function placeFromUrl() {
  const query = new URLSearchParams(location.search)
  const lat = Number(query.get('lat'))
  const lon = Number(query.get('lon'))
  if (!query.has('lat') || !query.has('lon') || Number.isNaN(lat) || Number.isNaN(lon)) return null
  return {
    name: query.get('name') || 'Chosen spot',
    detail: query.get('detail') || `${lat.toFixed(3)}, ${lon.toFixed(3)}`,
    lat,
    lon,
    timezone: query.get('tz') || '',
  }
}

export function timeFromUrl() {
  const t = new URLSearchParams(location.search).get('t')
  const date = t ? new Date(t) : null
  return date && !Number.isNaN(date.getTime()) ? date : null
}

export function loadPlace() {
  return placeFromUrl() || readJson(PLACE_KEY, DEFAULT_PLACE)
}

export function savePlace(place) {
  localStorage.setItem(PLACE_KEY, JSON.stringify(place))
}

export function placeKey(place) {
  return `${place.lat.toFixed(3)},${place.lon.toFixed(3)}`
}

export function loadSaved() {
  return readJson(SAVED_KEY, [])
}

export function isSaved(place) {
  return loadSaved().some((saved) => placeKey(saved) === placeKey(place))
}

export function toggleSaved(place) {
  const saved = loadSaved()
  const key = placeKey(place)
  const next = saved.some((item) => placeKey(item) === key)
    ? saved.filter((item) => placeKey(item) !== key)
    : [...saved, place]
  localStorage.setItem(SAVED_KEY, JSON.stringify(next))
  return next
}

export async function searchPlaces(query) {
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=6&language=en&format=json`
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Place search failed (${response.status})`)
  const data = await response.json()
  return (data.results || []).map((result) => ({
    name: result.name,
    detail: [result.admin1, result.country].filter(Boolean).join(', '),
    lat: result.latitude,
    lon: result.longitude,
    timezone: result.timezone || '',
  }))
}

export async function fetchWeather(place) {
  const cache = readJson(WEATHER_KEY, {})
  const key = placeKey(place)
  if (cache[key] && Date.now() - cache[key].fetched < WEATHER_TTL) return cache[key]

  const url =
    'https://api.open-meteo.com/v1/forecast' +
    `?latitude=${place.lat}&longitude=${place.lon}` +
    '&hourly=cloud_cover,temperature_2m' +
    '&current=cloud_cover,temperature_2m,weather_code' +
    '&timezone=auto&past_days=1&forecast_days=7'
  const response = await fetch(url)
  if (!response.ok) throw new Error(`Weather failed (${response.status})`)
  const data = await response.json()
  const offset = data.utc_offset_seconds * 1000
  const weather = {
    fetched: Date.now(),
    timezone: data.timezone,
    current: data.current,
    hours: data.hourly.time.map((time, i) => ({
      time: Date.parse(`${time}:00Z`) - offset,
      cloud: data.hourly.cloud_cover[i] / 100,
      temperature: data.hourly.temperature_2m[i],
    })),
  }
  localStorage.setItem(WEATHER_KEY, JSON.stringify({ [key]: weather }))
  return weather
}

// cloud cover (0-1) at a moment, between the two nearest forecast hours
export function cloudAt(weather, date) {
  if (!weather) return null
  const t = date.getTime()
  const hours = weather.hours
  if (t < hours[0].time || t > hours[hours.length - 1].time) return null
  const next = hours.findIndex((hour) => hour.time >= t)
  if (next <= 0) return hours[0].cloud
  const a = hours[next - 1]
  const b = hours[next]
  const f = (t - a.time) / (b.time - a.time)
  return a.cloud + (b.cloud - a.cloud) * f
}

export function temperatureAt(weather, date) {
  if (!weather) return null
  const t = date.getTime()
  let best = null
  for (const hour of weather.hours) {
    if (!best || Math.abs(hour.time - t) < Math.abs(best.time - t)) best = hour
  }
  return best && Math.abs(best.time - t) < 3600000 ? best.temperature : null
}

export function zoneOf(place) {
  return place.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone
}

const formatters = new Map()

// Intl formatters are slow to build, so keep one per locale, zone and options
function formatter(locale, timeZone, options) {
  const key = locale + timeZone + JSON.stringify(options)
  if (!formatters.has(key)) formatters.set(key, new Intl.DateTimeFormat(locale, { timeZone, ...options }))
  return formatters.get(key)
}

function zoneOffsetMinutes(date, timeZone) {
  const parts = formatter('en-US', timeZone, {
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date)
  const get = (type) => Number(parts.find((part) => part.type === type).value)
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'))
  return Math.round((asUtc - date.getTime()) / 60000)
}

// local midnight, in the place's own time zone, of the day `date` falls on
export function dayStartFor(date, timeZone) {
  const offset = zoneOffsetMinutes(date, timeZone)
  const local = new Date(date.getTime() + offset * 60000)
  const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate())
  return new Date(midnight - zoneOffsetMinutes(new Date(midnight), timeZone) * 60000)
}

export function formatTime(date, timeZone) {
  if (!date) return '—'
  return formatter('en-GB', timeZone, { hour: '2-digit', minute: '2-digit' }).format(date)
}

export function formatDay(date, timeZone) {
  return formatter('en-GB', timeZone, { weekday: 'short', day: 'numeric', month: 'short' }).format(date)
}

export function zoneName(date, timeZone) {
  const part = formatter('en-US', timeZone, { timeZoneName: 'short' })
    .formatToParts(date)
    .find((p) => p.type === 'timeZoneName')
  return part ? part.value : ''
}
