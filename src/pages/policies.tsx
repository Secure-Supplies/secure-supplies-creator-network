import { useParams, Navigate } from 'react-router-dom'
import { Card, PageHeader } from '../components/ui'
import { REQUIRED_DISCLOSURE } from '../demo/data'

interface Policy {
  title: string
  sections: Array<[string, string[]]>
}

const policies: Record<string, Policy> = {
  marketing: {
    title: 'Marketing & Claims Policy',
    sections: [
      ['Required disclosure', [
        `Every promotional post must include, in the content itself: "${REQUIRED_DISCLOSURE}"`,
        'For video: display it near the beginning, speak it during the video, and repeat it in the caption.',
        'Vague wording such as "partnered" without explaining the paid relationship is not sufficient.',
      ]],
      ['Approved positioning', [
        'Creators sell access to research, organized technical information, historical preservation, build education, lab observations, community participation, calculators, reference tools, diagrams, and training.',
      ]],
      ['Prohibited claims', [
        'No guaranteed fuel savings, proven engine performance, "free energy", emissions reductions, road legality, commercial certification, health effects, or safety claims about untested apparatus.',
        'No income promises, fabricated earnings screenshots, or representations of commissions as wages.',
        'No purchased views or followers, bots, spam, impersonation, trademark-domain abuse, or unlicensed third-party content.',
      ]],
      ['Enforcement ladder', [
        'Education notice → content correction → content removal → temporary campaign suspension → commission hold → program suspension → termination and reversal for fraud.',
        'Urgent fraud, impersonation, copyright infringement, or deliberately unsafe technical claims may proceed directly to suspension.',
      ]],
    ],
  },
  commission: {
    title: 'Commission Policy',
    sections: [
      ['Current activation status', [
        'No creator affiliate commission rate or content-reward schedule is currently enabled for public promotion.',
        'Historical rates, draft schedules and demo dashboard values are not active commercial offers and must not be advertised.',
        'Any future compensation requires a current owner-approved offer, a working checkout and attribution path, and separate written terms before promotion.',
      ]],
      ['What is never paid', [
        'No commission for recruiting an agent, creator or promoter. No self-referral commissions. No commission on free memberships, taxes, unrelated donations, or test purchases.',
      ]],
      ['Settlement', [
        'A click, application, registration, campaign record or estimated dashboard value is not a sale or payable commission.',
        'Any future payout requires independently verified net collected revenue, refund/chargeback reconciliation and separate approval. No payout automation is enabled.',
      ]],
      ['Certified Team Lead override (disabled)', [
        'No team-lead override is active. Any future override requires separate legal review and written approval before it can be offered.',
      ]],
    ],
  },
  content: {
    title: 'Content & Intellectual Property Policy',
    sections: [
      ['License to creators', [
        'Approved creators receive a limited, revocable license to remix approved campaign assets for approved platforms, subject to per-asset rights, permitted edits, geographic limits, and expiration dates shown in the Asset Vault.',
      ]],
      ['Restrictions', [
        'No public sharing of paid books or files. No sale of access outside authorized payment channels. No misleading alteration of technical diagrams. No use of copyrighted third-party clips without permission.',
      ]],
      ['Ownership', [
        'Secure Supplies retains ownership of all source materials. Creators retain ownership of their original additions, and grant Secure Supplies a license to feature approved content.',
      ]],
    ],
  },
  privacy: {
    title: 'Privacy Policy (Template)',
    sections: [
      ['Data minimization', [
        'Referral tracking uses a signed click ID, allowlisted campaign parameters, a referrer origin and a coarse user-agent class. Raw IP addresses and full user-agent strings are not persisted by the referral click handler.',
        'Customer emails used for attribution matching are stored only as salted hashes. Raw customer information is restricted to approved administrators.',
      ]],
      ['Your rights', [
        'This remains a template for counsel review: complete it with the operating entity’s data-protection obligations (GDPR/CCPA/LGPD as applicable), retention schedules, and contact details before collecting creator applications or launching commercial activity.',
      ]],
    ],
  },
  terms: {
    title: 'Program Terms (Template)',
    sections: [
      ['Nature of the program', [
        'This site is currently a demonstration and program preview, not an offer of employment, franchise, paid membership or guaranteed income.',
        'Participation in the separate Agent Network is free. No compensation is paid for recruiting another agent or creator.',
        'Creator applications, affiliate rates, content rewards and paid campaigns remain inactive unless and until current written terms and a verified live offer are published.',
      ]],
      ['Termination', [
        'Secure Supplies may suspend or terminate participation for fraud, misleading claims, or policy violations, and may reverse commissions obtained through prohibited conduct.',
      ]],
      ['Legal review', [
        'This document is a template and must be completed by qualified counsel before public launch.',
      ]],
    ],
  },
}

export function PolicyPage() {
  const { policyKey } = useParams()
  const policy = policyKey ? policies[policyKey] : undefined
  if (!policy) return <Navigate to="/" replace />
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title={policy.title} subtitle="Program policy — version 1.0 (demo template for legal review)" />
      <div className="space-y-4">
        {policy.sections.map(([heading, items]) => (
          <Card key={heading}>
            <h2 className="mb-2 font-bold text-cyan">{heading}</h2>
            <ul className="space-y-2 text-sm text-steel-200">
              {items.map((t, i) => <li key={i}>{t}</li>)}
            </ul>
          </Card>
        ))}
      </div>
    </div>
  )
}
