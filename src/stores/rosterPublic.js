import { defineStore } from 'pinia'
import { markRaw, toRaw } from 'vue'
import * as api from '../lib/rosterApi'
import { loadFixture } from '../lib/rosterFixture'
import { buildPublicView } from '../lib/rosterPublicView'

// One load at a time per store: a second call while one runs waits for it instead of asking again. It is keyed by the plain store
// (toRaw): in a dev build Pinia's devtools plugin calls every action with a new Proxy of the store as `this`.
const running = new WeakMap()

/**
 * The public roster (GET /roster/public): fetched once per visit, never polled,
 * and never carrying anything the server did not choose to make public. The
 * member roster has its own store (roster.js); the page picks between them.
 */
export const useRosterPublic = defineStore('rosterPublic', {
  state: () => ({ status: 'idle', snapshot: null, view: null }),
  actions: {
    load() {
      const key = toRaw(this)
      if (running.has(key)) return running.get(key)
      const run = this.fetchOnce().finally(() => running.delete(key))
      running.set(key, run)
      return run
    },

    async fetchOnce() {
      this.status = 'loading'
      try {
        const fixture = await loadFixture()
        let data
        if (fixture) {
          // Dev scenes: `undefined` is the "loading" scene (it never answers), `null` the "error" scene.
          if (fixture.public === undefined) return await new Promise(() => {})
          // Stryker disable next-line ConditionalExpression,StringLiteral: without the throw, buildPublicView(null) below throws in the same try, and the catch keeps no message
          if (fixture.public === null) throw new Error('fixture error scene')
          data = fixture.public
        } else {
          data = await api.getPublicRoster()
        }
        // Built here, inside the try, so a 200 the page cannot read is an error and not a throw while it renders.
        this.view = markRaw(buildPublicView(data))
        this.snapshot = markRaw(data)
        this.status = 'ready'
      } catch {
        this.snapshot = null
        this.view = null
        this.status = 'error'
      }
    },
  },
})
