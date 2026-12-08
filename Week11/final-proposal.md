# Final Project Proposal: City, Remembered 2.0

**Option:** continue with my midterm idea.

**Midterm site:** [City, Remembered](https://auto-mooncell.github.io/Web-26fall/Midterm/)
— a photo archive of New York, Tokyo, Paris and Shanghai: home, city album,
one page per city, four photo stories and a contact form.

The midterm is static HTML and CSS with a small slideshow script. For the final
I want the city pages to come from data, to know where the visitor is, and to
remember what they liked. The site will be rebuilt in a new `FINAL/` folder so
the midterm stays as it was handed in.

## To-do list

### Data and pages

- [ ] Move every city, photo, caption and credit into `data/cities.json` and
      build the album and city pages with `fetch()` and one render function,
      instead of four hand-copied HTML files.
- [ ] One `city.html?c=tokyo` template replaces the four city pages; a missing
      or wrong `c` shows a friendly "city not found" state.
- [ ] Finish the story pages so all four cities have a full photo story.
- [ ] Bring the Random City Walk (Weeks 9–10) into the site as a "Plan a walk"
      page that uses the same city data.

### New JavaScript features

- [ ] **Live city panel**: local time and current weather for each city from
      the free Open-Meteo API (no key), with a loading and an error state.
- [ ] **Map page**: Leaflet map with a marker for every photo location;
      with the visitor's permission, Geolocation draws their position and says
      how far each city is from them.
- [ ] **Saved photos**: a heart on every photo saves it to `localStorage`;
      a "Saved" drawer lists them and survives reloads; a clear button empties it.
- [ ] **Theme toggle**: light / night mode with `classList`, remembered in
      `localStorage`.
- [ ] Contact form working through FormSpree, with inline validation messages.

### External framework: GSAP

- [ ] GSAP + ScrollTrigger for the scroll story: photos pin and crossfade as
      the captions scroll past; the ambilight glow from the midterm follows
      the active photo.
- [ ] All motion turned off under `prefers-reduced-motion`.

### Bootstrap (customised, not default)

| Component | Where | Customisation |
|---|---|---|
| Grid | album and map layouts | my own gutters and breakpoints |
| Navbar + collapse | every page | midterm typography, no Bootstrap blue |
| Modal | photo lightbox with caption and credit | dark paper colours, custom close button |
| Offcanvas | "Saved" drawer | slides from the right, my card style |
| Toast | "Saved / removed" feedback | small ink-on-paper toast |

Bootstrap's colours and fonts are overridden through its CSS variables
(`--bs-body-font-family`, `--bs-primary`, …) and my own stylesheet loaded after
it, so the site keeps the midterm look (Cormorant Garamond headings, Manrope body
text, ink, paper and the per-city accent colours).

## Schedule

| Week | Goal |
|---|---|
| 12 | JSON data file, city template, Bootstrap set up and restyled |
| 13 | fetch + weather panel, saved photos, theme toggle |
| 14 | Map page with Geolocation, GSAP scroll story |
| 15 | Walk planner page, polish, accessibility pass, README and presentation |

## Risks

- Open-Meteo or the map tiles could be down during the demo → show cached
  text and the error state instead of a blank box.
- Bootstrap could take over the look → load my CSS last and check every page
  against the midterm screenshots.
