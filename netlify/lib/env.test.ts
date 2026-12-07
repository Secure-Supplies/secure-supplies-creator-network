import { afterEach, describe, expect, it } from 'vitest'
import { isFeatureEnabled } from './env'

afterEach(() => {
  delete process.env.COMMISSION_FINALIZATION_ENABLED
  delete process.env.PATREON_MEMBER_SYNC_ENABLED
  delete process.env.SOCIAL_AUTOREPLY_ENABLED
})

describe('isFeatureEnabled', () => {
  it('defaults to disabled when the flag is missing', () => {
    delete process.env.COMMISSION_FINALIZATION_ENABLED
    expect(isFeatureEnabled('COMMISSION_FINALIZATION_ENABLED')).toBe(false)
  })

  it('enables only an explicit true value', () => {
    process.env.PATREON_MEMBER_SYNC_ENABLED = 'true'
    expect(isFeatureEnabled('PATREON_MEMBER_SYNC_ENABLED')).toBe(true)
    process.env.PATREON_MEMBER_SYNC_ENABLED = '1'
    expect(isFeatureEnabled('PATREON_MEMBER_SYNC_ENABLED')).toBe(false)
    process.env.PATREON_MEMBER_SYNC_ENABLED = 'yes'
    expect(isFeatureEnabled('PATREON_MEMBER_SYNC_ENABLED')).toBe(false)
  })

  it('accepts true case-insensitively and ignores whitespace', () => {
    process.env.SOCIAL_AUTOREPLY_ENABLED = ' TRUE '
    expect(isFeatureEnabled('SOCIAL_AUTOREPLY_ENABLED')).toBe(true)
  })
})
