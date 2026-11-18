// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, RouterLinkStub } from '@vue/test-utils'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { contrast, over } from '../test-utils/contrast'

const state = vi.hoisted(() => ({ links: [] }))
vi.mock('../lib/useNavLinks', () => ({ useNavLinks: () => ({ get value() { return state.links } }) }))
import SiteFooter from './SiteFooter.vue'

const BASE = [
  { to: '/', label: 'Home' },
  { to: '/planner', label: 'Perk Builder' },
  { to: '/armoury', label: 'Armoury' },
  { to: '/builds', label: 'Builds' },
  { to: '/companies', label: 'Companies' },
]
const MEMBER = [...BASE, { to: '/reports', label: 'Reports', section: true }]
const render = () => mount(SiteFooter, { global: { stubs: { RouterLink: RouterLinkStub } } })

beforeEach(() => { state.links = BASE })

describe('SiteFooter', () => {
  it('lists every nav link except Home, plus Discord', () => {
    const w = render()
    const routes = w.findAllComponents(RouterLinkStub).map((l) => l.props('to'))
    expect(routes).toEqual(['/planner', '/armoury', '/builds', '/companies'])
    const discord = w.find('a[href="https://discord.gg/salamanders"]')
    expect(discord.exists()).toBe(true)
    expect(discord.attributes('rel')).toBe('noopener')
  })

  it('shows a member-only link to a member and not to a visitor', () => {
    expect(render().text()).not.toContain('Reports')
    state.links = MEMBER
    expect(render().text()).toContain('Reports')
  })

  it('shows the current year in the fine print', () => {
    expect(render().find('.footer-fine').text()).toContain(String(new Date().getFullYear()))
  })

  it('keeps its small text readable over the brightest lava: the lake lies under it on a short page', () => {
    const here = dirname(fileURLToPath(import.meta.url))
    const source = readFileSync(join(here, 'SiteFooter.vue'), 'utf8')
    const css = readFileSync(join(here, '..', 'style.css'), 'utf8')
    const token = (name) => css.match(new RegExp(`--color-${name}: #([0-9a-f]{6});`))[1].match(/../g).map((x) => parseInt(x, 16))
    const rule = source.match(/\.site-footer\s*\{([^}]*)\}/)[1]
    const [top, bottom] = [...rule.matchAll(/rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)/g)].map(([, r, g, b, a]) => over([r, g, b], Number(a)))
    // the motto (smoke) sits at the top of the band, the fine print (faint) at its foot
    expect(contrast(top, token('smoke'))).toBeGreaterThanOrEqual(4.5)
    expect(contrast(bottom, token('faint'))).toBeGreaterThanOrEqual(4.5)
  })
})
