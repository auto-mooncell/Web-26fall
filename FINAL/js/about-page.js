// Fade each section in as it scrolls into view, unless the reader asked for less motion.
const gsap = window.gsap
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

if (!reduceMotion) {
  gsap.registerPlugin(window.ScrollTrigger)

  gsap.utils.toArray('.reveal').forEach((element) => {
    gsap.from(element, {
      opacity: 0,
      y: 28,
      duration: 0.9,
      ease: 'power3.out',
      scrollTrigger: { trigger: element, start: 'top 88%' },
    })
  })

  gsap.utils.toArray('.moment img').forEach((image) => {
    gsap.fromTo(
      image,
      { scale: 1.12 },
      { scale: 1, ease: 'none', scrollTrigger: { trigger: image, start: 'top bottom', end: 'bottom top', scrub: true } },
    )
  })
}
