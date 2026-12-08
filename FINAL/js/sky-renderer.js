import * as THREE from '../vendor/three.module.js'
import { skyTableVertex, skyTableFragment, domeVertex, domeFragment, starVertex, starFragment, lineVertex, lineFragment } from './shaders.js'
import { sunlightColor } from './astro.js'

const STAR_RADIUS = 40
const DEG = Math.PI / 180

function equatorialVector(ra, dec, radius = STAR_RADIUS) {
  const a = ra * DEG
  const d = dec * DEG
  return [radius * Math.cos(d) * Math.cos(a), radius * Math.cos(d) * Math.sin(a), radius * Math.sin(d)]
}

// B-V colour index -> temperature (Ballesteros 2012) -> an RGB tint
function starTint(bv) {
  const t = 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62))
  const k = t / 100
  let r
  let g
  let b
  if (k <= 66) {
    r = 255
    g = 99.47 * Math.log(k) - 161.12
    b = k <= 19 ? 0 : 138.52 * Math.log(k - 10) - 305.04
  } else {
    r = 329.7 * Math.pow(k - 60, -0.1332)
    g = 288.12 * Math.pow(k - 60, -0.0755)
    b = 255
  }
  const clamp = (v) => Math.min(1, Math.max(0, v / 255))
  const rgb = [clamp(r), clamp(g), clamp(b)]
  return rgb.map((c) => 0.45 + 0.55 * c)
}

// noise level above which the sky counts as cloud, so that the share of sky
// drawn as cloud matches the forecast cover (measured from the shader's noise)
const CLOUD_EDGES = [
  [0, 0.75],
  [0.02, 0.654],
  [0.05, 0.623],
  [0.1, 0.591],
  [0.2, 0.544],
  [0.3, 0.499],
  [0.4, 0.473],
  [0.5, 0.45],
  [0.6, 0.424],
  [0.7, 0.397],
  [0.8, 0.372],
  [0.9, 0.346],
  [0.95, 0.327],
  [0.98, 0.306],
  [1, 0],
]

function cloudEdgeFor(cover) {
  for (let i = 1; i < CLOUD_EDGES.length; i++) {
    const [c1, e1] = CLOUD_EDGES[i]
    if (cover <= c1) {
      const [c0, e0] = CLOUD_EDGES[i - 1]
      return e0 + ((cover - c0) / (c1 - c0)) * (e1 - e0)
    }
  }
  return CLOUD_EDGES[CLOUD_EDGES.length - 1][1]
}

function smoothstep(edge0, edge1, x) {
  const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

// how bright to show the sky for a sun altitude, so twilight stays visible
// the way it does to eyes that slowly adapt
function exposureFor(sunAltitude) {
  const points = [
    [10, 1.0],
    [2, 1.25],
    [-3, 6],
    [-6, 22],
    [-10, 60],
    [-14, 120],
    [-18, 160],
  ]
  if (sunAltitude >= points[0][0]) return points[0][1]
  for (let i = 1; i < points.length; i++) {
    const [a0, e0] = points[i - 1]
    const [a1, e1] = points[i]
    if (sunAltitude >= a1) {
      const t = (sunAltitude - a0) / (a1 - a0)
      return Math.exp(Math.log(e0) + t * (Math.log(e1) - Math.log(e0)))
    }
  }
  return points[points.length - 1][1]
}

export class SkyRenderer {
  constructor(canvas, sky, textures) {
    this.canvas = canvas
    this.sky = sky
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
    this.renderer.autoClear = true
    this.frameAverage = 16.7
    this.framesSinceChange = 0

    this.scene = new THREE.Scene()
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.1, 200)
    this.camera.rotation.order = 'YXZ'
    this.view = { azimuth: 180, altitude: 25, fov: 70 }
    this.quaternion = null

    const loader = new THREE.TextureLoader()
    const milkyWay = loader.load(textures.milkyWay)
    milkyWay.colorSpace = THREE.NoColorSpace
    milkyWay.wrapS = THREE.RepeatWrapping
    milkyWay.minFilter = THREE.LinearMipmapLinearFilter
    milkyWay.anisotropy = 4
    const moonMap = loader.load(textures.moon)
    moonMap.colorSpace = THREE.NoColorSpace

    this.common = {
      uSunDir: { value: new THREE.Vector3(0, 1, 0) },
      uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
      uSunIntensity: { value: 22 },
      uMoonIntensity: { value: 0 },
      uAmbient: { value: new THREE.Vector3() },
      uExposure: { value: 1 },
      uNightBase: { value: new THREE.Vector3(0.0012, 0.0018, 0.004) },
      uLightPollution: { value: 0 },
      uCloudCover: { value: 0 },
      uCloudEdge: { value: 0.75 },
      uCloudsOn: { value: 1 },
      uTime: { value: 0 },
      uCloudLight: { value: new THREE.Vector3(1, 1, 1) },
      uCloudShade: { value: new THREE.Vector3(0.5, 0.5, 0.5) },
    }

    this.skyTable = new THREE.WebGLRenderTarget(512, 256, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping,
      depthBuffer: false,
    })
    this.common.uSkyTable = { value: this.skyTable.texture }
    this.tableKey = ''
    this.tableScene = new THREE.Scene()
    this.tableCamera = new THREE.Camera()
    const tableUniforms = { ...this.common }
    delete tableUniforms.uSkyTable
    const table = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({ vertexShader: skyTableVertex, fragmentShader: skyTableFragment, uniforms: tableUniforms, depthTest: false, depthWrite: false }),
    )
    table.frustumCulled = false
    this.tableScene.add(table)

    this.domeUniforms = {
      ...this.common,
      uMilkyWay: { value: milkyWay },
      uHorToEq: { value: new THREE.Matrix3() },
      uMilkyWayOn: { value: 1 },
      uMilkyWayDark: { value: 0 },
      uMoonMap: { value: moonMap },
      uMoonNorth: { value: new THREE.Vector3(0, 1, 0) },
      uMoonRadius: { value: 0.26 * DEG * 2.5 },
      uMoonBrightness: { value: 1 },
      uSunColor: { value: new THREE.Vector3(1, 1, 1) },
      uSunRadius: { value: 0.27 * DEG * 1.6 },
      uGround: { value: new THREE.Vector3(0.01, 0.01, 0.012) },
    }

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(100, 96, 48),
      new THREE.ShaderMaterial({
        vertexShader: domeVertex,
        fragmentShader: domeFragment,
        uniforms: this.domeUniforms,
        side: THREE.BackSide,
        depthTest: false,
        depthWrite: false,
      }),
    )
    dome.renderOrder = 0
    this.scene.add(dome)

    this.celestial = new THREE.Group()
    this.celestial.matrixAutoUpdate = false
    this.scene.add(this.celestial)

    this.starUniforms = {
      ...this.common,
      uLimit: { value: 6.2 },
      uPixelRatio: { value: this.renderer.getPixelRatio() },
      uZoom: { value: 0 },
      uStarVisibility: { value: 0 },
      uSizeBoost: { value: 1 },
    }
    this.stars = this.buildStars()
    this.celestial.add(this.stars)

    this.lineUniforms = {
      ...this.common,
      uOpacity: { value: 0.35 },
      uColor: { value: new THREE.Color(0.55, 0.68, 1.0) },
    }
    this.lines = this.buildConstellationLines()
    this.celestial.add(this.lines)

    this.planets = this.buildMovingPoints(8)
    this.scene.add(this.planets)

    this.eqToWorld = new THREE.Matrix3()
    this.resize()
  }

  buildStars() {
    const count = this.sky.stars.length
    const positions = new Float32Array(count * 3)
    const magnitudes = new Float32Array(count)
    const tints = new Float32Array(count * 3)
    this.starVectors = []
    this.sky.stars.forEach(([ra, dec, mag, bv], i) => {
      const v = equatorialVector(ra, dec)
      positions.set(v, i * 3)
      magnitudes[i] = mag
      tints.set(starTint(bv), i * 3)
      this.starVectors.push(v.map((c) => c / STAR_RADIUS))
    })
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setAttribute('magnitude', new THREE.BufferAttribute(magnitudes, 1))
    geometry.setAttribute('tint', new THREE.BufferAttribute(tints, 3))
    const points = new THREE.Points(geometry, this.pointMaterial(this.starUniforms))
    points.renderOrder = 2
    points.frustumCulled = false
    return points
  }

  pointMaterial(uniforms) {
    return new THREE.ShaderMaterial({
      vertexShader: starVertex,
      fragmentShader: starFragment,
      uniforms,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  }

  buildConstellationLines() {
    const vertices = []
    this.sky.constellations.forEach((constellation) => {
      constellation.lines.forEach((line) => {
        for (let i = 0; i < line.length - 1; i++) {
          vertices.push(...equatorialVector(line[i][0], line[i][1], STAR_RADIUS * 0.99))
          vertices.push(...equatorialVector(line[i + 1][0], line[i + 1][1], STAR_RADIUS * 0.99))
        }
      })
    })
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
    const lines = new THREE.LineSegments(
      geometry,
      new THREE.ShaderMaterial({
        vertexShader: lineVertex,
        fragmentShader: lineFragment,
        uniforms: this.lineUniforms,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
    )
    lines.renderOrder = 1
    lines.frustumCulled = false
    return lines
  }

  // planets and satellites: positions change every frame, in world axes
  buildMovingPoints(capacity) {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(capacity * 3), 3))
    geometry.setAttribute('magnitude', new THREE.BufferAttribute(new Float32Array(capacity).fill(99), 1))
    geometry.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(capacity * 3), 3))
    const uniforms = { ...this.starUniforms, uSizeBoost: { value: 1.25 }, uZoom: { value: 0 } }
    this.movingUniforms = uniforms
    const points = new THREE.Points(geometry, this.pointMaterial(uniforms))
    points.renderOrder = 3
    points.frustumCulled = false
    return points
  }

  setMovingPoints(items) {
    const geometry = this.planets.geometry
    const position = geometry.attributes.position
    const magnitude = geometry.attributes.magnitude
    const tint = geometry.attributes.tint
    for (let i = 0; i < position.count; i++) {
      const item = items[i]
      if (item) {
        position.setXYZ(i, item.dir[0] * STAR_RADIUS, item.dir[1] * STAR_RADIUS, item.dir[2] * STAR_RADIUS)
        magnitude.setX(i, item.magnitude)
        tint.setXYZ(i, ...item.color)
      } else {
        magnitude.setX(i, 99)
      }
    }
    position.needsUpdate = true
    magnitude.needsUpdate = true
    tint.needsUpdate = true
  }

  // everything that depends on time, place and settings
  update(state, settings, elapsed) {
    const { sun, moon, columns } = state
    const c = columns
    this.eqToWorld.set(c[0][0], c[1][0], c[2][0], c[0][1], c[1][1], c[2][1], c[0][2], c[1][2], c[2][2])
    const m4 = new THREE.Matrix4().setFromMatrix3(this.eqToWorld)
    this.celestial.matrix.copy(m4)
    this.celestial.matrixWorldNeedsUpdate = true
    this.domeUniforms.uHorToEq.value.copy(this.eqToWorld).transpose()

    const u = this.common
    u.uSunDir.value.set(...sun.dir)
    u.uMoonDir.value.set(...moon.dir)
    u.uTime.value = elapsed
    const skyLight = 22 * 0.012 * Math.pow(smoothstep(-10, 12, sun.altitude), 1.2)
    u.uAmbient.value.set(0.45 * skyLight, 0.7 * skyLight, skyLight)
    const exposure = exposureFor(sun.altitude)
    u.uExposure.value = exposure
    u.uMoonIntensity.value = moon.altitude > -2 ? 0.006 * Math.pow(moon.fraction, 1.5) : 0
    u.uLightPollution.value = settings.lightPollution * smoothstep(0, -10, sun.altitude)
    u.uCloudCover.value = settings.cloudCover
    u.uCloudEdge.value = cloudEdgeFor(settings.cloudCover)
    u.uCloudsOn.value = settings.clouds ? 1 : 0

    const night = smoothstep(4, -10, sun.altitude)
    this.starUniforms.uStarVisibility.value = night
    this.domeUniforms.uMilkyWayDark.value = smoothstep(-11, -16, sun.altitude)
    this.domeUniforms.uMilkyWayOn.value = settings.milkyWay ? 1 - settings.lightPollution * 0.92 : 0

    const pole = new THREE.Vector3(...state.pole)
    const moonDir = u.uMoonDir.value
    const moonNorth = pole.clone().sub(moonDir.clone().multiplyScalar(pole.dot(moonDir))).normalize()
    this.domeUniforms.uMoonNorth.value.copy(moonNorth)
    this.domeUniforms.uMoonBrightness.value = 1.2 + 2.2 * night

    const light = sunlightColor(sun.altitude)
    const peak = Math.max(...light)
    const tint = light.map((v) => v / peak)
    this.domeUniforms.uSunColor.value.set(...tint)

    const day = smoothstep(-6, 8, sun.altitude)
    const warm = smoothstep(-5, -1, sun.altitude) * (1 - smoothstep(6, 25, sun.altitude))
    const cloudSun = smoothstep(-5, 2, sun.altitude)
    // at night clouds are lit by the town below, so they stay a shade above the sky
    const nightCloud = 0.004 + 0.03 * u.uLightPollution.value
    u.uCloudLight.value.set(
      (0.9 * day + 1.1 * warm) * tint[0] * cloudSun + nightCloud * 1.8,
      (0.9 * day + 0.55 * warm) * tint[1] * cloudSun + nightCloud * 1.6,
      (0.92 * day + 0.35 * warm) * tint[2] * cloudSun + nightCloud * 1.5,
    )
    this.domeUniforms.uGround.value.set(0.0006 + 0.009 * day, 0.0007 + 0.009 * day, 0.0009 + 0.008 * day)
    const moonGlow = moon.altitude > 0 ? moon.fraction * 0.05 : 0
    u.uCloudShade.value.set(0.45 * day + nightCloud * 0.8 + moonGlow, 0.48 * day + nightCloud * 0.75 + moonGlow, 0.54 * day + nightCloud * 0.75 + moonGlow * 1.2)

    this.starUniforms.uLimit.value = settings.limit
    const zoom = Math.max(0, Math.log2(70 / this.view.fov))
    this.starUniforms.uZoom.value = zoom
    this.movingUniforms.uZoom.value = 0
    const moonScale = Math.min(4, Math.max(1, this.view.fov / 20))
    this.domeUniforms.uMoonRadius.value = 0.26 * DEG * moonScale
    this.lineUniforms.uOpacity.value = settings.constellations ? 0.32 * Math.max(night, 0.25) : 0
  }

  setView(azimuth, altitude, fov) {
    this.view = { azimuth, altitude, fov }
    this.quaternion = null
  }

  setQuaternion(quaternion, fov) {
    this.quaternion = quaternion
    this.view.fov = fov
  }

  // drop the resolution a step at a time while frames stay slow, as on integrated GPUs
  adaptResolution(frameMs) {
    if (frameMs > 250) return
    this.frameAverage = this.frameAverage * 0.95 + frameMs * 0.05
    this.framesSinceChange += 1
    if (this.framesSinceChange < 60) return
    const ratio = this.renderer.getPixelRatio()
    const tooSlow = (this.frameAverage > 28 && ratio > 1) || (this.frameAverage > 45 && ratio > 0.75)
    if (!tooSlow) return
    this.renderer.setPixelRatio(ratio - 0.25)
    this.starUniforms.uPixelRatio.value = ratio - 0.25
    this.resize()
    this.frameAverage = 16.7
    this.framesSinceChange = 0
  }

  resize() {
    const width = this.canvas.clientWidth
    const height = this.canvas.clientHeight
    this.renderer.setSize(width, height, false)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
  }

  // redraw the sky table only when the light it depends on has changed
  renderSkyTable() {
    const u = this.common
    const key = [u.uSunDir.value, u.uMoonDir.value, u.uAmbient.value]
      .flatMap((v) => v.toArray())
      .concat(u.uExposure.value, u.uMoonIntensity.value, u.uLightPollution.value)
      .map((v) => v.toPrecision(5))
      .join()
    if (key === this.tableKey) return
    this.tableKey = key
    this.renderer.setRenderTarget(this.skyTable)
    this.renderer.render(this.tableScene, this.tableCamera)
    this.renderer.setRenderTarget(null)
  }

  render() {
    this.renderSkyTable()
    const camera = this.camera
    camera.fov = this.view.fov
    camera.updateProjectionMatrix()
    if (this.quaternion) {
      camera.quaternion.copy(this.quaternion)
    } else {
      camera.rotation.set(this.view.altitude * DEG, -this.view.azimuth * DEG, 0, 'YXZ')
    }
    camera.updateMatrixWorld()
    this.renderer.render(this.scene, camera)
  }

  // world direction -> CSS pixels, or null when it is behind the camera or off screen
  project(dir, margin = 40) {
    const v = new THREE.Vector3(dir[0], dir[1], dir[2]).multiplyScalar(STAR_RADIUS)
    v.project(this.camera)
    if (v.z > 1 || v.z < -1) return null
    const toCamera = new THREE.Vector3(dir[0], dir[1], dir[2]).dot(this.camera.getWorldDirection(new THREE.Vector3()))
    if (toCamera <= 0) return null
    const width = this.canvas.clientWidth
    const height = this.canvas.clientHeight
    const x = (v.x * 0.5 + 0.5) * width
    const y = (-v.y * 0.5 + 0.5) * height
    if (x < -margin || y < -margin || x > width + margin || y > height + margin) return null
    return { x, y }
  }

  starDirection(index) {
    const v = this.starVectors[index]
    const m = this.eqToWorld.elements
    return [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]]
  }

  equatorialDirection(ra, dec) {
    const v = equatorialVector(ra, dec, 1)
    const m = this.eqToWorld.elements
    return [m[0] * v[0] + m[3] * v[1] + m[6] * v[2], m[1] * v[0] + m[4] * v[1] + m[7] * v[2], m[2] * v[0] + m[5] * v[1] + m[8] * v[2]]
  }

  // world direction under a screen point
  directionAt(x, y) {
    const ndc = new THREE.Vector3((x / this.canvas.clientWidth) * 2 - 1, -(y / this.canvas.clientHeight) * 2 + 1, 0.5)
    ndc.unproject(this.camera)
    return ndc.normalize().toArray()
  }
}

export { exposureFor, smoothstep }
