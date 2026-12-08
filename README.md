# Web Development Coursework

This repository contains my coursework for the Fall 2026 web development class.

## Assignments

### Week 1: Markdown Recipe

- [Chocolate Brownies recipe](Week01/recipe.md)
- Practiced headings, bold and italic text, links, and lists.

### Week 2: HTML Recipe Page

- [Chocolate Brownies HTML page](Week02/index.html)
- Practiced HTML structure, headings, paragraphs, images, alt text, unordered lists, and ordered lists.
- Image: [brownie photo](Week02/img/images.jpg)

### Week 3: Information Architecture and CSS

- [Food52 site map analysis](Week03/site-map.md)
- [Recipe page wireframe notes](Week03/wireframe.md)
- [Semantic HTML recipe page](Week03/index.html)
- [CSS stylesheet](Week03/styles.css)

The Week 3 recipe page uses semantic elements including `header`, `nav`,
`main`, `article`, `figure`, `section`, `aside`, and `footer`.

### Week 5: Midterm Proposal

- [Weekend Oven proposal package](Week05/README.md)
- [Project concept and technical plan](Week05/proposal.md)
- [Five-page sitemap](Week05/site-map.md)
- [Desktop and mobile wireframes](Week05/wireframe.md)
- [Five-minute presentation outline](Week05/presentation.md)

The baking proposal below is an earlier study based on the brownie assignment.

The active proposal is now [City, Remembered](Week05/city-memory/README.md).
The site built from it is in [Midterm/](Midterm/README.md).

## Midterm: City, Remembered

- Live site (GitHub Pages): https://auto-mooncell.github.io/Web-26fall/Midterm/
- [Home](Midterm/index.html)
- [City Album](Midterm/atlas.html): [New York](Midterm/new-york.html), [Tokyo](Midterm/tokyo.html), [Paris](Midterm/paris.html), [Shanghai](Midterm/shanghai.html)
- [Photo Stories](Midterm/story.html): [New York](Midterm/story-new-york.html), [Tokyo](Midterm/story-tokyo.html), [Paris](Midterm/story-paris.html), [Shanghai](Midterm/story-shanghai.html)
- [Project README](Midterm/README.md)

The site is a photo archive of New York, Tokyo, Paris, and Shanghai: a home
page, an album page with landmark-icon city tiles, one page per city (all from
the same template, each showing the city's bright side and what is behind it),
and four photo stories. It uses thirty-two credited photographs, responsive layouts,
a small JavaScript slideshow, and a FormSpree contact form.

## Previous midterm study: Weekend Oven

- [Homepage](Midterm-WeekendOven/index.html)
- [Chocolate brownie recipe](Midterm-WeekendOven/recipe.html)
- [About, kitchen notes, and image credits](Midterm-WeekendOven/about.html)
- [Project documentation](Midterm-WeekendOven/README.md)

The working first version has three linked pages, shared CSS, local photographs,
and mobile layouts. It develops the Week 5 proposal with a smaller scope.

## Week 9: Random City Walk

- [Random City Walk](Week09/random-walk/index.html) ·
  [live](https://auto-mooncell.github.io/Web-26fall/Week09/random-walk/)
- [Notes and requirement checklist](Week09/random-walk/README.md)

The Thursday show-page generator, rebuilt around the midterm's four cities.
Every reload picks a city, the weather, a group and a route, then works out the
distance, time and spend with arrays, `Math.random()`, a `for` loop, `%`,
booleans, `if / else if / else`, ternaries and template literals.

## Week 10: Random City Walk, interactive

- [Random City Walk with controls](Week10/random-walk/index.html) ·
  [live](https://auto-mooncell.github.io/Web-26fall/Week10/random-walk/)

The Week 9 page now responds to clicks. State sits at the top in `let`
variables and one `render()` function draws the whole page from it. People and
stops steppers stop at their limits and disable their buttons, the budget box
updates the page on every keystroke, "New walk" rolls a new route and "Start
over" puts everything back, including the input's value.

## Week 11: Geolocation and final proposal

- [My location map](Week11/my-map.html) ·
  [live](https://auto-mooncell.github.io/Web-26fall/Week11/my-map.html)
- [Final project proposal: Overhead](Week11/final-proposal.md)

The map asks for the visitor's location and shows it on a Leaflet map with
OpenStreetMap tiles, a marker whose popup gives the coordinates, and a circle
for the reading's accuracy. If permission is denied, the error is shown on the
page instead.

## Week 12: JavaScript objects

- [Random City Walk with objects](Week12/random-walk/index.html) ·
  [live](https://auto-mooncell.github.io/Web-26fall/Week12/random-walk/)
- [Try It exercises](Week12/try-it.html) (results are in the console)

The loose variables are replaced by an array of seven hand-written walk
objects, each with its own route, photo and details. "Another walk" picks one
whole walk, `render()` reads from it and calls its `walkingMinutes()` and
`describe()` methods, and the "About this walk" table is built by looping over
`Object.keys`. The chosen walk is saved to `localStorage` and comes back after a
reload; the comment at the top of the script explains why its methods had to be
put back with `makeWalk()`. A night mode toggles a class on `body`.

## Final: Overhead

- Live site (GitHub Pages): https://auto-mooncell.github.io/Web-26fall/FINAL/
- [Project README and documentation](FINAL/README.md)
- [Sky](FINAL/index.html) · [Chase the light](FINAL/plan.html) · [About](FINAL/about.html)

The real sky for any place and moment, drawn in the browser: the colour of the
air from a light-scattering shader, golden and blue hour, 5,044 stars, the
planets, the Moon, the Milky Way, live clouds and the space station. A map
planner shows the week's best light and dark skies for any spot, and on a phone
"Look up" points the sky where the phone points.

## Course Materials

The class notes and starter files come from the instructor's course repository:

- [WebDevF26 course repository](https://github.com/Kadee80/WebDevF26)

Course materials are kept for reference. My assignments are stored in the
weekly folders above.
