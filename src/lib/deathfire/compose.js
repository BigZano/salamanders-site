// What to build for a window and a page: which scene, and how a frame of it is to be drawn there.
//
// One scene serves every page. The home page shows it as it stands: the peak on the left, clear of the title. Every
// other page shows the same scene mirrored (the mountain on the right, clear of the page's header) and quiet (no
// live far volcanoes behind small text). Mirror and quiet are asked for with each frame, so a change of page builds
// nothing. Phones have one composition for every page, never mirrored: the mountain under the home page's hero text.
import { LOOK } from './look.js'

/** At or under this width a window gets the phone's drawing. It is the site's own breakpoint. */
export const PHONE_MAX = 768
/** Where the home page's lower hero button ends on a phone, as a share of the window's height (352 of 844). */
const HERO_TEXT = 0.417

// The desktop's peak stands 14% across. The home page's title is centred and as wide as its type (HeroForge.vue:
// clamp(2.5rem, 12.5vw, 9.5rem); the word is about 6.33 of those wide), and the river comes down about 0.11 of the
// window's height right of the peak where it passes the title. Under about 1600 px wide that put the river under the
// title's first letter. There the mountain steps left until the river clears the letter. On a narrow window (1024 to
// 1280) that takes the crown's left spire off the window's edge (Bret, 2026-11-17: cut the spire, keep the river
// whole); the peak itself stays a little way in (0.04 of the window's height).
const FACE = 0.14
const TITLE_EM = 6.33
const TITLE_MAX = 152
const RIVER_REACH = 0.11
const CROWN_REACH = 0.04
const MARGIN = 16

// A phone stands the mountain under the hero's text, so on a short phone (360 x 600, where the tagline takes two
// lines) there is little room under the buttons: the mountain came out low, and the lake's band of ground, an eighth
// of the window, took a third of what room there was. Where there is less room than 300 px (an iPhone SE has 317), the
// scene is built taller than the window, by as much as is wanted up to most of the ground: the mountain stands taller
// and the ground runs off the window's foot, with a strip of the lake still showing.
const ROOM = 300
const LAKE_SHOWS = 24
const groundOf = (h) => Math.round(Math.max(56, h * 0.125)) // the scene's band of ground (scene.js: groundH)

/** How tall a phone's scene is built, for a window `h` tall whose hero text ends `text` px down. */
function phoneHeight(h, text) {
  const want = ROOM - (h - text)
  if (want <= 0) return h
  // (a taller scene has a taller band of ground: settle it in a few passes)
  let tall = h
  for (let i = 0; i < 3; i++) tall = h + Math.max(0, Math.min(want, groundOf(tall) - LAKE_SHOWS))
  return tall
}

/** How far across a desktop's peak stands, as a share of the window's width. */
export function faceFor(w, h) {
  const titleLeft = (w - TITLE_EM * Math.min(TITLE_MAX, 0.125 * w)) / 2
  const clear = titleLeft - RIVER_REACH * h - MARGIN
  const crownIn = CROWN_REACH * h + MARGIN / 2
  return Math.round(Math.min(FACE, Math.max(crownIn, clear) / w) * 10000) / 10000
}

/**
 * `w`, `h`, `dpr`: the window. `path`: the page. `shows`: false where no mountain is drawn at all (Deathwatch).
 * `hero`: on a phone, where the home page's hero text ends (`{ text }`, px from the top of the page), when it has
 * been measured.
 *
 * Returns null when nothing is to be drawn. Otherwise:
 *   key      changes exactly when the scene must be built again
 *   kind     'desktop' or 'phone': which baked mountain it needs
 *   h        how tall to build the scene: the window's height, or on a short phone more (drawn from the top, so
 *            its foot runs off the window)
 *   options  what to build the scene with
 *   mirror, quiet  how each frame is to be drawn on this page
 */
export function compose({ w, h, dpr, path, shows = true, hero = null }) {
  if (!shows || !Number.isFinite(w) || !Number.isFinite(h) || w < 2 || h < 2) return null
  const home = path === '/'
  const kind = w > PHONE_MAX ? 'desktop' : 'phone'
  const options = { dpr, phoneMax: PHONE_MAX, flip: true, tune: LOOK }
  let edge = ''
  let tall = h
  if (kind === 'desktop') {
    options.faceX = faceFor(w, h)
  } else {
    // (a page with no hero text keeps the home page's mountain: the same place and size on every page)
    options.textBottom = hero && Number.isFinite(hero.text) ? hero.text : Math.round(HERO_TEXT * h)
    edge = String(Math.round(options.textBottom))
    tall = phoneHeight(h, options.textBottom)
  }
  return {
    key: [kind, w, h, dpr, edge].join('|'),
    kind,
    h: tall,
    options,
    mirror: kind === 'desktop' && !home,
    quiet: !home,
  }
}
