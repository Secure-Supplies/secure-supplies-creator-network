/// <reference types="node" />
import { afterEach, describe, expect, it, vi } from 'vitest'
import adjust from '../../netlify/functions/manual-adjustment'
import payout from '../../netlify/functions/create-payout-batch'
import finalize from '../../netlify/functions/finalize-commissions'
import reverse from '../../netlify/functions/reverse-commission'

const post = () => new Request('https://x.test', { method: 'POST', body: '{}' })

describe('money endpoints refuse anonymous callers in production', () => {
  afterEach(() => vi.unstubAllEnvs())
  for (const [name, fn] of Object.entries({ adjust, payout, finalize, reverse })) {
    it(name, async () => {
      vi.stubEnv('DEMO_MODE', 'false')
      expect((await fn(post())).status).toBe(401)
    })
  }
})
