// Positions of the sun, moon and planets, and the times of the light phases,
// worked out with Astronomy Engine (window.Astronomy, MIT licence).

const A = window.Astronomy

export const PLANETS = [
  { body: 'Mercury', color: [0.85, 0.82, 0.78] },
  { body: 'Venus', color: [1.0, 0.96, 0.86] },
  { body: 'Mars', color: [1.0, 0.62, 0.42] },
  { body: 'Jupiter', color: [1.0, 0.93, 0.8] },
  { body: 'Saturn', color: [1.0, 0.88, 0.66] },
]

// sun altitude limits, in degrees, from bright to dark
export const PHASES = [
  { key: 'day', label: 'Daylight', above: 6 },
  { key: 'golden', label: 'Golden hour', above: -4 },
  { key: 'blue', label: 'Blue hour', above: -6 },
  { key: 'nautical', label: 'Nautical twilight', above: -12 },
  { key: 'astronomical', label: 'Astronomical twilight', above: -18 },
  { key: 'night', label: 'Night', above: -91 },
]

export function phaseFor(sunAltitude) {
  return PHASES.find((phase) => sunAltitude >= phase.above)
}

export function directionFromHorizon(azimuth, altitude) {
  const az = (azimuth * Math.PI) / 180
  const alt = (altitude * Math.PI) / 180
  return [Math.sin(az) * Math.cos(alt), Math.sin(alt), -Math.cos(az) * Math.cos(alt)]
}

export function horizonFromDirection([x, y, z]) {
  const altitude = (Math.asin(Math.max(-1, Math.min(1, y))) * 180) / Math.PI
  const azimuth = ((Math.atan2(x, -z) * 180) / Math.PI + 360) % 360
  return { azimuth, altitude }
}

function horizontal(body, time, observer) {
  const eq = A.Equator(body, time, observer, true, true)
  const hor = A.Horizon(time, observer, eq.ra, eq.dec)
  return {
    altitude: hor.altitude,
    azimuth: hor.azimuth,
    dir: directionFromHorizon(hor.azimuth, hor.altitude),
  }
}

// J2000 equatorial vector -> our world frame (+x east, +y up, -z north).
// Astronomy Engine's horizontal frame is x north, y west, z zenith.
function equatorialToWorld(time, observer) {
  const rotation = A.Rotation_EQJ_HOR(time, observer)
  const columns = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ].map(([x, y, z]) => {
    const h = A.RotateVector(rotation, new A.Vector(x, y, z, time))
    return [-h.y, h.z, -h.x]
  })
  return columns
}

export function moonPhaseName(angle) {
  if (angle < 10 || angle > 350) return 'New moon'
  if (angle < 80) return 'Waxing crescent'
  if (angle < 100) return 'First quarter'
  if (angle < 170) return 'Waxing gibbous'
  if (angle < 190) return 'Full moon'
  if (angle < 260) return 'Waning gibbous'
  if (angle < 280) return 'Last quarter'
  return 'Waning crescent'
}

export function skyAt(date, latitude, longitude) {
  const time = A.MakeTime(date)
  const observer = new A.Observer(latitude, longitude, 0)
  const sun = horizontal(A.Body.Sun, time, observer)
  const moon = horizontal(A.Body.Moon, time, observer)
  const moonAngle = A.MoonPhase(time)
  const moonLight = A.Illumination(A.Body.Moon, time)

  const planets = PLANETS.map((planet) => {
    const place = horizontal(planet.body, time, observer)
    const light = A.Illumination(planet.body, time)
    return { ...planet, ...place, magnitude: light.mag, distanceAu: light.geo_dist }
  })

  const columns = equatorialToWorld(time, observer)
  const pole = columns[2]

  return {
    date,
    sun: { ...sun, distanceAu: A.Illumination(A.Body.Sun, time).geo_dist },
    moon: {
      ...moon,
      angle: moonAngle,
      fraction: moonLight.phase_fraction,
      name: moonPhaseName(moonAngle),
      distanceAu: moonLight.geo_dist,
    },
    planets,
    columns,
    pole,
  }
}

// altitude and azimuth of the Sun or Moon only, cheaper than skyAt()
export function bodyPosition(name, date, latitude, longitude) {
  const time = A.MakeTime(date)
  const observer = new A.Observer(latitude, longitude, 0)
  return horizontal(name === 'moon' ? A.Body.Moon : A.Body.Sun, time, observer)
}

export function sunAltitude(date, latitude, longitude) {
  const time = A.MakeTime(date)
  const observer = new A.Observer(latitude, longitude, 0)
  return horizontal(A.Body.Sun, time, observer).altitude
}

// sun altitude every `minutes` across one day, for the timeline
export function sampleDay(dayStart, latitude, longitude, minutes = 10) {
  const samples = []
  for (let m = 0; m <= 24 * 60; m += minutes) {
    const date = new Date(dayStart.getTime() + m * 60000)
    samples.push({ date, altitude: sunAltitude(date, latitude, longitude) })
  }
  return samples
}

// the next time the sun crosses `altitude`, going up (+1) or down (-1)
export function nextCrossing(from, latitude, longitude, altitude, direction, days = 1.2) {
  const observer = new A.Observer(latitude, longitude, 0)
  const found = A.SearchAltitude(A.Body.Sun, observer, direction, A.MakeTime(from), days, altitude)
  return found ? found.date : null
}

export function sunTimes(dayStart, latitude, longitude) {
  const observer = new A.Observer(latitude, longitude, 0)
  const start = A.MakeTime(dayStart)
  const find = (altitude, direction) => {
    const found = A.SearchAltitude(A.Body.Sun, observer, direction, start, 1, altitude)
    return found ? found.date : null
  }
  const rise = A.SearchRiseSet(A.Body.Sun, observer, +1, start, 1)
  const set = A.SearchRiseSet(A.Body.Sun, observer, -1, start, 1)
  return {
    sunrise: rise ? rise.date : null,
    sunset: set ? set.date : null,
    morningBlue: [find(-6, +1), find(-4, +1)],
    morningGolden: [find(-4, +1), find(6, +1)],
    eveningGolden: [find(6, -1), find(-4, -1)],
    eveningBlue: [find(-4, -1), find(-6, -1)],
    darkStarts: find(-18, -1),
    darkEnds: find(-18, +1),
  }
}

export function moonTimes(dayStart, latitude, longitude) {
  const observer = new A.Observer(latitude, longitude, 0)
  const start = A.MakeTime(dayStart)
  const rise = A.SearchRiseSet(A.Body.Moon, observer, +1, start, 1)
  const set = A.SearchRiseSet(A.Body.Moon, observer, -1, start, 1)
  return { rise: rise ? rise.date : null, set: set ? set.date : null }
}

// Sunlight colour after it has passed through the air: the longer the path
// (the lower the sun), the more blue is scattered away.
export function sunlightColor(altitude) {
  const h = Math.max(altitude, -1)
  const airmass = 1 / (Math.sin((Math.max(h, 0) * Math.PI) / 180) + 0.50572 * Math.pow(Math.max(h, 0) + 6.07995, -1.6364))
  const depth = [0.052, 0.114, 0.27]
  return depth.map((tau) => Math.exp(-tau * airmass))
}

// a vector from the Earth's centre to the sun, in km, J2000 axes
export function sunVectorKm(date) {
  const v = A.GeoVector(A.Body.Sun, A.MakeTime(date), false)
  const km = 149597870.7
  return [v.x * km, v.y * km, v.z * km]
}
