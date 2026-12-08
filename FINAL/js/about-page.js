// Fade each block in as it scrolls into view, unless the reader asked for less motion.
const gsap = window.gsap
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

if (!reduceMotion) {
  gsap.registerPlugin(window.ScrollTrigger)
  gsap.utils.toArray('.reveal').forEach((element) => {
    gsap.from(element, {
      opacity: 0,
      y: 24,
      duration: 0.7,
      ease: 'power3.out',
      scrollTrigger: { trigger: element, start: 'top 90%' },
    })
  })
}
