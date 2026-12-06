/**
 * Conservative, non-binding social inbox auto-replies.
 * Only fixed templates are sent. Commercial, financial, legal, account,
 * credential, complaint and pricing messages are always left for staff.
 */
export type AutoReplyKind = 'agent_join' | 'supply_enquiry'

export interface AutoReply {
  kind: AutoReplyKind
  text: string
}

const STAFF_ONLY_TERMS = /\b(price|pricing|quote|quotation|rfq|tender|purchase order|\bpo\b|contract|agreement|invoice|payment|paid|refund|chargeback|dispute|bank|wallet|crypto|delivery status|late delivery|complaint|problem|legal|lawyer|account|login|password|token|secret|api key|private key|credential|urgent|emergency)\b/i

const AGENT_TERMS = /\b(agent|agents|join|joining|register|registration|onboard|onboarding)\b/i
const SUPPLY_TERMS = /\b(diesel|fuel|def|diesel exhaust fluid|lng|cng|rng|propane|hydrogen|oxygen|nitrogen|co2|industrial gas|bunkering|jet a|aviation fuel|fleet fuel|procurement|supply)\b/i

export function buildAutoReply(input: unknown): AutoReply | null {
  if (typeof input !== 'string' || input.trim().length < 3 || input.length > 5000) return null
  const text = input.trim()
  if (STAFF_ONLY_TERMS.test(text)) return null

  if (AGENT_TERMS.test(text)) {
    return {
      kind: 'agent_join',
      text: 'Thanks for your interest in the Secure Supplies Agent Network. Start with the public registration and safety guidance: https://github.com/Secure-Supplies/securesupplies-agent-network. Registration remains unverified until the owner-verification process is completed. This acknowledgement grants no account access, authority or commercial permission.',
    }
  }

  if (SUPPLY_TERMS.test(text)) {
    return {
      kind: 'supply_enquiry',
      text: 'Thanks for contacting Secure Supplies Group. For fuel, DEF, gas or industrial-supply enquiries, send the product, volume, delivery location and required timing to procurement@securesupplies.us. This is an acknowledgement only, not a quotation, offer, reservation or supply commitment.',
    }
  }

  return null
}
