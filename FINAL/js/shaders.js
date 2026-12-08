// GLSL shared by the sky dome, the stars and the constellation lines.
// World frame: +x east, +y up (zenith), -z north. Every direction is a unit vector.

export const skyCommon = /* glsl */ `
#define PI 3.141592653589793

uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform float uSunIntensity;
uniform float uMoonIntensity;
uniform vec3 uAmbient;
uniform float uExposure;
uniform vec3 uNightBase;
uniform float uLightPollution;
uniform float uCloudCover;
uniform float uCloudsOn;
uniform float uTime;
uniform vec3 uCloudLight;
uniform vec3 uCloudShade;
uniform sampler2D uSkyTable;

const float R_PLANET = 6371e3;
const float R_ATMOS = 6471e3;
const vec3 BETA_RAYLEIGH = vec3(5.802e-6, 13.558e-6, 33.1e-6);
const float BETA_MIE = 2.0e-6;
const float BETA_MIE_EXT = 2.22e-6;
const vec3 BETA_OZONE = vec3(0.650e-6, 1.881e-6, 0.085e-6);
const float HEIGHT_RAYLEIGH = 8000.0;
const float HEIGHT_MIE = 1200.0;

vec2 raySphere(vec3 origin, vec3 dir, float radius) {
  float b = dot(origin, dir);
  float c = dot(origin, origin) - radius * radius;
  float d = b * b - c;
  if (d < 0.0) return vec2(1e9, -1e9);
  d = sqrt(d);
  return vec2(-b - d, -b + d);
}

float ozoneDensity(float height) {
  return max(0.0, 1.0 - abs(height - 25e3) / 15e3);
}

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
}

float fbm(vec2 p) {
  float value = 0.0;
  float amplitude = 0.5;
  for (int i = 0; i < 5; i++) {
    value += amplitude * noise(p);
    p = p * 2.03 + vec2(17.1, 9.2);
    amplitude *= 0.5;
  }
  return value;
}

// height of the distant hills, as sin(altitude), for a direction
float horizonAt(vec3 dir) {
  vec2 around = normalize(dir.xz) * 2.6;
  return 0.004 + 0.022 * fbm(around + 4.0) * smoothstep(0.2, 0.9, fbm(around * 0.5 + 11.0));
}

float cloudDensity(vec3 dir) {
  if (uCloudsOn < 0.5 || uCloudCover < 0.02 || dir.y <= 0.0) return 0.0;
  vec2 p = dir.xz / (dir.y + 0.08) * 0.9 + vec2(uTime * 0.004, uTime * 0.0015);
  float shape = fbm(p) * 0.65 + fbm(p * 3.1 + 7.0) * 0.35;
  float edge = 1.0 - uCloudCover;
  float density = smoothstep(edge - 0.12, edge + 0.22, shape);
  return density * smoothstep(0.0, 0.15, dir.y) * min(1.0, uCloudCover * 3.0);
}

// the sky colour for a direction, read from the lookup table drawn by skyTableFragment
vec3 skyLookup(vec3 dir) {
  vec3 view = normalize(vec3(dir.x, max(dir.y, 0.002), dir.z));
  float azimuth = atan(view.x, -view.z);
  float elevation = asin(clamp(view.y, 0.0, 1.0));
  return texture2D(uSkyTable, vec2(azimuth / (2.0 * PI), sqrt(elevation / (0.5 * PI)))).rgb;
}

float skyLuminance(vec3 c) {
  return dot(c, vec3(0.2126, 0.7152, 0.0722));
}
`;

// The scattering is costly, so it is worked out once per frame into a small
// table (azimuth across, elevation up, packed toward the horizon) and every
// pixel and star reads from it.
export const skyTableVertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

export const skyTableFragment = /* glsl */ `
${skyCommon}
// Single scattering: march along the view ray, and from every sample
// march again toward the light to find how much of it got there.
// "ambient" stands in for light that has already scattered once (the blue
// sky lighting the air): without it, sunset skies come out grey.
vec3 scatter(vec3 dir, vec3 lightDir, float intensity, vec3 ambient, const int steps, const int lightSteps) {
  if (intensity <= 0.0) return vec3(0.0);
  vec3 origin = vec3(0.0, R_PLANET + 300.0, 0.0);
  float rayEnd = raySphere(origin, dir, R_ATMOS).y;
  vec2 ground = raySphere(origin, dir, R_PLANET);
  if (ground.x > 0.0) rayEnd = min(rayEnd, ground.x);

  float stepLength = rayEnd / float(steps);
  float mu = dot(dir, lightDir);
  float g = 0.76;
  float phaseRayleigh = 3.0 / (16.0 * PI) * (1.0 + mu * mu);
  float phaseMie = 3.0 / (8.0 * PI) * ((1.0 - g * g) * (1.0 + mu * mu)) /
    ((2.0 + g * g) * pow(1.0 + g * g - 2.0 * g * mu, 1.5));

  vec3 sumRayleigh = vec3(0.0);
  vec3 sumMie = vec3(0.0);
  vec3 sumAmbient = vec3(0.0);
  vec3 depth = vec3(0.0);

  for (int i = 0; i < steps; i++) {
    vec3 point = origin + dir * (float(i) + 0.5) * stepLength;
    float height = length(point) - R_PLANET;
    vec3 local = vec3(exp(-height / HEIGHT_RAYLEIGH), exp(-height / HEIGHT_MIE), ozoneDensity(height)) * stepLength;
    depth += local;
    sumAmbient += local.x * exp(-(BETA_RAYLEIGH * depth.x + BETA_MIE_EXT * depth.y + BETA_OZONE * depth.z));

    vec2 shadow = raySphere(point, lightDir, R_PLANET);
    if (shadow.x > 0.0 && shadow.x < 1e8) continue;

    float lightEnd = raySphere(point, lightDir, R_ATMOS).y;
    float lightStep = lightEnd / float(lightSteps);
    vec3 lightDepth = vec3(0.0);
    for (int j = 0; j < lightSteps; j++) {
      vec3 lightPoint = point + lightDir * (float(j) + 0.5) * lightStep;
      float lightHeight = length(lightPoint) - R_PLANET;
      lightDepth += vec3(exp(-lightHeight / HEIGHT_RAYLEIGH), exp(-lightHeight / HEIGHT_MIE), ozoneDensity(lightHeight)) * lightStep;
    }

    vec3 total = depth + lightDepth;
    vec3 optical = BETA_RAYLEIGH * total.x + BETA_MIE_EXT * total.y + BETA_OZONE * total.z;
    vec3 attenuation = exp(-optical);
    sumRayleigh += local.x * attenuation;
    sumMie += local.y * attenuation;
  }

  return intensity * (sumRayleigh * BETA_RAYLEIGH * phaseRayleigh + sumMie * BETA_MIE * phaseMie)
    + sumAmbient * BETA_RAYLEIGH * ambient;
}

// what the sky looks like in one direction, before stars, in display units
vec3 skyRadiance(vec3 dir, const int steps, const int lightSteps) {
  vec3 view = vec3(dir.x, max(dir.y, 0.002), dir.z);
  view = normalize(view);
  vec3 light = scatter(view, uSunDir, uSunIntensity, uAmbient, steps, lightSteps)
    + scatter(view, uMoonDir, uMoonIntensity, uAmbient * 0.0, steps, lightSteps);
  vec3 glow = uLightPollution * vec3(0.9, 0.5, 0.26) * 0.06 * exp(-max(view.y, 0.0) * 5.0);
  return light * uExposure + uNightBase + glow;
}

varying vec2 vUv;
void main() {
  float azimuth = vUv.x * 2.0 * PI;
  float elevation = vUv.y * vUv.y * 0.5 * PI;
  vec3 dir = vec3(sin(azimuth) * cos(elevation), sin(elevation), -cos(azimuth) * cos(elevation));
  gl_FragColor = vec4(skyRadiance(dir, 16, 6), 1.0);
}
`;

export const domeVertex = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 world = modelMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * viewMatrix * world;
  gl_Position.z = gl_Position.w;
}
`;

export const domeFragment = /* glsl */ `
${skyCommon}
uniform sampler2D uMilkyWay;
uniform mat3 uHorToEq;
uniform float uMilkyWayOn;
uniform float uMilkyWayDark;
uniform sampler2D uMoonMap;
uniform vec3 uMoonNorth;
uniform float uMoonRadius;
uniform float uMoonBrightness;
uniform vec3 uSunColor;
uniform float uSunRadius;
uniform vec3 uGround;
varying vec3 vDir;

vec3 milkyWay(vec3 dir) {
  vec3 eq = uHorToEq * dir;
  float ra = atan(eq.y, eq.x);
  float dec = asin(clamp(eq.z, -1.0, 1.0));
  vec2 uv = vec2(fract(0.5 - ra / (2.0 * PI)), 0.5 + dec / PI);
  vec3 c = pow(texture2D(uMilkyWay, uv).rgb, vec3(2.2));
  return max(c - 0.006, 0.0);
}

vec3 moonDisc(vec3 dir) {
  vec3 offset = dir - uMoonDir * dot(dir, uMoonDir);
  float r = length(offset) / uMoonRadius;
  if (dot(dir, uMoonDir) < 0.0 || r > 1.0) return vec3(-1.0);
  vec3 right = normalize(cross(uMoonDir, uMoonNorth));
  float sx = dot(offset, right) / uMoonRadius;
  float sy = dot(offset, uMoonNorth) / uMoonRadius;
  float sz = sqrt(max(0.0, 1.0 - sx * sx - sy * sy));
  vec3 normal = sx * right + sy * uMoonNorth - sz * uMoonDir;
  float lit = smoothstep(-0.04, 0.12, dot(normal, uSunDir));
  vec2 uv = vec2(0.5 + atan(sx, sz) / (2.0 * PI), 0.5 + asin(clamp(sy, -1.0, 1.0)) / PI);
  vec3 albedo = pow(texture2D(uMoonMap, uv).rgb, vec3(2.2));
  float limb = smoothstep(1.0, 0.92, r);
  return albedo * (lit * uMoonBrightness + 0.012) * limb;
}

vec3 toneMap(vec3 c) {
  c = 1.0 - exp(-c);
  float grey = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = max(mix(vec3(grey), c, 1.18), 0.0);
  return pow(c, vec3(1.0 / 2.2));
}

void main() {
  vec3 dir = normalize(vDir);
  float hills = dir.y < 0.03 ? horizonAt(dir) : 0.0;
  float aboveHills = dir.y - hills;
  float pixel = fwidth(aboveHills);
  float skyCover = smoothstep(-pixel, pixel, aboveHills);

  vec3 sky = skyLookup(dir);
  vec3 ground = mix(uGround, sky * 0.5, smoothstep(hills - 0.03, hills, dir.y) * 0.35);

  if (skyCover <= 0.0) {
    gl_FragColor = vec4(toneMap(ground), 1.0);
    return;
  }

  float skyLum = skyLuminance(sky);
  float darkness = uMilkyWayDark * smoothstep(0.03, 0.004, skyLum);
  float extinction = exp(-0.06 / (dir.y + 0.05));

  vec3 color = sky;
  color += milkyWay(dir) * 0.2 * darkness * extinction * uMilkyWayOn;

  float sunCos = dot(dir, uSunDir);
  float sunEdge = cos(uSunRadius);
  if (sunCos > sunEdge) {
    float t = smoothstep(sunEdge, mix(sunEdge, 1.0, 0.25), sunCos);
    color += uSunColor * 40.0 * t;
  }

  vec3 moon = moonDisc(dir);
  if (moon.x >= 0.0) {
    color = sky + moon;
  }

  float clouds = cloudDensity(dir);
  if (clouds > 0.0) {
    float toSun = max(dot(dir, uSunDir), 0.0);
    vec3 cloudColor = mix(uCloudShade, uCloudLight, 0.55 + 0.45 * fbm(dir.xz / (dir.y + 0.08) * 2.2 + uTime * 0.003));
    cloudColor += uCloudLight * pow(toSun, 10.0) * 1.4;
    cloudColor += uLightPollution * vec3(0.5, 0.28, 0.14) * 0.05 * (1.0 - dir.y);
    color = mix(color, cloudColor, clouds * 0.94);
  }

  gl_FragColor = vec4(toneMap(mix(ground, color, skyCover)), 1.0);
}
`;

export const starVertex = /* glsl */ `
${skyCommon}
attribute float magnitude;
attribute vec3 tint;
uniform float uLimit;
uniform float uPixelRatio;
uniform float uZoom;
uniform float uStarVisibility;
uniform float uSizeBoost;
varying vec3 vColor;
varying float vAlpha;

void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vec3 dir = normalize(world.xyz);
  vColor = tint;
  vAlpha = 0.0;
  gl_Position = projectionMatrix * viewMatrix * world;
  gl_Position.z = gl_Position.w * 0.9999;

  if (dir.y < horizonAt(dir)) {
    gl_PointSize = 0.0;
    return;
  }

  float sky = skyLuminance(skyLookup(dir));
  float airmass = 1.0 / max(dir.y + 0.03, 0.03);
  float magnitudeSeen = magnitude + 0.2 * (airmass - 1.0);
  float limit = uLimit - 8.0 * smoothstep(0.0, 0.5, sky) + 1.2 * uZoom;
  float brightness = pow(10.0, -0.4 * (magnitudeSeen - limit));
  if (brightness < 0.4) {
    gl_PointSize = 0.0;
    return;
  }

  float twinkle = 1.0 + 0.3 * sin(uTime * 3.1 + position.x * 91.0 + position.y * 37.0) * smoothstep(0.5, 0.0, dir.y);
  float cover = 1.0 - cloudDensity(dir);
  float glow = log2(1.0 + brightness);
  vAlpha = clamp(0.1 + 0.13 * glow, 0.0, 1.0) * twinkle * cover * max(uStarVisibility, 0.15);
  gl_PointSize = (2.2 + 1.05 * glow * uSizeBoost) * uPixelRatio;
}
`;

export const starFragment = /* glsl */ `
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 p = gl_PointCoord - 0.5;
  float d = length(p) * 2.0;
  float core = exp(-d * d * 9.0) + 0.35 * exp(-d * d * 2.5);
  float spike = exp(-abs(p.x) * 40.0) * exp(-abs(p.y) * 4.0) + exp(-abs(p.y) * 40.0) * exp(-abs(p.x) * 4.0);
  float a = (core + spike * 0.12 * vAlpha) * vAlpha;
  gl_FragColor = vec4(vColor * a, a);
}
`;

export const lineVertex = /* glsl */ `
${skyCommon}
uniform float uOpacity;
varying float vAlpha;
varying vec3 vDir;
void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vDir = normalize(world.xyz);
  vAlpha = uOpacity * (1.0 - cloudDensity(vDir) * 0.8);
  gl_Position = projectionMatrix * viewMatrix * world;
  gl_Position.z = gl_Position.w * 0.9998;
}
`;

export const lineFragment = /* glsl */ `
${skyCommon}
uniform vec3 uColor;
varying float vAlpha;
varying vec3 vDir;
void main() {
  vec3 dir = normalize(vDir);
  float hills = horizonAt(dir);
  float alpha = vAlpha * smoothstep(hills, hills + 0.03, dir.y);
  gl_FragColor = vec4(uColor * alpha, alpha);
}
`;
