import { SkyRenderer, smoothstep } from './sky-renderer.js'
import { skyAt, sampleDay, phaseFor, nextCrossing, sunTimes, moonTimes, directionFromHorizon, horizonFromDirection } from './astro.js'
import * as places from './place.js'
import { LookUp, canLookUp } from './look-up.js'
import { loadIss, issAt, issPasses, compassPoint } from './iss.js'

const gsap = window.gsap
const $ = (selector) => document.querySelector(selector)

const DARKNESS = {
  city: { lightPollution: 1, limit: 3.4, hint: 'A bright city sky: the brightest stars and the planets.' },
  suburb: { lightPollution: 0.45, limit: 4.9, hint: 'A suburban sky: the constellations, but no Milky Way.' },
  dark: { lightPollution: 0.03, limit: 6.3, hint: 'Far from any lights: the Milky Way overhead.' },
}

const SPEEDS = [
  { label: '1 min/s', factor: 60 },
  { label: '10 min/s', factor: 600 },
  { label: '1 h/s', factor: 3600 },
]

const PHASE_COLORS = {
  day: '#7aa7d6',
  golden: '#ffc53d',
  blue: '#5b5bd6',
  nautical: '#2c3470',
  astronomical: '#171b38',
  night: '#0b0d18',
}

const BOUNDARIES = [6, -4, -6, -12, -18]

const CARDINALS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'].map((name, i) => ({
  name,
  dir: directionFromHorizon(i * 45, 0.4),
  minor: name.length > 1,
}))

const state = {
  place: places.loadPlace(),
  time: places.timeFromUrl() || new Date(),
  live: !places.timeFromUrl(),
  playing: false,
  speedIndex: 1,
  view: { azimuth: 200, altitude: 24, fov: 75 },
  layers: { constellations: true, labels: true, milkyWay: true, clouds: true },
  darkness: localStorage.getItem('overhead.darkness') || 'dark',
  weather: null,
  iss: null,
  passes: [],
  selected: null,
  looking: false,
}

let catalogue = null
let renderer = null
let current = null
let day = null
let lookUp = null
let issNow = null
let lastHud = 0
let lastFrame = performance.now()
const labels = new Map()

function toast(message) {
  const box = $('#toast')
  box.textContent = message
  gsap.killTweensOf(box)
  gsap.fromTo(box, { opacity: 0, y: -6 }, { opacity: 1, y: 0, duration: 0.25 })
  gsap.to(box, { opacity: 0, delay: 2.6, duration: 0.4 })
}

function zone() {
  return places.zoneOf(state.place)
}

function fmt(date) {
  return places.formatTime(date, zone())
}

// ------------------------------------------------------------------ place

async function setPlace(place) {
  state.place = place
  places.savePlace(place)
  $('#place-name').textContent = place.name
  state.weather = null
  state.passes = []
  day = null
  updateZoneLabel()

  try {
    state.weather = await places.fetchWeather(place)
    if (!state.place.timezone && state.weather.timezone) {
      state.place = { ...state.place, timezone: state.weather.timezone }
      places.savePlace(state.place)
      day = null
      updateZoneLabel()
    }
  } catch {
    toast('Live weather is unavailable, so clouds are off.')
  }
  refreshPasses()
}

function updateZoneLabel() {
  $('#place-zone').textContent = places.zoneName(state.time, zone())
}

function refreshPasses() {
  if (!state.iss) return
  const from = new Date(Math.min(state.time.getTime(), Date.now()))
  state.passes = issPasses(state.iss, from, 3, state.place.lat, state.place.lon)
}

// --------------------------------------------------------------- the day

function buildDay() {
  const { lat, lon } = state.place
  const start = places.dayStartFor(state.time, zone())
  const samples = sampleDay(start, lat, lon, 10)
  const times = sunTimes(start, lat, lon)
  const tomorrow = sunTimes(new Date(start.getTime() + 86400000), lat, lon)
  const moon = moonTimes(start, lat, lon)
  day = { start, samples, times, tomorrow, moon }

  const stops = samples.map((sample, i) => {
    const color = PHASE_COLORS[phaseFor(sample.altitude).key]
    return `${color} ${((i / (samples.length - 1)) * 100).toFixed(2)}%`
  })
  $('#timeline-track').style.background = `linear-gradient(90deg, ${stops.join(', ')})`

  let ticks = ''
  for (let hour = 0; hour <= 24; hour += 3) {
    ticks += `<span style="left: ${(hour / 24) * 100}%">${String(hour % 24).padStart(2, '0')}</span>`
  }
  $('#timeline-ticks').innerHTML = ticks

  const events = [
    [times.sunrise, 'ph-sun-horizon'],
    [times.sunset, 'ph-moon'],
    [moon.rise, 'ph-moon-stars'],
  ]
  let eventsHTML = ''
  for (const [date, icon] of events) {
    if (date) {
      const left = ((date - start) / 86400000) * 100
      eventsHTML += `<i class="ph ${icon}" style="left: ${left}%" title="${fmt(date)}"></i>`
    }
  }
  $('#timeline-events').innerHTML = eventsHTML
  $('#day-label').textContent = places.formatDay(start, zone())
}

// ------------------------------------------------------------- headline

function phaseHTML(label) {
  const words = label.split(' ')
  const last = words.pop()
  return `${words.join(' ')} <em>${last}</em>`.trim()
}

function describeNow() {
  const { lat, lon } = state.place
  const altitude = current.sun.altitude
  const phase = phaseFor(altitude)
  const later = skyAt(new Date(state.time.getTime() + 300000), lat, lon).sun.altitude
  const rising = later > altitude

  let boundary = rising ? BOUNDARIES.filter((b) => b > altitude).pop() : BOUNDARIES.find((b) => b < altitude)
  let direction = rising ? +1 : -1
  if (boundary === undefined) {
    boundary = rising ? BOUNDARIES[0] : BOUNDARIES[BOUNDARIES.length - 1]
    direction = -direction
  }
  const at = nextCrossing(state.time, lat, lon, boundary, direction)
  const next = phaseFor(direction > 0 ? boundary + 0.01 : boundary - 0.01)
  const where = altitude >= 0 ? 'above' : 'below'
  const sunText = `Sun ${Math.abs(altitude).toFixed(1)}° ${where} the horizon`
  return {
    phase,
    detail: at ? `${sunText} · ${next.label.toLowerCase()} at ${fmt(at)}` : sunText,
  }
}

function moonPath(fraction, waxing) {
  const k = Math.min(1, Math.max(0, fraction))
  const r = Math.abs(1 - 2 * k)
  const sweep = k > 0.5 ? 1 : 0
  const lit = `M0 -1 A1 1 0 0 1 0 1 A${r.toFixed(3)} 1 0 0 ${sweep} 0 -1Z`
  return `<circle r="1" fill="#272a2d"/><path d="${lit}" fill="#edeef0" transform="scale(${waxing ? 1 : -1} 1)"/>`
}

function visibleStarCount() {
  const settings = DARKNESS[state.darkness]
  const sunAlt = current.sun.altitude
  const brightness = Math.min(1, Math.max(0, (sunAlt + 18) / 14))
  const limit = settings.limit - Math.pow(brightness, 3) * (settings.limit + 1.5)
  const cloud = state.layers.clouds ? places.cloudAt(state.weather, state.time) || 0 : 0
  let count = 0
  catalogue.stars.forEach((star, i) => {
    if (star[2] < limit && renderer.starDirection(i)[1] > 0) count++
  })
  return Math.round(count * (1 - cloud * 0.9))
}

function updateHud() {
  const { phase, detail } = describeNow()
  const title = $('#phase')
  if (title.dataset.key !== phase.key) {
    title.dataset.key = phase.key
    title.innerHTML = phaseHTML(phase.label)
    gsap.fromTo(title, { opacity: 0, y: 12, filter: 'blur(6px)' }, { opacity: 1, y: 0, filter: 'blur(0px)', duration: 0.7, ease: 'power3.out' })
  }
  $('#phase-detail').textContent = detail
  $('#date-line').textContent = `${places.formatDay(state.time, zone())} · ${state.place.name}`

  const t = day.times
  const noon = t.sunrise && t.sunset ? (t.sunrise.getTime() + t.sunset.getTime()) / 2 : day.start.getTime() + 43200000
  const morning = state.time.getTime() < noon
  const golden = morning ? t.morningGolden : t.eveningGolden
  const blue = morning ? t.morningBlue : t.eveningBlue
  $('#golden-times').textContent = `${fmt(golden[0])}–${fmt(golden[1])}`
  $('#blue-times').textContent = `${fmt(blue[0])}–${fmt(blue[1])}`
  $('#sun-times').textContent = `${fmt(t.sunrise)} · ${fmt(t.sunset)}`

  const moon = current.moon
  $('#moon-icon').innerHTML = moonPath(moon.fraction, moon.angle < 180)
  $('#moon-name').textContent = moon.name
  const moonEvent = moon.altitude > 0 ? `sets ${fmt(day.moon.set)}` : `rises ${fmt(day.moon.rise)}`
  $('#moon-detail').textContent = `${Math.round(moon.fraction * 100)}% lit · ${moonEvent}`
  $('#dark-times').textContent = t.darkStarts && day.tomorrow.darkEnds ? `${fmt(t.darkStarts)}–${fmt(day.tomorrow.darkEnds)}` : 'not tonight'

  const cloud = places.cloudAt(state.weather, state.time)
  const temperature = places.temperatureAt(state.weather, state.time)
  $('#cloud-now').textContent =
    cloud === null ? 'no forecast' : `${Math.round(cloud * 100)}%${temperature === null ? '' : ` · ${Math.round(temperature)}°C`}`
  const stars = visibleStarCount()
  $('#star-count').textContent = stars > 0 ? `≈ ${stars.toLocaleString('en-US')}` : 'none yet'

  const pass = state.passes.find((p) => p.visible && p.end > state.time)
  $('#iss-next').textContent = pass
    ? `${places.formatDay(pass.start, zone()).split(',')[0]} ${fmt(pass.start)}`
    : state.iss
      ? 'no visible pass soon'
      : 'loading…'

  const playhead = (state.time - day.start) / 86400000
  $('#playhead').style.left = `${Math.min(1, Math.max(0, playhead)) * 100}%`
  $('#playhead-time').textContent = fmt(state.time)
  $('#timeline').setAttribute('aria-valuenow', Math.round(playhead * 1440))
  $('#timeline').setAttribute('aria-valuetext', fmt(state.time))
  $('#now-button').classList.toggle('live', state.live)
  $('#now-button').textContent = state.live ? 'Live' : 'Now'

  const forward = renderer.camera.getWorldDirection(renderer.camera.position.clone())
  const facing = horizonFromDirection(forward.toArray())
  $('#facing').textContent = `Facing ${compassPoint(facing.azimuth)} ${Math.round(facing.azimuth)}° · ${Math.round(facing.altitude)}° up · ${Math.round(renderer.view.fov)}° wide`
}

// ---------------------------------------------------------------- labels

function placeLabel(key, className, text, dir, opacity = 1) {
  const point = renderer.project(dir)
  let element = labels.get(key)
  if (!point || opacity <= 0.02) {
    if (element) element.style.display = 'none'
    return
  }
  if (!element) {
    element = document.createElement('div')
    element.className = `label ${className}`
    element.textContent = text
    $('#labels').appendChild(element)
    labels.set(key, element)
  }
  element.style.display = 'block'
  element.style.opacity = opacity
  element.style.transform = `translate3d(${point.x}px, ${point.y}px, 0) translateY(-50%)`
}

function hideLabelsExcept(used) {
  for (const [key, element] of labels) {
    if (!used.has(key)) element.style.display = 'none'
  }
}

function updateLabels() {
  const used = new Set()
  const show = (key, className, text, dir, opacity) => {
    used.add(key)
    placeLabel(key, className, text, dir, opacity)
  }

  CARDINALS.forEach((c) => show(`card-${c.name}`, `cardinal ${c.minor ? 'minor' : ''} ${c.name === 'N' ? 'north' : ''}`, c.name, c.dir))

  if (state.layers.labels) {
    const sunAlt = current.sun.altitude
    const night = smoothstep(-1, -8, sunAlt)
    const zoomBonus = Math.max(0, Math.log2(75 / renderer.view.fov)) * 1.4
    const cloud = state.layers.clouds ? places.cloudAt(state.weather, state.time) || 0 : 0
    const clear = 1 - cloud * 0.75

    if (current.sun.altitude > -1) show('sun', 'body', 'Sun', current.sun.dir)
    if (current.moon.altitude > -1) show('moon', 'body', 'Moon', current.moon.dir)

    current.planets.forEach((planet) => {
      if (planet.altitude > 0) show(planet.body, 'planet', planet.body, planet.dir, smoothstep(2, -5, sunAlt))
    })

    if (issNow && issNow.altitude > 0) {
      show('iss', 'iss', issNow.sunlit ? 'Space station' : 'Space station (in shadow)', directionFromHorizon(issNow.azimuth, issNow.altitude))
    }

    if (night > 0.02) {
      catalogue.named.forEach((star) => {
        const magnitude = catalogue.stars[star.i][2]
        if (magnitude > 1.6 + zoomBonus) return
        const dir = renderer.starDirection(star.i)
        if (dir[1] > 0.02) show(`star-${star.i}`, 'star', star.name, dir, night * 0.85 * clear)
      })
    }

    if (state.layers.constellations && night > 0.2) {
      catalogue.constellations.forEach((con) => {
        if (con.rank > 2 && zoomBonus < 1) return
        const dir = renderer.equatorialDirection(con.ra, con.dec)
        if (dir[1] > 0.05) show(`con-${con.id}`, 'constellation', con.name, dir, night * 0.9 * clear)
      })
    }
  }

  hideLabelsExcept(used)

  const ring = $('#selection-ring')
  const selectedDir = state.selected ? state.selected.dir() : null
  const point = selectedDir ? renderer.project(selectedDir, 0) : null
  if (point) {
    ring.style.display = 'block'
    ring.style.transform = `translate3d(${point.x}px, ${point.y}px, 0)`
  } else {
    ring.style.display = 'none'
  }
}

// --------------------------------------------------------------- picking

function constellationName(id) {
  const found = catalogue.constellations.find((con) => con.id === id)
  return found ? found.name : id
}

function constellationGenitive(id) {
  const found = catalogue.constellations.find((con) => con.id === id)
  return found && found.gen ? found.gen : constellationName(id)
}

function candidates() {
  const list = catalogue.named.map((star) => ({
    kind: 'star',
    star,
    magnitude: catalogue.stars[star.i][2],
    dir: () => renderer.starDirection(star.i),
  }))
  current.planets.forEach((planet) => list.push({ kind: 'planet', body: planet.body, magnitude: -3, dir: () => current.planets.find((p) => p.body === planet.body).dir }))
  list.push({ kind: 'moon', magnitude: -10, dir: () => current.moon.dir })
  list.push({ kind: 'sun', magnitude: -20, dir: () => current.sun.dir })
  if (issNow) list.push({ kind: 'iss', magnitude: -4, dir: () => (issNow ? directionFromHorizon(issNow.azimuth, issNow.altitude) : [0, -1, 0]) })
  return list
}

function pickAt(x, y) {
  let best = null
  let bestScore = Infinity
  for (const item of candidates()) {
    const dir = item.dir()
    if (dir[1] < -0.02) continue
    const point = renderer.project(dir, 0)
    if (!point) continue
    const distance = Math.hypot(point.x - x, point.y - y)
    if (distance > 26) continue
    const score = distance + item.magnitude * 2
    if (score < bestScore) {
      best = item
      bestScore = score
    }
  }
  if (best) {
    select(best)
  } else {
    closeObject()
  }
}

function row(label, value) {
  return `<div class="card-row"><span>${label}</span><span class="mono">${value}</span></div>`
}

function where(dir) {
  const h = horizonFromDirection(dir)
  return row('Altitude', `${h.altitude.toFixed(1)}°`) + row('Direction', `${compassPoint(h.azimuth)} · ${Math.round(h.azimuth)}°`)
}

function lightTime(au) {
  const seconds = (au * 149597870.7) / 299792.458
  if (seconds < 120) return `${seconds.toFixed(1)} seconds`
  const minutes = seconds / 60
  if (minutes < 120) return `${Math.round(minutes)} minutes`
  return `${(minutes / 60).toFixed(1)} hours`
}

function describe(item) {
  const year = state.time.getFullYear()
  if (item.kind === 'star') {
    const star = item.star
    const left = star.ly ? Math.round(year - star.ly) : null
    let story = 'Its distance is not well measured.'
    if (star.ly && star.ly < 3000) {
      story = `The light reaching you now left it around ${left < 0 ? `${-left} BCE` : left}.`
    } else if (star.ly) {
      story = `The light reaching you now left it about ${Math.round(star.ly).toLocaleString('en-US')} years ago.`
    }
    return {
      kind: `Star · ${constellationName(star.con)}`,
      name: star.name,
      subtitle: [star.zh, star.desig ? `${star.desig} ${constellationGenitive(star.con)}` : ''].filter(Boolean).join(' · '),
      rows: row('Brightness', `magnitude ${item.magnitude.toFixed(2)}`) + where(item.dir()) + (star.ly ? row('Distance', `${star.ly.toLocaleString('en-US')} light-years`) : ''),
      story,
    }
  }
  if (item.kind === 'planet') {
    const planet = current.planets.find((p) => p.body === item.body)
    return {
      kind: 'Planet',
      name: planet.body,
      subtitle: `${planet.distanceAu.toFixed(2)} AU from Earth`,
      rows: row('Brightness', `magnitude ${planet.magnitude.toFixed(1)}`) + where(planet.dir),
      story: `Sunlight bounced off it ${lightTime(planet.distanceAu)} before it reached you.`,
    }
  }
  if (item.kind === 'moon') {
    const moon = current.moon
    return {
      kind: 'Moon',
      name: moon.name,
      subtitle: `${Math.round(moon.fraction * 100)}% of the face is lit`,
      rows: where(moon.dir) + row('Distance', `${Math.round(moon.distanceAu * 149597870.7).toLocaleString('en-US')} km`),
      story: `You see it as it was ${lightTime(moon.distanceAu)} ago. Shown larger than life so its phase is readable.`,
    }
  }
  if (item.kind === 'sun') {
    return {
      kind: 'Star · our own',
      name: 'The Sun',
      subtitle: phaseFor(current.sun.altitude).label,
      rows: where(current.sun.dir) + row('Distance', `${current.sun.distanceAu.toFixed(4)} AU`),
      story: `You see it as it was ${lightTime(current.sun.distanceAu)} ago. Never look at it directly.`,
    }
  }
  return {
    kind: 'Satellite',
    name: 'Space station',
    subtitle: issNow && issNow.sunlit ? 'In sunlight right now' : 'In the Earth’s shadow right now',
    rows: (issNow ? where(directionFromHorizon(issNow.azimuth, issNow.altitude)) + row('Distance', `${Math.round(issNow.rangeKm).toLocaleString('en-US')} km`) : ''),
    story: 'It goes round the Earth every 92 minutes, so a pass across your sky lasts only a few minutes.',
  }
}

function fillObjectCard() {
  if (!state.selected) return
  const info = describe(state.selected)
  $('#object-kind').textContent = info.kind
  $('#object-name').textContent = info.name
  $('#object-subtitle').textContent = info.subtitle
  $('#object-rows').innerHTML = info.rows
  $('#object-story').textContent = info.story
}

function select(item) {
  state.selected = item
  const card = $('#object-card')
  const wasHidden = card.hidden
  card.hidden = false
  fillObjectCard()
  if (wasHidden) gsap.fromTo(card, { opacity: 0, y: -8 }, { opacity: 1, y: 0, duration: 0.3, ease: 'power2.out' })
  if (!state.looking) lookTowards(item.dir())
}

function closeObject() {
  state.selected = null
  $('#object-card').hidden = true
}

function lookTowards(dir) {
  const target = horizonFromDirection(dir)
  const view = state.view
  let delta = target.azimuth - view.azimuth
  delta = ((delta + 540) % 360) - 180
  gsap.to(view, {
    azimuth: view.azimuth + delta,
    altitude: Math.max(5, Math.min(80, target.altitude)),
    duration: 1.1,
    ease: 'power3.inOut',
  })
}

// ------------------------------------------------------------- controls

function setTime(date, { live = false } = {}) {
  state.time = date
  state.live = live
}

function timelineDate(clientX) {
  const box = $('#timeline').getBoundingClientRect()
  const f = Math.min(1, Math.max(0, (clientX - box.left) / box.width))
  return new Date(day.start.getTime() + f * 86400000)
}

function stopPlaying() {
  state.playing = false
  $('#play-button').setAttribute('aria-pressed', 'false')
  $('#play-button').innerHTML = '<i class="ph-fill ph-play"></i>'
}

function goLive() {
  stopPlaying()
  const proxy = { t: state.time.getTime() }
  gsap.to(proxy, {
    t: Date.now(),
    duration: 1.2,
    ease: 'power2.inOut',
    onUpdate: () => setTime(new Date(proxy.t)),
    onComplete: () => setTime(new Date(), { live: true }),
  })
}

function bindTimeControls() {
  const timeline = $('#timeline')
  let scrubbing = false
  timeline.addEventListener('pointerdown', (event) => {
    scrubbing = true
    timeline.setPointerCapture(event.pointerId)
    stopPlaying()
    setTime(timelineDate(event.clientX))
  })
  timeline.addEventListener('pointermove', (event) => {
    if (scrubbing) setTime(timelineDate(event.clientX))
  })
  timeline.addEventListener('pointerup', () => {
    scrubbing = false
  })
  timeline.addEventListener('keydown', (event) => {
    const step = event.shiftKey ? 3600000 : 600000
    if (event.key === 'ArrowRight') setTime(new Date(state.time.getTime() + step))
    if (event.key === 'ArrowLeft') setTime(new Date(state.time.getTime() - step))
  })

  $('#now-button').addEventListener('click', goLive)
  $('#play-button').addEventListener('click', () => {
    if (state.playing) {
      stopPlaying()
      return
    }
    state.playing = true
    state.live = false
    $('#play-button').setAttribute('aria-pressed', 'true')
    $('#play-button').innerHTML = '<i class="ph-fill ph-pause"></i>'
  })
  $('#speed-button').addEventListener('click', () => {
    state.speedIndex = (state.speedIndex + 1) % SPEEDS.length
    $('#speed-button').textContent = SPEEDS[state.speedIndex].label
  })
  $('#speed-button').textContent = SPEEDS[state.speedIndex].label
  $('#day-back').addEventListener('click', () => setTime(new Date(state.time.getTime() - 86400000)))
  $('#day-forward').addEventListener('click', () => setTime(new Date(state.time.getTime() + 86400000)))
}

function bindViewControls() {
  const canvas = $('#sky')
  const pointers = new Map()
  let moved = 0
  let pinch = null
  let velocity = { azimuth: 0, altitude: 0 }

  canvas.addEventListener('pointerdown', (event) => {
    canvas.setPointerCapture(event.pointerId)
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    moved = 0
    velocity = { azimuth: 0, altitude: 0 }
    gsap.killTweensOf(state.view)
    canvas.classList.add('dragging')
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()]
      pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y), fov: state.view.fov }
    }
  })

  canvas.addEventListener('pointermove', (event) => {
    const last = pointers.get(event.pointerId)
    if (!last || state.looking) return
    const dx = event.clientX - last.x
    const dy = event.clientY - last.y
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY })
    moved += Math.abs(dx) + Math.abs(dy)

    if (pointers.size === 2 && pinch) {
      const [a, b] = [...pointers.values()]
      const distance = Math.hypot(a.x - b.x, a.y - b.y)
      state.view.fov = Math.min(100, Math.max(6, pinch.fov * (pinch.distance / distance)))
      return
    }
    const degreesPerPixel = state.view.fov / canvas.clientHeight
    velocity = { azimuth: -dx * degreesPerPixel, altitude: dy * degreesPerPixel }
    state.view.azimuth += velocity.azimuth
    state.view.altitude = Math.min(89, Math.max(-15, state.view.altitude + velocity.altitude))
  })

  const release = (event) => {
    pointers.delete(event.pointerId)
    if (pointers.size < 2) pinch = null
    if (pointers.size === 0) {
      canvas.classList.remove('dragging')
      if (moved < 6 && !state.looking) {
        pickAt(event.clientX, event.clientY)
      } else if (!state.looking) {
        const view = state.view
        gsap.to(view, {
          azimuth: view.azimuth + velocity.azimuth * 12,
          altitude: Math.min(89, Math.max(-15, view.altitude + velocity.altitude * 12)),
          duration: 0.9,
          ease: 'power3.out',
        })
      }
    }
  }
  canvas.addEventListener('pointerup', release)
  canvas.addEventListener('pointercancel', release)

  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault()
      state.view.fov = Math.min(100, Math.max(6, state.view.fov * Math.exp(event.deltaY * 0.0012)))
    },
    { passive: false },
  )

  window.addEventListener('keydown', (event) => {
    if (event.target.closest('sl-input, input, .timeline')) return
    const keys = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, 5], ArrowDown: [0, -5] }
    if (keys[event.key]) {
      state.view.azimuth += keys[event.key][0]
      state.view.altitude = Math.min(89, Math.max(-15, state.view.altitude + keys[event.key][1]))
    }
    if (event.key === 'Escape') closeObject()
  })

  $('#object-close').addEventListener('click', closeObject)
}

function bindLayers() {
  const switches = { constellations: '#layer-constellations', labels: '#layer-labels', milkyWay: '#layer-milkyway', clouds: '#layer-clouds' }
  for (const [key, selector] of Object.entries(switches)) {
    $(selector).addEventListener('sl-change', (event) => {
      state.layers[key] = event.target.checked
    })
  }
  const darkness = $('#layer-darkness')
  darkness.value = state.darkness
  $('#darkness-hint').textContent = DARKNESS[state.darkness].hint
  darkness.addEventListener('sl-change', (event) => {
    state.darkness = event.target.value
    localStorage.setItem('overhead.darkness', state.darkness)
    $('#darkness-hint').textContent = DARKNESS[state.darkness].hint
  })
}

function renderPlaceList(list, target, emptyText) {
  const ul = $(target)
  if (list.length === 0) {
    ul.innerHTML = `<li><p class="empty-note">${emptyText}</p></li>`
    return
  }
  ul.innerHTML = list
    .map(
      (place, i) =>
        `<li><button class="place-option" type="button" data-index="${i}"><i class="ph ph-map-pin"></i><span><strong>${place.name}</strong><span>${place.detail || ''}</span></span></button></li>`,
    )
    .join('')
  ul.querySelectorAll('.place-option').forEach((button) => {
    button.addEventListener('click', () => {
      setPlace(list[Number(button.dataset.index)])
      $('#place-dialog').hide()
    })
  })
}

function refreshSavedList() {
  renderPlaceList(places.loadSaved(), '#saved-places', 'Nothing saved yet. Save a place to come back to it.')
  $('#save-place-label').textContent = places.isSaved(state.place) ? `Remove ${state.place.name}` : `Save ${state.place.name}`
}

function bindPlaceDialog() {
  const dialog = $('#place-dialog')
  $('#place-button').addEventListener('click', () => {
    refreshSavedList()
    $('#place-results').innerHTML = ''
    dialog.show()
  })

  let timer = null
  $('#place-search').addEventListener('sl-input', (event) => {
    clearTimeout(timer)
    const query = event.target.value.trim()
    if (query.length < 2) {
      $('#place-results').innerHTML = ''
      return
    }
    timer = setTimeout(async () => {
      try {
        renderPlaceList(await places.searchPlaces(query), '#place-results', 'No place by that name.')
      } catch {
        $('#place-results').innerHTML = '<li><p class="empty-note">Search is offline right now.</p></li>'
      }
    }, 280)
  })

  $('#use-location').addEventListener('click', () => {
    if (!('geolocation' in navigator)) {
      toast('This browser cannot share its location.')
      return
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setPlace({
          name: 'Where you are',
          detail: `${position.coords.latitude.toFixed(3)}, ${position.coords.longitude.toFixed(3)}`,
          lat: position.coords.latitude,
          lon: position.coords.longitude,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        })
        dialog.hide()
      },
      (error) => toast(`Could not find you: ${error.message}`),
    )
  })

  $('#save-place').addEventListener('click', () => {
    places.toggleSaved(state.place)
    refreshSavedList()
  })
}

function bindLookUp() {
  if (!canLookUp()) return
  document.body.classList.add('can-look-up')
  lookUp = new LookUp((quaternion) => renderer.setQuaternion(quaternion, state.view.fov))

  $('#look-up').addEventListener('click', async () => {
    if (state.looking) {
      lookUp.stop()
      state.looking = false
      document.body.classList.remove('looking', 'camera-on')
      const forward = horizonFromDirection(renderer.camera.getWorldDirection(renderer.camera.position.clone()).toArray())
      state.view.azimuth = forward.azimuth
      state.view.altitude = forward.altitude
      renderer.setView(state.view.azimuth, state.view.altitude, state.view.fov)
      $('#look-up span').textContent = 'Look up'
      return
    }
    try {
      await lookUp.start()
      state.looking = true
      document.body.classList.add('looking')
      $('#look-up span').textContent = 'Stop'
      toast('Hold your phone up to the sky.')
    } catch (error) {
      toast(error.message)
    }
  })

  $('#camera-toggle').addEventListener('click', async () => {
    const video = $('#camera-feed')
    if (document.body.classList.contains('camera-on')) {
      document.body.classList.remove('camera-on')
      return
    }
    try {
      video.srcObject = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      await video.play()
      document.body.classList.add('camera-on')
    } catch {
      toast('The camera is not available.')
    }
  })
}

// ------------------------------------------------------------------ loop

function frame(now) {
  const dt = Math.min(0.1, (now - lastFrame) / 1000)
  lastFrame = now

  if (state.live) {
    state.time = new Date()
  } else if (state.playing) {
    state.time = new Date(state.time.getTime() + dt * 1000 * SPEEDS[state.speedIndex].factor)
  }

  if (!day || places.dayStartFor(state.time, zone()).getTime() !== day.start.getTime()) buildDay()

  const { lat, lon } = state.place
  current = skyAt(state.time, lat, lon)

  const moving = current.planets.map((planet) => ({ dir: planet.dir, magnitude: planet.magnitude, color: planet.color }))
  issNow = state.iss ? issAt(state.iss, state.time, lat, lon) : null
  if (issNow && issNow.altitude > 0) {
    moving.push({ dir: directionFromHorizon(issNow.azimuth, issNow.altitude), magnitude: issNow.sunlit ? -1.8 : 4, color: [0.6, 0.9, 1] })
  }
  renderer.setMovingPoints(moving)

  const cloud = places.cloudAt(state.weather, state.time)
  const settings = DARKNESS[state.darkness]
  renderer.update(
    current,
    {
      lightPollution: settings.lightPollution,
      limit: settings.limit,
      cloudCover: cloud === null ? 0 : cloud,
      clouds: state.layers.clouds,
      milkyWay: state.layers.milkyWay,
      constellations: state.layers.constellations,
    },
    now / 1000,
  )

  if (!state.looking) renderer.setView(state.view.azimuth, state.view.altitude, state.view.fov)
  renderer.render()
  updateLabels()

  if (now - lastHud > 250) {
    lastHud = now
    updateHud()
    if (state.selected) fillObjectCard()
  }
  requestAnimationFrame(frame)
}

async function start() {
  catalogue = await (await fetch('data/sky.json')).json()
  const wide = window.innerWidth > 900
  renderer = new SkyRenderer($('#sky'), catalogue, {
    milkyWay: wide ? 'img/milkyway.jpg' : 'img/milkyway-2k.jpg',
    moon: 'img/moon.jpg',
  })
  window.addEventListener('resize', () => renderer.resize())

  bindTimeControls()
  bindViewControls()
  bindLayers()
  bindPlaceDialog()
  bindLookUp()
  setPlace(state.place)

  loadIss().then((satrec) => {
    state.iss = satrec
    refreshPasses()
  })

  requestAnimationFrame((now) => {
    lastFrame = now
    frame(now)
    gsap.to('#loading', { opacity: 0, duration: 0.8, delay: 0.2, onComplete: () => $('#loading').remove() })
    gsap.from('.cards .card', { opacity: 0, y: 16, duration: 0.7, stagger: 0.08, delay: 0.35, ease: 'power3.out' })
    gsap.from('.timebar', { opacity: 0, y: 20, duration: 0.7, delay: 0.25, ease: 'power3.out' })
  })
}

start()
