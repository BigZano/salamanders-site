import { describe, it, expect, vi } from 'vitest'
import { createNotifier, postWebhook } from './webhook'

// An invented webhook address: the last part is its password, which is why none of it may reach a log.
const HOOK = 'https://hook.test/api/webhooks/111111111111111111/INVENTED-TOKEN'
const SECRETS = [HOOK, 'INVENTED-TOKEN', '111111111111111111', 'hook.test']

// What a failed fetch throws, with the address in every place a runtime has been seen to put one (Bun: `path`).
function leaky(code) {
  const err = new TypeError(`Unable to connect to ${HOOK}`, { cause: new Error(`connect failed: ${HOOK}`) })
  Object.assign(err, { path: HOOK, input: HOOK, errno: 0 })
  if (code !== undefined) err.code = code
  return err
}

const settled = () => new Promise((r) => setTimeout(r, 0))

/** Everything the log was given, as the text a console would print of it. */
const printed = (log) => log.mock.calls.flat().map((said) => `${String(said)} ${JSON.stringify(said)} ${said?.stack} ${said?.path} ${said?.cause}`).join('\n')

describe('createNotifier', () => {
  it('posts the content plus suffix and never pings anyone', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('{}'))
    createNotifier({ url: 'https://hook.test', suffix: ' · https://site.test/history', fetchImpl })('by @everyone <@&123>')
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe('https://hook.test')
    // The trailing '>' of the mention is Discord markdown and gets escaped;
    // allowed_mentions: { parse: [] } is what actually prevents the ping.
    expect(JSON.parse(init.body)).toEqual({
      content: 'by @everyone <@&123\\> · https://site.test/history',
      allowed_mentions: { parse: [] },
    })
  })

  it('posts the content alone when it has no suffix', () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('{}'))
    createNotifier({ url: HOOK, fetchImpl })('plain words')
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body).content).toBe('plain words')
  })

  it('is a no-op without a url', () => {
    const fetchImpl = vi.fn()
    createNotifier({ url: null, fetchImpl })('x')
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('logs one fixed line when the post fails: which webhook and the code, never the address', async () => {
    const log = vi.fn()
    createNotifier({ url: HOOK, what: 'History webhook', fetchImpl: vi.fn().mockRejectedValue(leaky('ECONNREFUSED')), log })('x')
    await settled()
    expect(log.mock.calls).toEqual([['History webhook: the webhook post failed (ECONNREFUSED)']])
    for (const secret of SECRETS) expect(printed(log)).not.toContain(secret)
  })

  it('names the webhook plainly when the caller gave it no name', async () => {
    const log = vi.fn()
    createNotifier({ url: HOOK, fetchImpl: vi.fn().mockRejectedValue(leaky()), log })('x')
    await settled()
    expect(log.mock.calls).toEqual([['Webhook: the webhook post failed']])
  })

  it('logs to the console when it is given no log, and still not the address', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      createNotifier({ url: HOOK, fetchImpl: vi.fn().mockRejectedValue(leaky('ECONNRESET')) })('x')
      await settled()
      expect(error.mock.calls).toEqual([['Webhook: the webhook post failed (ECONNRESET)']])
    } finally {
      error.mockRestore()
    }
  })

  it('does not throw into its caller when fetch itself throws, or when the log does', async () => {
    const log = vi.fn()
    const thrower = vi.fn(() => {
      throw leaky('ERR_INVALID_URL')
    })
    expect(createNotifier({ url: HOOK, fetchImpl: thrower, log })('x')).toBeUndefined()
    await settled()
    expect(log.mock.calls).toEqual([['Webhook: the webhook post failed (ERR_INVALID_URL)']])

    const broken = vi.fn(() => {
      throw new Error('stderr is closed')
    })
    expect(createNotifier({ url: HOOK, fetchImpl: vi.fn().mockRejectedValue(leaky()), log: broken })('x')).toBeUndefined()
    await settled()
    expect(broken).toHaveBeenCalledTimes(1)
  })

  it('keeps content inside Discord\'s 2000-character limit', () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('{}'))
    createNotifier({ url: 'https://hook.test', suffix: ' · link', fetchImpl })('x'.repeat(3000))
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body).content.length).toBeLessThanOrEqual(2000)
  })

  it('escapes Discord markdown in the content, but never in the suffix', () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('{}'))
    createNotifier({ url: 'https://hook.test', suffix: ' · #history', fetchImpl })('by [x](http://e) **b** #h')
    const content = JSON.parse(fetchImpl.mock.calls[0][1].body).content
    expect(content).toBe('by \\[x\\]\\(http://e\\) \\*\\*b\\*\\* \\#h · #history')
  })

  it('applies the 2000-character budget after escaping, since escaping can only lengthen content', () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('{}'))
    // 1500 asterisks is under the budget pre-escape, but escapes to 3000 chars.
    createNotifier({ url: 'https://hook.test', suffix: ' · s', fetchImpl })('*'.repeat(1500))
    const content = JSON.parse(fetchImpl.mock.calls[0][1].body).content
    expect(content.length).toBeLessThanOrEqual(2000)
    expect(content.endsWith('… · s')).toBe(true)
  })

  it('never leaves a dangling escape backslash right before the truncation ellipsis', () => {
    const send = (content) => {
      const fetchImpl = vi.fn().mockResolvedValue(new Response('{}'))
      createNotifier({ url: 'https://hook.test', suffix: ' · s', fetchImpl })(content)
      return JSON.parse(fetchImpl.mock.calls[0][1].body).content
    }
    // 1500 asterisks escapes to 3000 chars, cutting mid-pair somewhere.
    const fromAsterisks = send('*'.repeat(1500))
    // 1999 literal backslashes each escape to two backslashes: a long odd-length run.
    const fromBackslashes = send('\\'.repeat(1999))
    for (const content of [fromAsterisks, fromBackslashes]) {
      const trailingBeforeEllipsis = content.match(/(\\*)…/)
      expect(trailingBeforeEllipsis).not.toBeNull()
      expect(trailingBeforeEllipsis[1].length % 2).toBe(0)
    }
  })
})

describe('postWebhook: what a failed post may say', () => {
  const post = async (fetchImpl, over = {}) => {
    const log = vi.fn()
    await expect(postWebhook({ url: HOOK, content: 'x', what: 'Test webhook', fetchImpl, log, ...over })).resolves.toBeUndefined()
    return log
  }

  it('says nothing when the webhook took the post', async () => {
    const log = await post(vi.fn().mockResolvedValue(new Response(null, { status: 204 })))
    expect(log).not.toHaveBeenCalled()
  })

  it('logs the status of an answer that is not a success, and nothing else of it', async () => {
    const refusal = Response.json({ message: `Unknown Webhook ${HOOK}` }, { status: 404, statusText: HOOK.slice(8) })
    const log = await post(vi.fn().mockResolvedValue(refusal))
    expect(log.mock.calls).toEqual([['Test webhook: the webhook answered 404']])
  })

  it('logs no status that is not a whole number', async () => {
    const log = await post(vi.fn().mockResolvedValue({ ok: false, status: HOOK }))
    expect(log.mock.calls).toEqual([['Test webhook: the webhook did not take the post']])
  })

  it.each([
    ['a sentence', `connect to ${HOOK} refused`],
    ['the address', HOOK],
    ['lower case', 'econnrefused'],
    ['41 characters', 'E'.repeat(41)],
    ['a leading digit', '9E'],
    ['an empty string', ''],
    ['a number', 111],
    ['an object that prints as the address', { toString: () => HOOK }],
    ['an object that prints as a code', { toString: () => 'ECONNREFUSED' }],
  ])('does not take %s for a code', async (_, code) => {
    const log = await post(vi.fn().mockRejectedValue(leaky(code)))
    expect(log.mock.calls).toEqual([['Test webhook: the webhook post failed']])
  })

  it('takes a code of 40 characters, the longest it will print', async () => {
    const code = `E${'_'.repeat(38)}9`
    const log = await post(vi.fn().mockRejectedValue(leaky(code)))
    expect(log.mock.calls).toEqual([[`Test webhook: the webhook post failed (${code})`]])
  })

  it('drops a code that is part of the address, whatever shape it has', async () => {
    const url = 'https://hook.test/api/webhooks/111111111111111111/INVENTED_TOKEN'
    const log = await post(vi.fn().mockRejectedValue(leaky('INVENTED_TOKEN')), { url })
    expect(log.mock.calls).toEqual([['Test webhook: the webhook post failed']])
  })

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['a string holding the address', HOOK],
    ['an error whose code cannot be read', Object.defineProperty(new Error(HOOK), 'code', { get: () => { throw new Error(HOOK) } })],
  ])('logs the same fixed line when what was thrown is %s', async (_, thrown) => {
    const log = await post(vi.fn().mockRejectedValue(thrown))
    expect(log.mock.calls).toEqual([['Test webhook: the webhook post failed']])
    for (const secret of SECRETS) expect(printed(log)).not.toContain(secret)
  })

  it('logs a fixed line when fetch answers with nothing at all', async () => {
    const log = await post(vi.fn().mockResolvedValue(undefined))
    expect(log.mock.calls).toEqual([['Test webhook: the webhook post failed']])
  })

  it('resolves all the same when the log throws', async () => {
    const log = vi.fn(() => {
      throw new Error('stderr is closed')
    })
    await expect(postWebhook({ url: HOOK, content: 'x', what: 'Test webhook', fetchImpl: vi.fn().mockRejectedValue(leaky()), log })).resolves.toBeUndefined()
    expect(log).toHaveBeenCalledTimes(1)
  })

  it('posts the content with every mention off', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('{}'))
    await post(fetchImpl)
    const [url, init] = fetchImpl.mock.calls[0]
    expect(url).toBe(HOOK)
    expect(init.method).toBe('POST')
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' })
    expect(JSON.parse(init.body)).toEqual({ content: 'x', allowed_mentions: { parse: [] } })
  })
})
