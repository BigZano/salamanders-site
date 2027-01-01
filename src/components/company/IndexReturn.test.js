// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import IndexReturn from './IndexReturn.vue'

let observers
const Original = globalThis.IntersectionObserver
class FakeIO {
  constructor(cb) {
    this.cb = cb
    this.disconnected = false
    observers.push(this)
  }
  observe() {}
  disconnect() {
    this.disconnected = true
  }
  report(isIntersecting, top, bottom) {
    if (this.disconnected) return
    this.cb([{ isIntersecting, boundingClientRect: { top, bottom } }])
  }
}

beforeEach(() => {
  observers = []
  globalThis.IntersectionObserver = FakeIO
  document.body.innerHTML = '<nav id="company-index"></nav>'
})
afterEach(() => {
  globalThis.IntersectionObserver = Original
})

const render = () => mount(IndexReturn)
const report = async (...a) => {
  observers[0].report(...a)
  await nextTick()
}

describe('IndexReturn', () => {
  it('renders nothing at first', () => {
    expect(render().find('button').exists()).toBe(false)
  })

  it('shows once the row has scrolled out above the screen', async () => {
    const w = render()
    await report(false, -200, -100)
    expect(w.find('button').exists()).toBe(true)
  })

  it('hides again when the row is back in view', async () => {
    const w = render()
    await report(false, -200, -100)
    await report(true, 0, 80)
    expect(w.find('button').exists()).toBe(false)
  })

  it('stays hidden while the row is still below the fold', async () => {
    const w = render()
    await report(false, 900, 980)
    expect(w.find('button').exists()).toBe(false)
  })

  it('has a label, text and button type', async () => {
    const w = render()
    await report(false, -200, -100)
    const b = w.find('button')
    expect(b.attributes('type')).toBe('button')
    expect(b.attributes('aria-label')).toBe('Back to the company index')
    expect(b.text()).toBe('↑ Index')
  })

  it('emits index on click', async () => {
    const w = render()
    await report(false, -200, -100)
    await w.find('button').trigger('click')
    expect(w.emitted('index')).toHaveLength(1)
  })

  it('stops watching on unmount', () => {
    const w = render()
    w.unmount()
    expect(observers[0].disconnected).toBe(true)
  })

  it('renders nothing and does not throw without IntersectionObserver', () => {
    delete globalThis.IntersectionObserver
    expect(render().find('button').exists()).toBe(false)
  })

  it('renders nothing when the row does not exist', () => {
    document.body.innerHTML = ''
    expect(render().find('button').exists()).toBe(false)
    expect(observers).toHaveLength(0)
  })
})
