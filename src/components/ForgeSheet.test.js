// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount } from '@vue/test-utils'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ForgeSheet from './ForgeSheet.vue'

// jsdom has no modal <dialog>, pointer events, pointer capture or matchMedia: the pieces of the browser the sheet
// leans on are stood in for here, as DeathwatchNavSheet.test.js does, and the sheet's own behaviour is what is tested.
let reduced
let clock
beforeEach(() => {
  reduced = false
  clock = 0
  HTMLDialogElement.prototype.showModal = vi.fn(function () {
    this.setAttribute('open', '')
  })
  HTMLDialogElement.prototype.close = vi.fn(function () {
    this.removeAttribute('open')
    this.dispatchEvent(new Event('close'))
  })
  window.matchMedia = vi.fn((query) => ({ matches: query.includes('prefers-reduced-motion') && reduced }))
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }) // only the sheet's safety timer; the clock above is ours
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

function mountSheet({ open = true, label = 'Entry 42' } = {}) {
  const updates = []
  const w = mount(ForgeSheet, {
    props: {
      modelValue: open,
      label,
      'onUpdate:modelValue': (v) => {
        updates.push(v)
        w.setProps({ modelValue: v })
      },
    },
    slots: { default: '<button class="inner" type="button">inner</button>' },
    attachTo: document.body,
  })
  const dialog = w.find('dialog').element
  dialog.getBoundingClientRect = () => ({ height: 400, width: 390, top: 0, left: 0, right: 390, bottom: 400 })
  return { w, updates, dialog }
}
const pointer = (el, type, { id = 1, y = 0 } = {}) => {
  const e = new Event(type, { bubbles: true, cancelable: true })
  Object.defineProperties(e, { pointerId: { value: id }, clientY: { value: y } })
  el.dispatchEvent(e)
  return e
}
// What a pointer's click is (it has a count: detail 1) against a keyboard's (detail 0, as an Enter on a button gives).
const click = (el, detail) => el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail }))
const slideEnd = (dialog, propertyName = 'transform') => {
  const e = new Event('transitionend', { bubbles: true })
  Object.defineProperty(e, 'propertyName', { value: propertyName })
  dialog.dispatchEvent(e)
}

describe('ForgeSheet: opening', () => {
  it('is a dialog named by its label, holding the slot, and closed until it is opened', () => {
    const { w, dialog } = mountSheet({ open: false, label: 'Entry 7' })
    expect(dialog.classList.contains('forge-sheet')).toBe(true)
    expect(dialog.getAttribute('aria-label')).toBe('Entry 7')
    expect(w.find('dialog .inner').exists()).toBe(true)
    expect(HTMLDialogElement.prototype.showModal).not.toHaveBeenCalled()
    expect(dialog.hasAttribute('open')).toBe(false)
  })

  it('opens as a modal dialog when it is mounted open, once, and the dialog carries its label', () => {
    const { dialog } = mountSheet({ open: true, label: 'Entry 42' })
    expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalledTimes(1)
    expect(dialog.hasAttribute('open')).toBe(true)
    expect(dialog.getAttribute('aria-label')).toBe('Entry 42')
  })

  it('opens as a modal dialog when it is opened later', async () => {
    const { w, dialog } = mountSheet({ open: false })
    await w.setProps({ modelValue: true })
    expect(HTMLDialogElement.prototype.showModal).toHaveBeenCalledTimes(1)
    expect(dialog.hasAttribute('open')).toBe(true)
  })

  it('has a handle that is a button named Close', () => {
    const { w } = mountSheet()
    const handle = w.find('button.forge-sheet-handle')
    expect(handle.exists()).toBe(true)
    expect(handle.attributes('aria-label')).toBe('Close')
    expect(handle.attributes('type')).toBe('button')
  })
})

describe('ForgeSheet: asking to close', () => {
  it('turns Escape into a request to close, so it slides out like any other close', () => {
    const { dialog, updates } = mountSheet()
    const e = new Event('cancel', { cancelable: true })
    dialog.dispatchEvent(e)
    expect(e.defaultPrevented).toBe(true) // the browser's own instant close is not used
    expect(updates).toEqual([false])
  })

  it('closes on a click on the backdrop, and not on a click inside', () => {
    const inside = mountSheet()
    inside.w.find('.inner').element.click()
    expect(inside.updates).toEqual([])

    const outside = mountSheet()
    outside.dialog.click()
    expect(outside.updates).toEqual([false])
  })

  it('closes when its handle is pressed, with a pointer or from the keyboard', () => {
    const tap = mountSheet()
    const handle = tap.w.find('.forge-sheet-handle').element
    pointer(handle, 'pointerdown', { y: 100 })
    clock = 80
    pointer(handle, 'pointerup', { y: 102 }) // a tap: a finger's wobble, nowhere near a drag
    click(handle, 1)
    expect(tap.updates).toEqual([false])

    const key = mountSheet()
    click(key.w.find('.forge-sheet-handle').element, 0)
    expect(key.updates).toEqual([false])
  })
})

describe('ForgeSheet: closing', () => {
  it('waits for the slide-out to finish before closing the dialog', async () => {
    const { w, dialog, updates } = mountSheet()
    await w.setProps({ modelValue: false })
    expect(dialog.hasAttribute('data-closing')).toBe(true)
    expect(HTMLDialogElement.prototype.close).not.toHaveBeenCalled()
    expect(dialog.hasAttribute('open')).toBe(true)

    slideEnd(dialog)
    expect(HTMLDialogElement.prototype.close).toHaveBeenCalledTimes(1)
    expect(dialog.hasAttribute('open')).toBe(false)
    expect(dialog.hasAttribute('data-closing')).toBe(false)
    expect(updates).toEqual([]) // closing came from the parent, so there is nothing to report back
  })

  it('is not fooled by another element or another property finishing', async () => {
    const { w, dialog } = mountSheet()
    await w.setProps({ modelValue: false })
    w.find('.inner').element.dispatchEvent(Object.assign(new Event('transitionend', { bubbles: true }), { propertyName: 'transform' }))
    slideEnd(dialog, 'opacity')
    expect(HTMLDialogElement.prototype.close).not.toHaveBeenCalled()
  })

  it('does not wait for a slide-out that never ends: a safety timer closes it at 320ms', async () => {
    const { w } = mountSheet()
    await w.setProps({ modelValue: false })
    vi.advanceTimersByTime(319)
    expect(HTMLDialogElement.prototype.close).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1)
    expect(HTMLDialogElement.prototype.close).toHaveBeenCalledTimes(1)
  })

  it('closes at once when the visitor prefers reduced motion', async () => {
    reduced = true
    const { w, dialog } = mountSheet()
    await w.setProps({ modelValue: false })
    expect(HTMLDialogElement.prototype.close).toHaveBeenCalledTimes(1)
    expect(dialog.hasAttribute('data-closing')).toBe(false)
  })

  it('stays open if it is asked to open again while it slides out', async () => {
    const { w, dialog } = mountSheet()
    await w.setProps({ modelValue: false })
    await w.setProps({ modelValue: true })
    expect(dialog.hasAttribute('data-closing')).toBe(false)
    slideEnd(dialog)
    vi.advanceTimersByTime(1000)
    expect(HTMLDialogElement.prototype.close).not.toHaveBeenCalled()
    expect(dialog.hasAttribute('open')).toBe(true)
  })

  it('closes the dialog when it is unmounted while open, so the page is not left locked', () => {
    const { w, dialog } = mountSheet()
    expect(dialog.hasAttribute('open')).toBe(true)
    w.unmount()
    expect(HTMLDialogElement.prototype.close).toHaveBeenCalledTimes(1)
    expect(dialog.hasAttribute('open')).toBe(false)
  })

  it('does not close an already closed dialog when it is unmounted', () => {
    const { w } = mountSheet({ open: false })
    w.unmount()
    expect(HTMLDialogElement.prototype.close).not.toHaveBeenCalled()
  })

  it('leaves no timer behind when it is unmounted mid slide-out', async () => {
    const { w } = mountSheet()
    await w.setProps({ modelValue: false })
    w.unmount()
    expect(HTMLDialogElement.prototype.close).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(1000)
    expect(HTMLDialogElement.prototype.close).toHaveBeenCalledTimes(1) // the safety timer was cancelled
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('ForgeSheet: dragging the handle', () => {
  const handle = (w) => w.find('.forge-sheet-handle').element

  it('follows the finger down, with the transition off so it tracks it', () => {
    const { w, dialog } = mountSheet()
    pointer(handle(w), 'pointerdown', { y: 100 })
    expect(dialog.style.transition).toBe('none')
    pointer(handle(w), 'pointermove', { y: 160 })
    expect(dialog.style.transform).toBe('translateY(60px)')
  })

  it('gives with friction when dragged up past the open position', () => {
    const { w, dialog } = mountSheet()
    pointer(handle(w), 'pointerdown', { y: 100 })
    pointer(handle(w), 'pointermove', { y: 0 })
    expect(dialog.style.transform).toBe('translateY(-10px)')
  })

  it('takes hold of the pointer, where the browser can', () => {
    const { w } = mountSheet()
    handle(w).setPointerCapture = vi.fn()
    pointer(handle(w), 'pointerdown', { id: 7, y: 100 })
    expect(handle(w).setPointerCapture).toHaveBeenCalledWith(7)
  })

  it('springs back after a short, slow drag', () => {
    const { w, dialog, updates } = mountSheet()
    pointer(handle(w), 'pointerdown', { y: 100 })
    pointer(handle(w), 'pointermove', { y: 140 })
    clock = 2000
    pointer(handle(w), 'pointerup', { y: 140 })
    expect(updates).toEqual([])
    expect(dialog.style.transform).toBe('')
    expect(dialog.style.transition).toBe('')
  })

  it('closes after a drag past the dismiss distance (40% of its height)', () => {
    const { w, updates } = mountSheet()
    pointer(handle(w), 'pointerdown', { y: 100 })
    clock = 5000
    pointer(handle(w), 'pointerup', { y: 260 }) // 160px of 400
    expect(updates).toEqual([false])
  })

  it('closes on a quick flick', () => {
    const { w, updates } = mountSheet()
    pointer(handle(w), 'pointerdown', { y: 100 })
    clock = 100
    pointer(handle(w), 'pointerup', { y: 140 }) // 0.4 px/ms
    expect(updates).toEqual([false])
  })

  it('slides out from where the finger let go: no drag offset is left to jump from', async () => {
    const { w, dialog } = mountSheet()
    pointer(handle(w), 'pointerdown', { y: 100 })
    pointer(handle(w), 'pointermove', { y: 300 })
    clock = 5000
    pointer(handle(w), 'pointerup', { y: 300 })
    await w.vm.$nextTick()
    expect(dialog.hasAttribute('data-closing')).toBe(true)
    expect(dialog.style.transform).toBe('') // the stylesheet's own slide-out takes it from here
  })

  it('ignores a second finger while one is down', () => {
    const { w, dialog, updates } = mountSheet()
    pointer(handle(w), 'pointerdown', { id: 1, y: 100 })
    pointer(handle(w), 'pointerdown', { id: 2, y: 400 })
    pointer(handle(w), 'pointermove', { id: 2, y: 900 })
    expect(dialog.style.transform).toBe('')
    pointer(handle(w), 'pointermove', { id: 1, y: 130 })
    expect(dialog.style.transform).toBe('translateY(30px)')
    clock = 5000
    pointer(handle(w), 'pointerup', { id: 2, y: 900 }) // not the finger that started it
    expect(updates).toEqual([])
    expect(dialog.style.transform).toBe('translateY(30px)')
    pointer(handle(w), 'pointerup', { id: 1, y: 130 })
    expect(updates).toEqual([])
    expect(dialog.style.transform).toBe('')
  })

  it('springs back when the browser cancels the touch', () => {
    const { w, dialog, updates } = mountSheet()
    pointer(handle(w), 'pointerdown', { y: 100 })
    pointer(handle(w), 'pointermove', { y: 300 })
    pointer(handle(w), 'pointercancel', { y: 300 })
    expect(updates).toEqual([])
    expect(dialog.style.transform).toBe('')
    expect(dialog.style.transition).toBe('')
  })

  it('ignores moves and releases that no touch began', () => {
    const { w, dialog, updates } = mountSheet()
    pointer(handle(w), 'pointermove', { y: 300 })
    pointer(handle(w), 'pointerup', { y: 300 })
    pointer(handle(w), 'pointercancel', { y: 300 })
    expect(dialog.style.transform).toBe('')
    expect(updates).toEqual([])
  })

  it('takes a new drag once the last has ended', () => {
    const { w, dialog } = mountSheet()
    pointer(handle(w), 'pointerdown', { y: 100 })
    clock = 5000
    pointer(handle(w), 'pointerup', { y: 110 })
    pointer(handle(w), 'pointerdown', { y: 200 })
    pointer(handle(w), 'pointermove', { y: 230 })
    expect(dialog.style.transform).toBe('translateY(30px)')
  })

  // The handle is a button, and a drag that ends on a button is followed by a click on it. That click is the end of
  // the drag, not a tap: a sheet dragged a little and let go must spring back, not close.
  it('does not read the click that ends a short drag as a tap on Close', () => {
    const { w, dialog, updates } = mountSheet()
    pointer(handle(w), 'pointerdown', { y: 100 })
    pointer(handle(w), 'pointermove', { y: 140 })
    clock = 2000
    pointer(handle(w), 'pointerup', { y: 140 })
    click(handle(w), 1)
    expect(updates).toEqual([])
    expect(dialog.style.transform).toBe('')
  })

  it('reads a tap after that drag as a tap, and a keypress as one whatever came before', () => {
    const { w, updates } = mountSheet()
    pointer(handle(w), 'pointerdown', { y: 100 })
    pointer(handle(w), 'pointermove', { y: 140 })
    clock = 2000
    pointer(handle(w), 'pointerup', { y: 140 })
    click(handle(w), 0) // an Enter on the focused handle: no pointer behind it
    expect(updates).toEqual([false])

    const next = mountSheet()
    pointer(handle(next.w), 'pointerdown', { y: 100 })
    pointer(handle(next.w), 'pointermove', { y: 140 })
    clock = 4000
    pointer(handle(next.w), 'pointerup', { y: 140 })
    pointer(handle(next.w), 'pointerdown', { y: 100 })
    clock = 4060
    pointer(handle(next.w), 'pointerup', { y: 100 })
    click(handle(next.w), 1)
    expect(next.updates).toEqual([false])
  })
})

// The slide-out ends on a transitionend for the stylesheet's close duration, and the JS keeps a timer for the case it
// never comes. The two numbers have to say the same thing, or the dialog closes before it has finished sliding.
describe('ForgeSheet: its CSS and its JS agree', () => {
  const here = dirname(fileURLToPath(import.meta.url))
  const sheet = readFileSync(join(here, 'ForgeSheet.vue'), 'utf8')
  const tokens = readFileSync(join(here, '..', 'style.css'), 'utf8')
  const token = (name) => Number(tokens.match(new RegExp(`--${name}:\\s*(\\d+)ms;`))?.[1])
  const style = sheet.slice(sheet.indexOf('<style'))
  const rule = (selector) =>
    style.match(new RegExp(`(^|\\n)${selector.replace(/[\\.[\]():]/g, '\\$&')}\\s*\\{([^}]*)\\}`))?.[2] ?? ''

  it('slides out for as long as --dur-view, which is SLIDE_MS, and closes 80ms after it if it never ends', () => {
    expect(Number(sheet.match(/const SLIDE_MS = (\d+)/)?.[1])).toBe(token('dur-view'))
    expect(sheet).toMatch(/const SAFETY_MS = SLIDE_MS \+ 80/)
    expect(rule('.forge-sheet')).toContain('transition: transform var(--dur-view) var(--ease-forge)')
    expect(rule('.forge-sheet[data-closing]')).not.toContain('transition')
    expect(rule('.forge-sheet[data-closing]')).toContain('translateY(100%)')
  })

  it('slides in, and springs back, for --dur-sheet, with a keyframe animation and not @starting-style', () => {
    const open = '.forge-sheet[open]:not([data-closing])'
    expect(rule(open)).toContain('transition-duration: var(--dur-sheet)')
    expect(rule(open)).toMatch(/animation:\s*forge-sheet-in var\(--dur-sheet\) var\(--ease-forge\)/)
    expect(style).toMatch(/@keyframes forge-sheet-in\s*\{\s*from\s*\{\s*transform:\s*translateY\(100%\)/)
    expect(rule(`${open}::backdrop`)).toContain('transition-duration: var(--dur-sheet)')
    expect(style).not.toContain('@starting-style')
  })

  it('collapses both the slide and the fade under reduced motion, at the specificity of the rules it undoes', () => {
    const reducedBlock = style.match(/@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n\}/)?.[1] ?? ''
    const selectors = reducedBlock.split('{')[0].split(',').map((s) => s.trim())
    expect(selectors).toEqual([
      '.forge-sheet',
      '.forge-sheet[open]:not([data-closing])',
      '.forge-sheet::backdrop',
      '.forge-sheet[open]:not([data-closing])::backdrop',
    ])
    expect(reducedBlock).toMatch(/transition:\s*none/)
    expect(reducedBlock).toMatch(/animation:\s*none/)
  })

  it('takes its colours from tokens, scrolls inside a bounded sheet and keeps clear of the home indicator', () => {
    expect(style).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(style).not.toMatch(/rgba?\(/)
    expect(rule('.forge-sheet')).toContain('color-mix(in srgb, var(--color-pitch) 96%, transparent)')
    expect(rule('.forge-sheet::backdrop')).toContain('color-mix(in srgb, var(--color-obsidian)')
    expect(rule('.forge-sheet-body')).toContain('border-top: 1px solid color-mix(in srgb, var(--color-gold)')
    expect(rule('.forge-sheet')).toContain('max-height: 86dvh')
    expect(rule('.forge-sheet-body')).toContain('max-height: 86dvh')
    expect(rule('.forge-sheet-body')).toContain('overflow-y: auto')
    expect(rule('.forge-sheet-body')).toContain('overscroll-behavior: contain')
    expect(rule('.forge-sheet-body')).toContain('env(safe-area-inset-bottom')
    expect(style).not.toContain('backdrop-filter') // no blur on a phone
  })
})
