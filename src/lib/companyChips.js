import { HIGH_COMMAND_ID } from './companyKeys'

/**
 * What a company chip shows and says besides its name: the headcount, a vacant mark, and
 * whether it is the signed-in member's own company. Pure. A chip with no branch (High
 * Command, the Muster, or a roster that has not arrived) shows nothing extra.
 */

/**
 * @param {object|null} branch the roster branch for this company, or null
 * @param {boolean} mine whether this is the viewer's own company
 * @returns {{ count: number|null, vacant: boolean, mine: boolean, hidden: string }}
 *   `hidden` is the words for a screen reader, appended to the chip's name ('' when there are none)
 */
export function chipInfo(branch, mine = false) {
  const count = branch ? branch.count : null
  const vacant = Boolean(branch?.head?.vacant)
  const yours = Boolean(mine)
  const parts = []
  if (count !== null) parts.push(`${count} ${count === 1 ? 'member' : 'members'}`)
  if (vacant) parts.push('head post vacant')
  if (yours) parts.push('your company')
  return { count, vacant, mine: yours, hidden: parts.length ? `, ${parts.join(', ')}` : '' }
}

/** The branch key the signed-in member serves in, or null: only a full roster knows, and High Command alone is not a company. */
export function myCompanyBranch(mode, index, viewerId) {
  if (mode !== 'full' || !index || !viewerId) return null
  const key = index.get(viewerId)
  return key && key !== HIGH_COMMAND_ID ? key : null
}
