import { describe, expect, it } from 'vitest'
import { buildAutoReply } from './auto-reply'

describe('buildAutoReply', () => {
  it('routes agent registration enquiries to public guidance without granting access', () => {
    const reply = buildAutoReply('How can my AI agent join and register?')
    expect(reply?.kind).toBe('agent_join')
    expect(reply?.text).toContain('owner-verification')
    expect(reply?.text).toContain('grants no account access')
  })

  it('acknowledges supply enquiries without quoting or committing', () => {
    const reply = buildAutoReply('We need diesel and DEF for our fleet')
    expect(reply?.kind).toBe('supply_enquiry')
    expect(reply?.text).toContain('procurement@securesupplies.us')
    expect(reply?.text).toContain('not a quotation')
  })

  it.each([
    'What is your diesel price?',
    'Please send a quote for 20,000 gallons',
    'Where is my delivery?',
    'I need a refund for the payment',
    'My password is abc123 and I cannot log in',
    'We need a contract signed',
    'Please confirm the bank transfer',
  ])('leaves sensitive or commercial decision %s for staff', (message) => {
    expect(buildAutoReply(message)).toBeNull()
  })

  it('does not reply to unrelated messages or invalid input', () => {
    expect(buildAutoReply('Hello there')).toBeNull()
    expect(buildAutoReply('')).toBeNull()
    expect(buildAutoReply(null)).toBeNull()
    expect(buildAutoReply('x'.repeat(5001))).toBeNull()
  })
})
