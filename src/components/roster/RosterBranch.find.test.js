// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import fixture from '../../data/roster.fixture.json'
import { buildRosterView } from '../../lib/rosterView'
import RosterBranch from './RosterBranch.vue'

// Find-in-page in closed bars. Where the browser supports hidden="until-found" (it has `onbeforematch`), a
// closed body carries it so find-in-page can reach the names in it, and a match opens the bar through the
// page's own state. jsdom lists `onbeforematch` too (it knows the event, not the attribute value), so each
// block sets the prototype to the case it tests and puts jsdom's own back after.
const own = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'onbeforematch')
const support = (on) => {
  if (on) Object.defineProperty(HTMLElement.prototype, 'onbeforematch', own ?? { value: null, configurable: true, writable: true })
  else delete HTMLElement.prototype.onbeforematch
}
const restore = () => (own ? Object.defineProperty(HTMLElement.prototype, 'onbeforematch', own) : delete HTMLElement.prototype.onbeforematch)
const view = buildRosterView(fixture.roster)
const branch = (key) => view.branches.find((b) => b.key === key)
const render = (props = {}) => mount(RosterBranch, { props: { branch: branch('company-3'), open: false, variant: 'embedded', ...props } })
const body = (w) => w.find('.rs-body')
const endCollapse = (w) =>
  body(w).element.dispatchEvent(Object.assign(new Event('transitionend', { bubbles: true }), { propertyName: 'grid-template-rows' }))

describe('RosterBranch find-in-page: supported', () => {
  beforeEach(() => support(true))
  afterEach(() => {
    restore()
    vi.useRealTimers()
  })

  it('a closed body is hidden until found, and not inert (inert text is not findable)', () => {
    const w = render()
    expect(body(w).attributes('hidden')).toBe('until-found')
    expect(body(w).attributes('inert')).toBeUndefined()
    expect(body(w).classes()).toContain('rs-findable')
  })

  it('an open body has neither attribute', () => {
    const w = render({ open: true })
    expect(body(w).attributes('hidden')).toBeUndefined()
    expect(body(w).attributes('inert')).toBeUndefined()
  })

  it('opening drops the attribute at once', async () => {
    const w = render()
    await w.setProps({ open: true })
    expect(body(w).attributes('hidden')).toBeUndefined()
  })

  it('closing keeps the body painted, and inert, until the collapse ends; then it is hidden until found', async () => {
    const w = render({ open: true })
    await w.setProps({ open: false })
    expect(body(w).attributes('hidden')).toBeUndefined()
    expect(body(w).attributes('inert')).toBe('')
    endCollapse(w)
    await w.vm.$nextTick()
    expect(body(w).attributes('hidden')).toBe('until-found')
    expect(body(w).attributes('inert')).toBeUndefined()
  })

  it('ignores the end of some other transition inside the body', async () => {
    const w = render({ open: true })
    await w.setProps({ open: false })
    body(w).element.dispatchEvent(Object.assign(new Event('transitionend', { bubbles: true }), { propertyName: 'color' }))
    await w.vm.$nextTick()
    expect(body(w).attributes('hidden')).toBeUndefined()
  })

  it('hides anyway if the collapse never reports its end', async () => {
    vi.useFakeTimers()
    const w = render({ open: true })
    await w.setProps({ open: false })
    vi.advanceTimersByTime(1000)
    await w.vm.$nextTick()
    expect(body(w).attributes('hidden')).toBe('until-found')
  })

  it('a close with no animation to wait for (Collapse all, reduced motion) is hidden until found at once', async () => {
    const style = vi.spyOn(window, 'getComputedStyle').mockReturnValue({ transitionDuration: '0s, 0.01ms' })
    const w = render({ open: true })
    await w.setProps({ open: false })
    await w.vm.$nextTick()
    expect(body(w).attributes('hidden')).toBe('until-found')
    expect(body(w).attributes('inert')).toBeUndefined()
    style.mockRestore()
  })

  it('a close that animates over any one of its durations is waited for', async () => {
    const style = vi.spyOn(window, 'getComputedStyle').mockReturnValue({ transitionDuration: '0s, 0.24s' })
    const w = render({ open: true })
    await w.setProps({ open: false })
    await w.vm.$nextTick()
    expect(body(w).attributes('hidden')).toBeUndefined()
    endCollapse(w)
    await w.vm.$nextTick()
    expect(body(w).attributes('hidden')).toBe('until-found')
    style.mockRestore()
  })

  it('reopened mid-collapse, it stays open when the old collapse would have ended', async () => {
    vi.useFakeTimers()
    const w = render({ open: true })
    await w.setProps({ open: false })
    await w.setProps({ open: true })
    endCollapse(w)
    vi.advanceTimersByTime(1000)
    await w.vm.$nextTick()
    expect(body(w).attributes('hidden')).toBeUndefined()
    expect(body(w).attributes('inert')).toBeUndefined()
  })

  it('a match in a closed body asks the page to open the bar, and the attribute goes as the browser removes it', async () => {
    const w = render()
    body(w).element.dispatchEvent(new Event('beforematch'))
    expect(w.emitted('toggle')).toHaveLength(1)
    body(w).element.removeAttribute('hidden') // what the browser does after beforematch
    await w.setProps({ open: true })
    expect(body(w).attributes('hidden')).toBeUndefined()
    expect(w.find('button').attributes('aria-expanded')).toBe('true')
    // closed and reopened later, it behaves as any other close
    await w.setProps({ open: false })
    endCollapse(w)
    await w.vm.$nextTick()
    expect(body(w).attributes('hidden')).toBe('until-found')
    await w.setProps({ open: true })
    expect(body(w).attributes('hidden')).toBeUndefined()
  })

  it('a revealed bar snaps open, so the browser scrolls to where the match really is', async () => {
    const w = render()
    body(w).element.dispatchEvent(new Event('beforematch'))
    await w.setProps({ open: true })
    expect(w.find('article').classes()).toContain('rs-snap')
  })

  it('if the page does not open the bar, it is hidden until found again', async () => {
    vi.useFakeTimers()
    const w = render()
    body(w).element.dispatchEvent(new Event('beforematch'))
    await w.vm.$nextTick() // the microtasks after the event, before the browser goes on
    body(w).element.removeAttribute('hidden')
    vi.advanceTimersByTime(1000)
    await w.vm.$nextTick()
    expect(body(w).attributes('hidden')).toBe('until-found')
  })

  it('leaves the bar button alone', () => {
    const button = render().find('button')
    expect(button.attributes('aria-expanded')).toBe('false')
    expect(button.attributes('aria-controls')).toBe('rs-body-company-3')
  })
})

describe('RosterBranch find-in-page: not supported', () => {
  beforeEach(() => support(false))
  afterEach(restore)

  it('renders the closed body as before: inert, no hidden, no findable class', () => {
    const w = render()
    expect(body(w).attributes('inert')).toBe('')
    expect(body(w).attributes('hidden')).toBeUndefined()
    expect(body(w).classes()).not.toContain('rs-findable')
  })

  it('never sets the attribute through a close', async () => {
    const w = render({ open: true })
    await w.setProps({ open: false })
    endCollapse(w)
    await w.vm.$nextTick()
    expect(body(w).attributes('hidden')).toBeUndefined()
    expect(body(w).attributes('inert')).toBe('')
  })
})
