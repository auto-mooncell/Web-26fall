// "Look up" mode: turn the phone's orientation sensors into a camera
// direction in the sky's world frame (+x east, +y up, -z north).

import * as THREE from '../vendor/three.module.js'

const DEG = Math.PI / 180
const tiltBack = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5))
const zAxis = new THREE.Vector3(0, 0, 1)

export function canLookUp() {
  return 'DeviceOrientationEvent' in window && matchMedia('(pointer: coarse)').matches
}

export class LookUp {
  constructor(onChange) {
    this.onChange = onChange
    this.quaternion = new THREE.Quaternion()
    this.smoothed = null
    this.heading = 0
    this.handle = this.handle.bind(this)
    this.eventName = 'ondeviceorientationabsolute' in window ? 'deviceorientationabsolute' : 'deviceorientation'
  }

  async start() {
    if (typeof DeviceOrientationEvent.requestPermission === 'function') {
      const answer = await DeviceOrientationEvent.requestPermission()
      if (answer !== 'granted') throw new Error('Motion access was not allowed.')
    }
    window.addEventListener(this.eventName, this.handle)
  }

  stop() {
    window.removeEventListener(this.eventName, this.handle)
    this.smoothed = null
  }

  handle(event) {
    if (event.alpha === null) return
    // iOS gives a true compass heading separately; elsewhere the absolute
    // event's alpha is already measured from north
    const alpha = typeof event.webkitCompassHeading === 'number' ? 360 - event.webkitCompassHeading : event.alpha
    const screenAngle = (screen.orientation && screen.orientation.angle) || 0

    const euler = new THREE.Euler(event.beta * DEG, alpha * DEG, -event.gamma * DEG, 'YXZ')
    const target = new THREE.Quaternion().setFromEuler(euler)
    target.multiply(tiltBack)
    target.multiply(new THREE.Quaternion().setFromAxisAngle(zAxis, -screenAngle * DEG))

    if (!this.smoothed) {
      this.smoothed = target.clone()
    } else {
      this.smoothed.slerp(target, 0.25)
    }
    this.quaternion.copy(this.smoothed)
    this.heading = typeof event.webkitCompassHeading === 'number' ? event.webkitCompassHeading : (360 - event.alpha) % 360
    this.onChange(this.quaternion)
  }
}
