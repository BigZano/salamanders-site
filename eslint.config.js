import js from '@eslint/js'
import vue from 'eslint-plugin-vue'
import globals from 'globals'

// The linter looks for mistakes, not for style: ESLint's recommended rules, and the Vue plugin's "essential" set (errors in a
// template or a component, none of its layout rules). Nothing here formats code: Prettier does that (`bun run format`).
// `bun run lint` runs it with no warnings allowed, so a rule is either on, and an error, or off.
const NODE_SIDE = ['server/**', 'scripts/**', 'e2e/**', '*.config.js', '*.config.mjs', 'vitest.setup.js']
const TESTS = ['**/*.test.js', '**/*.test.mjs', 'e2e/tests/**', 'src/test-utils/**']

export default [
  {
    ignores: [
      'dist/**',
      'coverage/**',
      'reports/**',
      'public/**',
      '.stryker-tmp/**',
      'e2e/test-results/**',
      'e2e/playwright-report/**',
      'e2e/.archive/**',
      'archive-export*/**',
      // Other checkouts of this repository that live inside it; each is linted from its own root.
      '.claude/**',
      '.worktrees/**',
    ],
  },
  js.configs.recommended,
  ...vue.configs['flat/essential'],
  {
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: globals.browser },
    linterOptions: { reportUnusedDisableDirectives: 'error' },
    rules: {
      // Views and components here have one-word names (Planner.vue, Roster.vue); the router and the templates use them as such.
      'vue/multi-word-component-names': 'off',
      // A rule for moving off Vue 2, where `slot` was a special attribute. This is Vue 3 from the start: WeaponSlot's `slot` is a prop.
      'vue/no-deprecated-slot-attribute': 'off',
      // Leaving a key out by taking the rest (`const { author, ...rest } = row`) is how the code drops a field.
      'no-unused-vars': ['error', { ignoreRestSiblings: true }],
      // `catch {}` is how the code says a failure is fine to ignore (a full or absent localStorage, a best-effort fetch).
      'no-empty': ['error', { allowEmptyCatch: true }],
      // It reports a starting value that is always written over (`let code = 1` before a try), and a counter that a component's
      // plain <script> block keeps for its <script setup>. Every report in the tree was one of the two, and neither is a mistake.
      'no-useless-assignment': 'off',
    },
  },
  {
    files: NODE_SIDE,
    languageOptions: { globals: { ...globals.node, Bun: 'readonly' } },
  },
  {
    files: TESTS,
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: {
      // Hostile-input batteries hand the code numbers a double cannot hold, on purpose.
      'no-loss-of-precision': 'off',
      // And text with a zero-width space, a byte order mark or a combining mark in it, in a template, a pattern or the comment on one.
      'no-irregular-whitespace': ['error', { skipTemplates: true, skipRegExps: true, skipComments: true }],
      'no-misleading-character-class': 'off',
    },
  },
]
