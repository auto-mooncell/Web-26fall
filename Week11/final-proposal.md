# Final Project Proposal: Overhead

**Option:** all new website idea.

> Updated 8 December. My first proposal was to continue the midterm (City, Remembered). I changed to a new idea
> because the last weeks of class (JSON and APIs, GSAP, Leaflet, Geolocation) fit it much better. The original
> to-do list is in this file's git history.

## The idea

**Overhead** shows the real sky for any place and any moment, and helps you plan around it:

- **Sky:** a full-screen, real-time sky. Daylight, golden hour, blue hour and night, with the stars, planets,
  Moon, Milky Way and live clouds where they really are. Scrub through the day on a timeline.
- **Chase the light:** a map planner for photographers and stargazers. Golden and blue hour times with the
  forecast cloud, a stargazing score for each night, and when the space station flies over.
- **Look up:** on a phone, point it at the sky to see what you are looking at.

The main feature is creative JavaScript: the sky colours are calculated from how sunlight scatters in the air,
in a shader I write myself.

## To-do list

- [ ] Build star, constellation and Milky Way data from open catalogues into one JSON file
- [ ] Write the atmosphere shader (Rayleigh and Mie scattering, ozone, Earth's shadow) with three.js
- [ ] Draw the stars with real colours and brightness, fading in as the sky darkens
- [ ] Sun, Moon and planet positions with Astronomy Engine; Moon phase
- [ ] Timeline coloured by the light phases, with play and "Now"
- [ ] Click any object for a card (distance, light travel time)
- [ ] Place search and live clouds from Open-Meteo (`fetch`, JSON)
- [ ] Saved places in `localStorage`
- [ ] Planner page with a Leaflet map, sunrise and sunset direction lines, weekly overview
- [ ] Space station passes with satellite.js
- [ ] Phone "Look up" mode with the orientation sensors and Geolocation
- [ ] GSAP for interface motion, ScrollTrigger on the About page, reduced motion respected
- [ ] About page with how it works and full credits; README documentation

## Components and libraries

| Use | Choice |
|---|---|
| 3D drawing | three.js (external framework) |
| Astronomy | Astronomy Engine, satellite.js |
| Map | Leaflet + OpenStreetMap |
| Motion | GSAP + ScrollTrigger |
| UI components | Shoelace (switches, dialog, dropdown, inputs), restyled to my palette |
| Icons | Phosphor |

No Bootstrap: Shoelace's web components are themed with CSS variables, so the look stays my own.

## Colour palette

Night-first and dark, from Radix Colors' dark scales, with three accents that match the light phases.

| Role | Colour |
|---|---|
| Background | `#111113` slate 1 |
| Panels | `#18191b` / `#212225` |
| Text | `#edeef0` slate 12, `#b0b4ba` slate 11 |
| Golden hour | `#ffc53d` amber 9 |
| Sunset | `#f76b15` orange 9 |
| Blue hour | `#5b5bd6` iris 9, `#b1a9ff` iris 11 |
| Live / space station | `#1fd8a4` jade, `#7ce2fe` sky |

Type: **Instrument Serif** for headlines (the italic for the phase names), **Geist** for text, **Geist Mono**
for times and numbers.

## Inspiration

- [Night Sky](https://apps.apple.com/cn/app/%E6%98%9F%E7%A9%BA-%E8%AE%A9%E6%82%A8%E4%B8%8D%E5%86%8D%E8%BF%B7%E5%A4%B1/id475772902) — hold the phone up to identify the sky
- [Stellarium Web](https://stellarium-web.org) — a planetarium in the browser
- [PhotoPills](https://www.photopills.com) — planning photos around the sun and moon
- Apple Weather — glass cards over a live background
- [Linear](https://linear.app) and [Vercel](https://vercel.com) — dark, quiet interfaces with serif/sans pairing
