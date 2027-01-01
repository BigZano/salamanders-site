// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
vi.mock('../stores/auth', () => ({ useAuth: () => ({ token: null, member: null, signedIn: false, signIn: vi.fn() }) }))
vi.mock('../lib/rosterApi', async () => (await import('../test-utils/rosterKit')).rosterApiModule)
import { api } from '../test-utils/rosterKit'
import Companies from './Companies.vue'

const Original = globalThis.IntersectionObserver
const scrollIntoView = Element.prototype.scrollIntoView
let observers
beforeEach(() => {
  setActivePinia(createPinia())
  api.reset()
  api.on('public').fail('no roster here')
  observers = []
  globalThis.IntersectionObserver = class {
    constructor(cb) {
      this.cb = cb
      observers.push(this)
    }
    observe() {}
    disconnect() {}
  }
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(() => {
  globalThis.IntersectionObserver = Original
  Element.prototype.scrollIntoView = scrollIntoView
})

describe('Companies back-to-index button', () => {
  it('returns focus to the chip row', async () => {
    const w = mount(Companies, { attachTo: document.body })
    expect(w.find('.index-return').exists()).toBe(false)
    observers.forEach((o) => o.cb([{ isIntersecting: false, boundingClientRect: { top: -300, bottom: -200 } }]))
    await nextTick()
    await w.find('.index-return').trigger('click')
    expect(document.activeElement).toBe(document.getElementById('company-index'))
    w.unmount()
  })
})
