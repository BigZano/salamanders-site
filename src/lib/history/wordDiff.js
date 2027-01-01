// Which words a correction took out and which it put in, so the page can strike only those.

// Comparing every word of one text with every word of the other costs m x n steps and as many cells of memory. Past this many
// pairs (about 500 words against 500) the page marks every word as changed rather than freeze while it works.
const MAX_PAIRS = 250_000

const words = (s) =>
  String(s || '')
    .split(/\s+/)
    .filter(Boolean)
const changed = (list) => list.map((t) => ({ t, same: false }))

/** Two lists of { t, same }: the old wording and the new, each word marked as kept or changed. */
export function wordDiff(before, after) {
  const A = words(before)
  const B = words(after)
  const m = A.length
  const n = B.length
  if (m * n > MAX_PAIRS) return { was: changed(A), now: changed(B) }
  // Longest common run of words, worked from the end so the walk below can go forwards.
  const L = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0))
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  }
  const was = []
  const now = []
  let i = 0
  let j = 0
  while (i < m && j < n) {
    if (A[i] === B[j]) {
      was.push({ t: A[i++], same: true })
      now.push({ t: B[j++], same: true })
    } else if (L[i + 1][j] >= L[i][j + 1]) was.push({ t: A[i++], same: false })
    else now.push({ t: B[j++], same: false })
  }
  while (i < m) was.push({ t: A[i++], same: false })
  while (j < n) now.push({ t: B[j++], same: false })
  return { was, now }
}
