import { getCurrentScope, onScopeDispose, ref } from 'vue'

/**
 * Whether a CSS media query matches right now, kept up to date as it changes (a phone turned on its side, a window
 * resized). The listener goes when the component that asked does. Where the browser has no matchMedia (a test
 * environment, an old engine) the answer is false and nothing is listened to.
 */
export function useMediaQuery(query) {
  const matches = ref(false)
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return matches

  const list = window.matchMedia(query)
  matches.value = list.matches === true
  const onChange = (event) => {
    matches.value = event.matches === true
  }
  list.addEventListener('change', onChange)
  // Outside a component or an effect scope there is nothing to end it, and onScopeDispose would warn about that.
  if (getCurrentScope()) onScopeDispose(() => list.removeEventListener('change', onChange))
  return matches
}
