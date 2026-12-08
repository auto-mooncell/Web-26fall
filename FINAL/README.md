# Overhead — the real sky, right now

**Final project, Web Development (DM-UY 3193), Fall 2026**

- **Live site:** https://auto-mooncell.github.io/Web-26fall/FINAL/
- **Documentation:** this README, and the site's own [How it works page](https://auto-mooncell.github.io/Web-26fall/FINAL/about.html)
- **Proposal:** [Week 11 final proposal](../Week11/final-proposal.md)

![The Sky view at blue hour over Washington Square](docs/sky-blue-hour.jpg)

## What it is, and who it is for

Overhead draws the real sky for any place and any moment: the colour of the air, golden hour and blue hour,
the stars, planets, the Moon, the Milky Way, live clouds and the International Space Station. Nothing is a
photograph; it is all worked out in the browser.

It is for anyone who wants to catch a sunset, take photos in the right light, or look up and know what they are
seeing. It has three pages:

| Page | What it does |
|---|---|
| [Sky](https://auto-mooncell.github.io/Web-26fall/FINAL/) | A full-screen sky you can drag, zoom and scrub through a whole day. Click any star, planet, the Moon or the space station for details. On a phone, **Look up** turns the phone into a window onto the sky. |
| [Chase the light](https://auto-mooncell.github.io/Web-26fall/FINAL/plan.html) | A map planner. Pick a spot to get the week's golden and blue hours with the forecast cloud at those times, a stargazing score for each night, a sun-path diagram on the map (the sun's arc with hourly marks, sunrise, sunset and moonrise bearings, and the moon's path that night), and the space station's passes. |
| [About](https://auto-mooncell.github.io/Web-26fall/FINAL/about.html) | How the sky is calculated, what the light phases mean, and credits for every library and dataset. |

| | |
|---|---|
| ![Chase the light](docs/chase-the-light.jpg) | ![Night sky with Orion](docs/sky-night.jpg) |

## How to use it

- **Drag** to look around, **scroll** or pinch to zoom, **click** an object for its card.
- **Timeline** at the bottom: drag anywhere on it to change the time. The colours are the light phases of that day.
  **▶** plays the day as a time-lapse, the speed button cycles 1 min/s → 10 min/s → 1 h/s, and **Now** flies
  back to the present.
- **Place** (top left): search any city, use your location, or save places.
- **Layers** (top right): constellations, names, Milky Way, live clouds, and how dark the site is
  (city, suburb, dark site).
- Links from the planner open the Sky view at an exact place and time, for example
  [Tokyo at sunset](https://auto-mooncell.github.io/Web-26fall/FINAL/index.html?lat=35.6895&lon=139.6917&name=Tokyo&tz=Asia/Tokyo&t=2026-12-10T07:20:00Z).

## Process

1. **Proposal.** In Week 11 I proposed extending the midterm. I changed to a new idea once I saw what the last
   weeks of class covered: JSON and APIs, GSAP, Leaflet and Geolocation all fit a sky app better than a photo
   archive. The midterm was about remembering cities; this one is about what is over them.
2. **References.** I studied how Stellarium, the *Night Sky* phone app and PhotoPills present the sky and the
   light, then wrote my own version. For the look I used open design systems rather than inventing one: Radix
   Colors for the colour scales, Phosphor icons, Shoelace components, and Roboto Flex, the typeface of the
   open-source Stellarium Web planetarium.
3. **Data first.** A Python script (kept out of the site) turns the open star catalogue, constellation lines,
   star distances and NASA's Milky Way map into one 200 KB `data/sky.json` and two JPEG textures.
4. **The sky engine.** I wrote the atmosphere, star and line shaders (`js/shaders.js`) and the three.js scene
   around them (`js/sky-renderer.js`), and tested them with a test page that renders a fixed place and time,
   checking every change on screenshots: midday, golden hour, sunset, blue hour, night, clouds and a full moon.
   I checked positions against known facts too: Polaris sits at the observer's latitude, due north.
5. **The interface.** Time controls, labels, picking and cards (`js/sky-page.js`), then the planner
   (`js/plan-page.js`) and the About page.
6. **Testing.** Scripted browser runs click through every control, search for a city, switch the darkness
   setting, scrub the timeline and check the console stays clean, on desktop and phone sizes.

## One piece of code: colouring the sky

The heart of the project is the `scatter` function in [`js/shaders.js`](js/shaders.js). It runs on the graphics
card for every direction in a small sky table (512 × 256), and the screen and the stars read their colour from
that table:

```glsl
for (int i = 0; i < steps; i++) {
  vec3 point = origin + dir * (float(i) + 0.5) * stepLength;
  float height = length(point) - R_PLANET;
  vec3 local = vec3(exp(-height / HEIGHT_RAYLEIGH), exp(-height / HEIGHT_MIE), ozoneDensity(height)) * stepLength;
  depth += local;

  vec2 shadow = raySphere(point, lightDir, R_PLANET);
  if (shadow.x > 0.0 && shadow.x < 1e8) continue;   // this point is in the Earth's shadow

  // ...march towards the sun to find how much light reaches `point`...
  vec3 attenuation = exp(-optical);
  sumRayleigh += local.x * attenuation;
  sumMie += local.y * attenuation;
}
```

It walks along the line of sight in sixteen steps. At each step it asks three questions: how much air is here
(air thins out exponentially with height), is this bit of air in the Earth's shadow, and how much sunlight
survives the trip to it. Blue light is scattered more strongly than red (the `BETA_RAYLEIGH` constants), which
is why the sky is blue at noon; at sunset the sunlight has crossed so much air that its blue is gone before it
arrives, which is why the horizon turns orange. The same function, with the Moon as the light, makes a moonlit
sky. The stars use it too: each star checks how bright the sky behind it is, so the brightest ones come out
first in twilight.

## Issues I ran into

![Three versions of the same sunset](docs/sunset-versions.jpg)

- **The sky went black the moment the sun set.** The shadow test treated "the ray towards the sun misses the
  Earth entirely" the same as "the ray hits the Earth", because a miss returns a very large distance. The fix was
  one condition (`shadow.x < 1e8`), but finding it took the screenshot grid above: the bug only showed up below
  0°, and as a seam in the sky at golden hour.
- **Sunsets came out grey.** A model that scatters light only once is physically right but leaves out the light
  that has already bounced off the sky. I checked this in a small Python copy of the shader, then added an
  ambient multiple-scattering term, tuned so the zenith stays blue and blue hour is really blue (third panel).
- **A function name clashed with three.js.** My GLSL `luminance()` collided with one three.js injects into every
  shader, and the whole sky failed to compile. Renamed to `skyLuminance()`.
- **A backtick in a shader comment** ended the JavaScript template string that holds the shader. Now I only use
  plain quotes in shader comments.
- **The CARTO dark map tiles now need an API key.** I switched to OpenStreetMap's own tiles and darkened them
  with a CSS filter, which also keeps to the course's Leaflet setup.
- **Twilight exposure.** Real twilight is a thousand times darker than day, so either day is blinding or
  twilight is black. An automatic exposure curve follows the sun's altitude, like eyes adapting.
- **Slow on laptops with integrated graphics.** At first the scattering ran for every pixel on screen: about 4.7
  million pixels a frame on a 1.5× display, twice (sun and moon). Moving it into the 512 × 256 table cut a frame
  from 23.6 ms to 6.7 ms on my test GPU with the same picture (largest difference 7 of 255 levels). If frames stay
  slow anyway, the page now lowers its resolution a step at a time.
- **Light cloud never showed up.** I turned the forecast cover into a noise threshold with `1 - cover`, but the
  noise almost never goes above 0.65, so anything under about 30% cloud drew nothing. I measured the noise over the
  whole sky and now pick the threshold from those measurements, so 15% forecast cloud covers about 15% of the sky.
- **A stepped horizon.** The line between sky and ground was a hard cut, so the slightly curved horizon showed
  one-pixel stairs. Blending across one pixel (`fwidth`) made it smooth.
- **Time zones.** The page shows times in the chosen place's own zone (Tokyo time for Tokyo), using the time
  zone from the forecast API and `Intl.DateTimeFormat`, not the visitor's clock.

## What I had to learn

- WebGL and GLSL shaders through three.js: uniforms, attributes, points, blending, and writing a ray-march.
- Enough astronomy to use it correctly: altitude and azimuth, sidereal time, J2000 coordinates, magnitudes and
  colour index, twilight definitions, and how satellites are predicted from orbital elements.
- Working with three live APIs (Open-Meteo, its geocoder, CelesTrak), with caching in `localStorage` and a
  fallback when they fail.
- Device orientation sensors and permissions on iOS and Android.
- Reading open-source licences, and crediting every dataset properly.

## Next steps

- Real multiple scattering in the sky table (as Hillaire does) instead of the ambient stand-in.
- Light pollution from real satellite night-light data instead of a three-way setting.
- More satellites (Starlink trains, Tiangong) and meteor showers.
- A share card: an image of tonight's sky over your saved spot, ready to post.
- An offline mode with a service worker, for dark sites with no signal.

## Files

```
FINAL/
├── index.html          Sky view
├── plan.html           Chase the light (map planner)
├── about.html          How it works and credits
├── css/                base (shared tokens), sky, plan, about
├── js/
│   ├── shaders.js      atmosphere, stars and lines (GLSL)
│   ├── sky-renderer.js three.js scene, exposure, picking helpers
│   ├── astro.js        sun, moon, planets, light phases (Astronomy Engine)
│   ├── iss.js          space station position and passes (satellite.js)
│   ├── place.js        places, saved places, weather, time zones
│   ├── look-up.js      phone orientation → sky direction
│   ├── sky-page.js     the Sky view's controls, labels and cards
│   ├── plan-page.js    the planner
│   └── about-page.js   scroll animation
├── data/sky.json       5,044 stars, 493 star names, 89 constellations
├── img/                Milky Way and Moon textures, renders for the About page
├── vendor/             three.js, Astronomy Engine, satellite.js, GSAP (kept local so the demo never depends on a CDN)
└── docs/               screenshots for this README
```

Credits and licences for every library and dataset are on the [About page](about.html#credits).
