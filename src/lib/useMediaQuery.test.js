// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { defineComponent, h } from 'vue'
import { mount } from '@vue/test-utils'
import { useMediaQuery } from './useMediaQuery'

// jsdom has no matchMedia. This stands in for it: it answers with whatever `state.matches` is, records the
// listeners added to it, and `state.fire(matches)` is the browser telling them the answer changed.
const original = window.matchMedia
let state
beforeEach(() => {
  state = {
    matches: false,
    listeners: new Set(),
    fire(matches) {
      state.matches = matches
      for (const listener of [...state.listeners]) listener({ matches })
    },
  }
  window.matchMedia = vi.fn((query) => ({
    media: query,
    get matches() {
      return state.matches
    },
    addEventListener: (type, listener) => type === 'change' && state.listeners.add(listener),
    removeEventListener: (type, listener) => type === 'change' && state.listeners.delete(listener),
  }))
})
afterEach(() => {
  window.matchMedia = original
})

// The composable lives in a component's setup, as it does in the page; `seen` is the ref it hands back.
function mountWith(query) {
  let seen
  const w = mount(
    defineComponent({
      setup() {
        seen = useMediaQuery(query)
        return () => h('p', String(seen.value))
      },
    }),
  )
  return { w, seen }
}

describe('useMediaQuery', () => {
  it('starts as whatever the query matches now', () => {
    state.matches = true
    const yes = mountWith('(max-width: 600px)')
    expect(yes.seen.value).toBe(true)
    expect(window.matchMedia).toHaveBeenCalledWith('(max-width: 600px)')

    state.matches = false
    expect(mountWith('(max-width: 600px)').seen.value).toBe(false)
  })

  it('flips when the browser says the answer changed, and the component shows it', async () => {
    const { w, seen } = mountWith('(max-width: 600px)')
    expect(seen.value).toBe(false)

    state.fire(true)
    expect(seen.value).toBe(true)
    await w.vm.$nextTick()
    expect(w.text()).toBe('true')

    state.fire(false)
    expect(seen.value).toBe(false)
  })

  it('stops listening when the component goes', () => {
    const { w, seen } = mountWith('(max-width: 600px)')
    expect(state.listeners.size).toBe(1)

    w.unmount()
    expect(state.listeners.size).toBe(0)

    state.fire(true)
    expect(seen.value).toBe(false) // nothing was listening, so nothing changed
  })

  it('is false, and does not throw, where matchMedia does not exist', () => {
    window.matchMedia = undefined
    let mounted
    expect(() => (mounted = mountWith('(max-width: 600px)'))).not.toThrow()
    expect(mounted.seen.value).toBe(false)
    expect(() => mounted.w.unmount()).not.toThrow()
  })

  it('works outside a component too, where there is nothing to end it, without a Vue warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    state.matches = true
    expect(useMediaQuery('(max-width: 600px)').value).toBe(true)
    expect(state.listeners.size).toBe(1)
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })
})
