// The International Space Station: where it is, and when it can be seen.
// Orbit data from ARISS or CelesTrak, propagated with satellite.js (MIT licence).

import * as satellite from '../vendor/satellite.esm.js'
import { sunVectorKm, sunAltitude } from './astro.js'

const TLE_KEY = 'overhead.iss'
const TLE_TTL = 12 * 3600 * 1000
const EARTH_RADIUS_KM = 6371
const DEG = Math.PI / 180

const TLE_SOURCES = [
  'https://live.ariss.org/iss.txt',
  'https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=TLE',
  'data/iss.txt',
]

async function fetchTle(url) {
  const response = await fetch(url)
  if (!response.ok) return null
  const lines = (await response.text()).trim().split(/\r?\n/).map((line) => line.trim())
  const line1 = lines.find((line) => line.startsWith('1 25544'))
  const line2 = lines.find((line) => line.startsWith('2 25544'))
  return line1 && line2 ? { line1, line2 } : null
}

// live sources first; data/iss.txt is a copy kept in the repo for when
// both are offline or rate-limited
export async function loadIss() {
  let cached = null
  try {
    cached = JSON.parse(localStorage.getItem(TLE_KEY))
  } catch {
    cached = null
  }
  if (!cached || Date.now() - cached.fetched > TLE_TTL) {
    for (const url of TLE_SOURCES) {
      try {
        const tle = await fetchTle(url)
        if (tle) {
          cached = { fetched: Date.now(), ...tle }
          localStorage.setItem(TLE_KEY, JSON.stringify(cached))
          break
        }
      } catch {
        // try the next source
      }
    }
  }
  return cached ? satellite.twoline2satrec(cached.line1, cached.line2) : null
}

// Earth's shadow treated as a cylinder: the station is dark only when it is
// on the night side and closer to the Earth-Sun line than the Earth's radius.
function isSunlit(positionKm, date) {
  const sun = sunVectorKm(date)
  const length = Math.hypot(...sun)
  const s = sun.map((v) => v / length)
  const along = positionKm[0] * s[0] + positionKm[1] * s[1] + positionKm[2] * s[2]
  if (along > 0) return true
  const across = positionKm.map((v, i) => v - along * s[i])
  return Math.hypot(...across) > EARTH_RADIUS_KM
}

export function issAt(satrec, date, lat, lon) {
  const result = satellite.propagate(satrec, date)
  if (!result || !result.position) return null
  const position = result.position
  const gmst = satellite.gstime(date)
  const ecf = satellite.eciToEcf(position, gmst)
  const look = satellite.ecfToLookAngles({ latitude: lat * DEG, longitude: lon * DEG, height: 0 }, ecf)
  return {
    azimuth: look.azimuth / DEG,
    altitude: look.elevation / DEG,
    rangeKm: look.rangeSat,
    sunlit: isSunlit([position.x, position.y, position.z], date),
  }
}

const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
export function compassPoint(azimuth) {
  return COMPASS[Math.round(azimuth / 45) % 8]
}

// passes higher than 10° over the next `days`; "visible" means the station is
// in sunlight while the sky where you stand is dark enough to see it
export function issPasses(satrec, from, days, lat, lon) {
  const passes = []
  const end = from.getTime() + days * 86400000
  let current = null
  let step = 20000
  for (let t = from.getTime(); t < end; t += step) {
    const date = new Date(t)
    const look = issAt(satrec, date, lat, lon)
    if (!look) continue
    // far below the horizon it cannot rise within two minutes, so skip ahead
    step = look.altitude < -30 ? 120000 : 20000
    if (look.altitude > 10) {
      if (!current) {
        current = { start: date, startAz: look.azimuth, max: look, maxDate: date, visibleSeconds: 0 }
      }
      if (look.altitude > current.max.altitude) {
        current.max = look
        current.maxDate = date
      }
      if (look.sunlit && sunAltitude(date, lat, lon) < -6) current.visibleSeconds += 20
      current.end = date
      current.endAz = look.azimuth
    } else if (current) {
      passes.push({
        ...current,
        from: compassPoint(current.startAz),
        to: compassPoint(current.endAz),
        visible: current.visibleSeconds >= 60,
      })
      current = null
    }
  }
  return passes
}
