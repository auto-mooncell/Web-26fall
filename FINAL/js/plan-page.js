import { sunTimes, moonTimes, skyAt } from './astro.js'
import * as places from './place.js'
import { loadIss, issPasses } from './iss.js'

const gsap = window.gsap
const L = window.L
const $ = (selector) => document.querySelector(selector)

const state = {
  place: places.loadPlace(),
  dayIndex: 0,
  days: [],
  weather: null,
  iss: null,
  issLoaded: false,
}

let map = null
let spotMarker = null
const directionLines = L.layerGroup()
const savedMarkers = L.layerGroup()

function zone() {
  return places.zoneOf(state.place)
}

function fmt(date) {
  return places.formatTime(date, zone())
}

function toast(message) {
  const box = $('#toast')
  box.textContent = message
  gsap.killTweensOf(box)
  gsap.fromTo(box, { opacity: 0, y: -6 }, { opacity: 1, y: 0, duration: 0.25 })
  gsap.to(box, { opacity: 0, delay: 2.6, duration: 0.4 })
}

function skyLink(date, extra = '') {
  const p = state.place
  const query = new URLSearchParams({ lat: p.lat.toFixed(4), lon: p.lon.toFixed(4), name: p.name, tz: zone(), t: date.toISOString() })
  return `index.html?${query}${extra}`
}

// a point `km` away from (lat, lon) along a compass bearing, on a sphere
function destination(lat, lon, bearing, km) {
  const r = km / 6371
  const b = (bearing * Math.PI) / 180
  const p1 = (lat * Math.PI) / 180
  const l1 = (lon * Math.PI) / 180
  const p2 = Math.asin(Math.sin(p1) * Math.cos(r) + Math.cos(p1) * Math.sin(r) * Math.cos(b))
  const l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(r) * Math.cos(p1), Math.cos(r) - Math.sin(p1) * Math.sin(p2))
  return [(p2 * 180) / Math.PI, (l2 * 180) / Math.PI]
}

function middle(range) {
  return range[0] && range[1] ? new Date((range[0].getTime() + range[1].getTime()) / 2) : null
}

// a sky with some cloud usually gives the most colour; none gives clean light;
// a full lid of cloud usually gives none
function colourChance(cloud) {
  if (cloud === null) return { text: 'No forecast this far ahead', icon: 'ph-question', score: 0 }
  if (cloud < 0.15) return { text: 'Clear, clean light', icon: 'ph-sun', score: 0.55 }
  if (cloud < 0.35) return { text: 'A few clouds to catch colour', icon: 'ph-cloud-sun', score: 0.8 }
  if (cloud < 0.7) return { text: 'Good chance of a colourful sky', icon: 'ph-sparkle', score: 1 }
  if (cloud < 0.9) return { text: 'Heavy cloud, colour only at gaps', icon: 'ph-cloud', score: 0.35 }
  return { text: 'Overcast, likely grey', icon: 'ph-cloud', score: 0.08 }
}

function stargazing(day) {
  const { lat, lon } = state.place
  const from = day.times.darkStarts || day.times.eveningBlue[1]
  const to = day.next.darkEnds || day.next.morningBlue[0]
  if (!from || !to) return { score: 0, cloud: null, moon: 0, from, to }
  let clouds = 0
  let cloudSamples = 0
  let moon = 0
  let samples = 0
  for (let t = from.getTime(); t <= to.getTime(); t += 3600000) {
    const date = new Date(t)
    const cloud = places.cloudAt(state.weather, date)
    if (cloud !== null) {
      clouds += cloud
      cloudSamples++
    }
    const sky = skyAt(date, lat, lon)
    if (sky.moon.altitude > 0) moon += sky.moon.fraction
    samples++
  }
  const cloud = cloudSamples ? clouds / cloudSamples : null
  const moonShare = samples ? moon / samples : 0
  const score = 10 * (1 - (cloud === null ? 0.5 : cloud)) * (1 - 0.75 * moonShare)
  return { score: Math.round(score * 10) / 10, cloud, moon: moonShare, from, to }
}

function buildDays() {
  const { lat, lon } = state.place
  const today = places.dayStartFor(new Date(), zone())
  state.days = []
  for (let i = 0; i < 7; i++) {
    const start = new Date(today.getTime() + i * 86400000 + 3600000)
    const dayStart = places.dayStartFor(start, zone())
    const next = new Date(dayStart.getTime() + 86400000 + 3600000)
    state.days.push({
      start: dayStart,
      times: sunTimes(dayStart, lat, lon),
      next: sunTimes(places.dayStartFor(next, zone()), lat, lon),
      moon: moonTimes(dayStart, lat, lon),
    })
  }
}

// ---------------------------------------------------------------- render

function renderHeader() {
  const p = state.place
  $('#spot-name').textContent = p.name
  $('#spot-detail').textContent = p.detail || ''
  $('#spot-coords').textContent = `${p.lat.toFixed(4)}°, ${p.lon.toFixed(4)}° · ${places.zoneName(new Date(), zone())}`
  const saved = places.isSaved(p)
  $('#save-spot').classList.toggle('saved', saved)
  $('#save-spot span').textContent = saved ? 'Saved' : 'Save'
  $('#save-spot i').className = saved ? 'ph-fill ph-bookmark-simple' : 'ph ph-bookmark-simple'
}

function renderDayTabs() {
  $('#days').innerHTML = state.days
    .map((day, i) => {
      const label = i === 0 ? 'Today' : new Intl.DateTimeFormat('en-GB', { timeZone: zone(), weekday: 'short' }).format(day.start)
      const date = new Intl.DateTimeFormat('en-GB', { timeZone: zone(), day: 'numeric', month: 'short' }).format(day.start)
      return `<button class="day" type="button" role="tab" data-index="${i}" aria-selected="${i === state.dayIndex}"><strong>${label}</strong><span>${date}</span></button>`
    })
    .join('')
  document.querySelectorAll('.day').forEach((button) => {
    button.addEventListener('click', () => selectDay(Number(button.dataset.index)))
  })
}

function lightCard(when, title, range, tone) {
  const cloud = places.cloudAt(state.weather, middle(range) || new Date(0))
  const chance = colourChance(cloud)
  const cloudText = cloud === null ? '' : ` · ${Math.round(cloud * 100)}% cloud`
  const link = range[0] ? `<a class="sr-only" href="${skyLink(range[0])}">See ${title} in the sky</a>` : ''
  return `<article class="light" style="--tone: ${tone}">
    <p class="when">${when}</p>
    <h3>${title}</h3>
    <p class="times">${fmt(range[0])}–${fmt(range[1])}</p>
    <p class="verdict"><i class="ph ${chance.icon}"></i>${chance.text}${cloudText}</p>
    ${link}
  </article>`
}

function renderLight() {
  const t = state.days[state.dayIndex].times
  $('#light-grid').innerHTML = [
    lightCard('Morning', 'Blue hour', t.morningBlue, 'var(--iris-9)'),
    lightCard('Morning', 'Golden hour', t.morningGolden, 'var(--amber-9)'),
    lightCard('Evening', 'Golden hour', t.eveningGolden, 'var(--orange-9)'),
    lightCard('Evening', 'Blue hour', t.eveningBlue, 'var(--iris-9)'),
  ].join('')
  $('#open-sky').href = skyLink(t.eveningGolden[0] || state.days[state.dayIndex].start)
}

function renderNight() {
  const day = state.days[state.dayIndex]
  const night = stargazing(day)
  const midnight = new Date(day.start.getTime() + 86400000)
  const moon = skyAt(midnight, state.place.lat, state.place.lon).moon
  const verdict = night.score >= 7 ? 'A great night for stars' : night.score >= 4 ? 'Worth a look' : 'Better another night'
  $('#night').innerHTML = `
    <div class="score-wrap">
      <div class="score" style="--score: ${night.score * 10}"></div>
      <span class="score-number">${night.score.toFixed(0)}</span>
    </div>
    <div>
      <h3>${verdict}</h3>
      <div class="card-row"><span>Truly dark</span><span class="mono">${fmt(night.from)}–${fmt(night.to)}</span></div>
      <div class="card-row"><span>Moon</span><span class="mono">${moon.name}, ${Math.round(moon.fraction * 100)}%</span></div>
      <div class="card-row"><span>Moonrise · set</span><span class="mono">${fmt(day.moon.rise)} · ${fmt(day.moon.set)}</span></div>
      <div class="card-row"><span>Cloud overnight</span><span class="mono">${night.cloud === null ? 'no forecast' : `${Math.round(night.cloud * 100)}%`}</span></div>
    </div>`
}

function renderWeek() {
  $('#week').innerHTML = state.days
    .map((day, i) => {
      const golden = colourChance(places.cloudAt(state.weather, middle(day.times.eveningGolden) || new Date(0)))
      const night = stargazing(day)
      const label = new Intl.DateTimeFormat('en-GB', { timeZone: zone(), weekday: 'narrow' }).format(day.start)
      return `<button class="week-day ${i === state.dayIndex ? 'selected' : ''}" type="button" data-index="${i}" aria-label="Day ${i + 1}: colour ${Math.round(golden.score * 100)}%, stars ${night.score} of 10">
        <div class="bars"><i class="bar gold" style="height: ${golden.score * 100}%"></i><i class="bar stars" style="height: ${night.score * 10}%"></i></div>
        <span>${label}</span>
      </button>`
    })
    .join('')
  document.querySelectorAll('.week-day').forEach((button) => {
    button.addEventListener('click', () => selectDay(Number(button.dataset.index)))
  })
  gsap.from('.bar', { scaleY: 0, transformOrigin: 'bottom', duration: 0.6, stagger: 0.03, ease: 'power3.out' })
}

function renderPasses() {
  const list = $('#passes')
  if (!state.iss) {
    list.innerHTML = state.issLoaded ? '<li class="note">Orbit data could not be loaded.</li>' : '<li class="note">Working out the orbit…</li>'
    return
  }
  const passes = issPasses(state.iss, new Date(), 3, state.place.lat, state.place.lon)
  if (passes.length === 0) {
    list.innerHTML = '<li class="note">No passes above 10° in the next three days.</li>'
    return
  }
  list.innerHTML = passes
    .map((pass) => {
      const minutes = Math.max(1, Math.round((pass.end - pass.start) / 60000))
      const day = new Intl.DateTimeFormat('en-GB', { timeZone: zone(), weekday: 'short', day: 'numeric' }).format(pass.start)
      const what = pass.visible ? 'Visible: bright and moving' : 'Daylight or in shadow: not visible'
      return `<li class="pass ${pass.visible ? '' : 'dim'}">
        <i class="ph ph-shooting-star"></i>
        <div><strong>${day} · ${fmt(pass.start)}</strong><span>${minutes} min · up to ${Math.round(pass.max.altitude)}° · ${pass.from} → ${pass.to}<br>${what}</span></div>
        <a href="${skyLink(pass.maxDate)}">See it</a>
      </li>`
    })
    .join('')
}

function renderSaved() {
  const saved = places.loadSaved()
  const ul = $('#saved')
  savedMarkers.clearLayers()
  if (saved.length === 0) {
    ul.innerHTML = '<li><p class="empty-note">Save a spot to compare it later.</p></li>'
    return
  }
  ul.innerHTML = saved
    .map((place, i) => `<li><button class="place-option" type="button" data-index="${i}"><i class="ph ph-bookmark-simple"></i><span><strong>${place.name}</strong><span>${place.detail || ''}</span></span></button></li>`)
    .join('')
  ul.querySelectorAll('.place-option').forEach((button) => {
    button.addEventListener('click', () => setPlace(saved[Number(button.dataset.index)], { fly: true }))
  })
  saved.forEach((place) => {
    L.marker([place.lat, place.lon], { icon: L.divIcon({ className: '', html: '<div class="saved-marker"></div>' }) })
      .on('click', () => setPlace(place, { fly: true }))
      .addTo(savedMarkers)
  })
}

function drawDirections() {
  directionLines.clearLayers()
  const day = state.days[state.dayIndex]
  const { lat, lon } = state.place
  const km = 5 * Math.pow(2, 12 - map.getZoom())
  const lines = [
    [day.times.sunrise, 'sun', '#ffc53d'],
    [day.times.sunset, 'sun', '#f76b15'],
    [day.moon.rise, 'moon', '#b1a9ff'],
  ]
  for (const [date, body, color] of lines) {
    if (!date) continue
    const sky = skyAt(date, lat, lon)
    const azimuth = body === 'sun' ? sky.sun.azimuth : sky.moon.azimuth
    L.polyline([[lat, lon], destination(lat, lon, azimuth, km)], { color, weight: 3, opacity: 0.9, lineCap: 'round' }).addTo(directionLines)
  }
}

function renderAll() {
  renderHeader()
  renderDayTabs()
  renderLight()
  renderNight()
  renderWeek()
  renderSaved()
  drawDirections()
}

function selectDay(index) {
  state.dayIndex = index
  renderDayTabs()
  renderLight()
  renderNight()
  renderWeek()
  drawDirections()
  gsap.from('.light, .night', { opacity: 0, y: 8, duration: 0.4, stagger: 0.05, ease: 'power2.out' })
}

async function setPlace(place, { fly = false } = {}) {
  state.place = place
  places.savePlace(place)
  if (spotMarker) spotMarker.setLatLng([place.lat, place.lon])
  if (fly) map.flyTo([place.lat, place.lon], Math.max(map.getZoom(), 10), { duration: 1.2 })
  state.weather = null
  buildDays()
  renderAll()
  try {
    state.weather = await places.fetchWeather(place)
    if (!state.place.timezone && state.weather.timezone) {
      state.place = { ...state.place, timezone: state.weather.timezone }
      places.savePlace(state.place)
      buildDays()
    }
    renderAll()
  } catch {
    toast('The forecast is unavailable right now.')
  }
  renderPasses()
}

function bindSearch() {
  const results = $('#map-results')
  let timer = null
  $('#map-search').addEventListener('sl-input', (event) => {
    clearTimeout(timer)
    const query = event.target.value.trim()
    if (query.length < 2) {
      results.hidden = true
      return
    }
    timer = setTimeout(async () => {
      try {
        const found = await places.searchPlaces(query)
        results.hidden = false
        results.innerHTML = found.length
          ? found.map((p, i) => `<li><button class="place-option" type="button" data-index="${i}"><i class="ph ph-map-pin"></i><span><strong>${p.name}</strong><span>${p.detail}</span></span></button></li>`).join('')
          : '<li><p class="empty-note">No place by that name.</p></li>'
        results.querySelectorAll('.place-option').forEach((button) => {
          button.addEventListener('click', () => {
            results.hidden = true
            setPlace(found[Number(button.dataset.index)], { fly: true })
          })
        })
      } catch {
        toast('Search is offline right now.')
      }
    }, 280)
  })

  $('#locate').addEventListener('click', () => {
    navigator.geolocation.getCurrentPosition(
      (position) =>
        setPlace(
          {
            name: 'Where you are',
            detail: 'From your device',
            lat: position.coords.latitude,
            lon: position.coords.longitude,
            timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          },
          { fly: true },
        ),
      (error) => toast(`Could not find you: ${error.message}`),
    )
  })

  $('#save-spot').addEventListener('click', () => {
    places.toggleSaved(state.place)
    renderHeader()
    renderSaved()
  })
}

function start() {
  map = L.map('map', { zoomControl: false, attributionControl: true }).setView([state.place.lat, state.place.lon], 11)
  L.control.zoom({ position: 'bottomright' }).addTo(map)
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    className: 'night-tiles',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(map)
  directionLines.addTo(map)
  savedMarkers.addTo(map)
  spotMarker = L.marker([state.place.lat, state.place.lon], {
    icon: L.divIcon({ className: '', html: '<div class="spot-marker"></div>' }),
    keyboard: false,
  }).addTo(map)

  map.on('click', (event) => {
    const { lat, lng } = event.latlng
    setPlace({ name: 'Pinned spot', detail: 'Chosen on the map', lat, lon: lng, timezone: '' })
  })
  map.on('zoomend', drawDirections)

  bindSearch()
  setPlace(state.place)
  loadIss().then((satrec) => {
    state.iss = satrec
    state.issLoaded = true
    renderPasses()
  })
  gsap.from('.panel > *', { opacity: 0, y: 12, duration: 0.6, stagger: 0.05, ease: 'power3.out' })
}

start()
