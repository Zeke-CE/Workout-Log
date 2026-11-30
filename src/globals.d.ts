// Globals the page reads from outside its own code.
interface Window {
  /** Set when the page runs inside a Claude artifact host; used for saving files there. */
  claude?: any;
  /** The body-muscles map library, loaded from a CDN by loadMap(). */
  BodyMuscles?: any;
}
declare const BodyMuscles: any;
