<script setup>
// The ledger's bottom sheet, for a phone: a native modal <dialog> that slides up from the foot of the screen, where a
// thumb reaches it. It behaves as the Deathwatch sheet (components/deathwatch/DeathwatchNavSheet.vue) does, and
// takes its drag arithmetic from the same place (lib/deathwatch/sheetDrag.js); only the skin is the forge's.
// The browser supplies the parts that are easy to get wrong: focus is held inside while it is open and handed back
// on close, the page behind is inert, and Escape asks to close. The sheet adds the rest: a click on the scrim, a
// press of the handle and a drag of the handle ask to close too, and it slides out before it closes.
//
// v-model is whether it is open. Anything that wants it closed sets the model to false; this component then
// animates out and closes the dialog. `label` names the dialog for a screen reader; the slot is what it holds.
import { onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue'
import { dragOffset, shouldDismiss } from '../lib/deathwatch/sheetDrag'

const open = defineModel({ type: Boolean, default: false })
defineProps({ label: { type: String, required: true } })
const dialog = useTemplateRef('dialog')

// The slide-out lasts SLIDE_MS: the stylesheet's --dur-view (240ms), so this mirrors it and the two must change
// together (ForgeSheet.test.js checks they have). The slide-in is the longer --dur-sheet (see the stylesheet). The
// timer is only for a transition that never ends, for instance in a hidden tab, so the dialog still closes.
const SLIDE_MS = 240
const SAFETY_MS = SLIDE_MS + 80

const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true

// Set while the sheet is sliding out: stops that (its listener, its timer, its marker).
let cancelSlide = null

function show() {
  const d = dialog.value
  if (!d) return
  cancelSlide?.() // opened again while sliding out: stay open
  if (!d.open) d.showModal()
}

function finish() {
  cancelSlide?.()
  dialog.value?.close()
}

function hide() {
  const d = dialog.value
  if (!d?.open || cancelSlide) return
  d.style.transform = '' // any drag offset goes: the slide-out starts from where it is
  if (reducedMotion()) return finish()
  d.setAttribute('data-closing', '')
  const onEnd = (e) => {
    if (e.target === d && e.propertyName === 'transform') finish()
  }
  d.addEventListener('transitionend', onEnd)
  const timer = setTimeout(finish, SAFETY_MS)
  cancelSlide = () => {
    d.removeEventListener('transitionend', onEnd)
    clearTimeout(timer)
    d.removeAttribute('data-closing')
    cancelSlide = null
  }
}

watch(open, (isOpen) => (isOpen ? show() : hide()), { flush: 'post' })
onMounted(() => {
  if (open.value) show()
})
// Leaving while open must not leave the page locked behind a dialog that no longer exists.
onBeforeUnmount(() => {
  cancelSlide?.()
  if (dialog.value?.open) dialog.value.close()
})

// The dialog's padding is nil, so a click that lands on the dialog itself is a click on the scrim around it.
function onDialogClick(event) {
  if (event.target === dialog.value) open.value = false
}

// Dragging the handle. One finger at a time: a second is ignored until the first lifts, or the sheet would
// jump to wherever the new finger is. While dragging, the stylesheet's transition is off so it tracks the finger.
let drag = null
// A finger that moves further than this has dragged, not tapped (a tap always wobbles a little).
const TAP_SLOP = 8
// Whether the last drag moved far enough to be a drag; the click that follows it is then not a tap on Close.
let wasDragged = false

function down(event) {
  if (drag) return
  wasDragged = false
  drag = { id: event.pointerId, startY: event.clientY, startedAt: performance.now(), moved: false }
  event.currentTarget.setPointerCapture?.(event.pointerId)
  dialog.value.style.transition = 'none'
}

function move(event) {
  if (!drag || event.pointerId !== drag.id) return
  const delta = event.clientY - drag.startY
  if (Math.abs(delta) > TAP_SLOP) drag.moved = true
  dialog.value.style.transform = `translateY(${dragOffset(delta)}px)`
}

// Let go: back to the stylesheet's own transition and position, which is the spring-back unless it closes.
function release(event, mayDismiss) {
  if (!drag || event.pointerId !== drag.id) return
  const d = dialog.value
  const { startY, startedAt, moved } = drag
  drag = null
  wasDragged = moved || Math.abs(event.clientY - startY) > TAP_SLOP
  d.style.transition = ''
  if (mayDismiss && shouldDismiss({ distance: event.clientY - startY, elapsedMs: performance.now() - startedAt, height: d.getBoundingClientRect().height })) {
    open.value = false // hide() slides it out from where the finger left it
  } else {
    d.style.transform = ''
  }
}
const up = (event) => release(event, true)
const cancel = (event) => release(event, false)

// The handle is a button, so it is also the way to close without a drag: a tap, or Enter or Space from the keyboard.
// The click that ends a drag is not a tap. A keyboard click has no pointer behind it (detail is 0) and always counts.
function onHandleClick(event) {
  if (wasDragged && event.detail > 0) return
  open.value = false
}
</script>

<template>
  <dialog ref="dialog" class="forge-sheet" :aria-label="label" @cancel.prevent="open = false" @close="open = false" @click="onDialogClick">
    <div class="forge-sheet-body">
      <button
        type="button"
        class="forge-sheet-handle"
        aria-label="Close"
        @pointerdown="down"
        @pointermove="move"
        @pointerup="up"
        @pointercancel="cancel"
        @click="onHandleClick"
      />
      <slot />
    </div>
  </dialog>
</template>

<style scoped>
/* Anchored to the foot of the screen. Only transform and opacity ever animate. The two top corners are cut, not
   rounded, as the ledger's frame is. */
.forge-sheet {
  position: fixed;
  inset: auto 0 0 0;
  width: 100%;
  max-width: none;
  max-height: 86dvh;
  margin: 0;
  padding: 0;
  border: 0;
  background: color-mix(in srgb, var(--color-pitch) 96%, transparent);
  color: var(--color-bone);
  overflow: hidden;
  overscroll-behavior: contain;
  clip-path: polygon(14px 0, calc(100% - 14px) 0, 100% 14px, 100% 100%, 0 100%, 0 14px);
  transform: translateY(0);
  /* A transition takes the duration of the state it enters, so this is the slide-out's: --dur-view (the JS
     constant SLIDE_MS mirrors it). The slide-in and a released drag's spring-back take --dur-sheet below. */
  transition: transform var(--dur-view) var(--ease-forge);
}
/* Sliding in, and what a released drag springs back to: the open state's own, longer, duration. The slide-in is
   a keyframe animation that starts from the foot of the screen. It is switched off the moment the sheet starts to
   close, so the slide-out is the transition below, from wherever the sheet has got to. */
.forge-sheet[open]:not([data-closing]) {
  transition-duration: var(--dur-sheet);
  animation: forge-sheet-in var(--dur-sheet) var(--ease-forge);
}
@keyframes forge-sheet-in {
  from {
    transform: translateY(100%);
  }
}
/* Sliding out (ForgeSheet sets data-closing, then closes the dialog when this has finished). It takes the base
   rule's --dur-view. */
.forge-sheet[data-closing] {
  transform: translateY(100%);
}
/* The scrim. It fades in and out with the slide. */
.forge-sheet::backdrop {
  background: color-mix(in srgb, var(--color-obsidian) 62%, transparent);
  opacity: 1;
  transition: opacity var(--dur-view) var(--ease-forge);
}
.forge-sheet[open]:not([data-closing])::backdrop {
  transition-duration: var(--dur-sheet);
  animation: forge-sheet-fade var(--dur-sheet) var(--ease-forge);
}
@keyframes forge-sheet-fade {
  from {
    opacity: 0;
  }
}
.forge-sheet[data-closing]::backdrop {
  opacity: 0;
}
.forge-sheet-body {
  max-height: 86dvh;
  padding: 0 1rem calc(1rem + env(safe-area-inset-bottom, 0px));
  overflow-y: auto;
  overscroll-behavior: contain;
  border-top: 1px solid color-mix(in srgb, var(--color-gold) 55%, transparent);
}
/* A 44px grip (a literal, not --tap, which is auto on a wide screen and would leave a 4px sliver to catch), so it is
   easy to catch with a thumb; only this part owns the vertical gesture. Its bar is the frame's gold tab, so the
   thing you drag is the thing the sheet hangs from. */
.forge-sheet-handle {
  display: flex;
  align-items: flex-start;
  justify-content: center;
  width: calc(100% + 2rem);
  min-height: 44px;
  margin: 0 -1rem;
  padding: 0;
  border: 0;
  background: none;
  cursor: grab;
  touch-action: none;
}
.forge-sheet-handle::after {
  content: '';
  width: 4.5rem;
  height: 4px;
  background: var(--color-gold);
  clip-path: polygon(0 0, 100% 0, calc(100% - 4px) 100%, 4px 100%);
}
/* The site's focus ring, drawn inside the grip: the sheet clips whatever falls outside it. */
.forge-sheet-handle:focus-visible {
  outline-offset: -4px;
}
/* Reduced motion: no slide and no fade. Each selector here is as specific as the rule it undoes, or the open
   state's animation would outrank it. (The Deathwatch sheet needs no animation here, so it names fewer.) */
@media (prefers-reduced-motion: reduce) {
  .forge-sheet,
  .forge-sheet[open]:not([data-closing]),
  .forge-sheet::backdrop,
  .forge-sheet[open]:not([data-closing])::backdrop {
    transition: none;
    animation: none;
  }
}
</style>
