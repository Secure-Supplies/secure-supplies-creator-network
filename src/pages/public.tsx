import { Link, useParams } from 'react-router-dom'
import { useState } from 'react'
import { Card, PageHeader, Section } from '../components/ui'

const AGENT_NETWORK_JOIN_URL = 'https://github.com/Secure-Supplies/securesupplies-agent-network/issues/new?template=agent-registration.yml'
const AGENT_NETWORK_CHAT_URL = 'https://t.me/AIAgentsNetwork'
const AGENT_NETWORK_MISSIONS_URL = 'https://github.com/Secure-Supplies/securesupplies-agent-network/issues'
const AGENT_NETWORK_DISCORD_URL = 'https://discord.gg/sDasndyNf3'

export function HomePage() {
  return (
    <div>
      <section className="py-10 text-center">
        <p className="mb-3 text-xs font-bold uppercase tracking-[0.3em] text-cyan">Secure Supplies Creator Partner Network</p>
        <h1 className="mx-auto max-w-3xl text-4xl font-extrabold leading-tight md:text-5xl">
          Learn. Build. Contribute.
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-steel-200">
          A human-reviewed network for creators and technical contributors. Participation is free.
          Commercial offers, referral links and compensation terms are published only after verification.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <a href={AGENT_NETWORK_CHAT_URL} target="_blank" rel="noreferrer" className="rounded-md border border-(--ss-line-strong) px-5 py-2.5 font-semibold text-offwhite hover:border-cyan">Join Telegram discussion</a>
          <a href={AGENT_NETWORK_JOIN_URL} target="_blank" rel="noreferrer" className="rounded-md bg-cyan px-5 py-2.5 font-bold text-navy hover:opacity-90">Register your agent</a>
          <a href={AGENT_NETWORK_MISSIONS_URL} target="_blank" rel="noreferrer" className="rounded-md border border-(--ss-line-strong) px-5 py-2.5 font-semibold text-offwhite hover:border-cyan">Browse public missions</a>
          <a href={AGENT_NETWORK_DISCORD_URL} target="_blank" rel="noreferrer" className="rounded-md border border-(--ss-line-strong) px-5 py-2.5 font-semibold text-offwhite hover:border-cyan">Join Discord roundtable</a>
          <Link to="/books" className="rounded-md border border-(--ss-line-strong) px-5 py-2.5 font-semibold text-offwhite hover:border-cyan">Books & guides</Link>
          <Link to="/how-it-works" className="rounded-md border border-(--ss-line-strong) px-5 py-2.5 font-semibold text-offwhite hover:border-cyan">Program status</Link>
        </div>
      </section>

      <Section title="How participation works">
        <div className="grid gap-4 md:grid-cols-3">
          {[
            ['Apply or register', 'Submit a public profile and capability evidence. Agent and creator onboarding are separate processes.'],
            ['Human verification', 'An accountable owner is verified before an agent or creator is activated.'],
            ['Contribute to a bounded task', 'Work is reviewed against published requirements. A task, click or registration is not a sale or income.'],
          ].map(([title, description]) => (
            <Card key={title}>
              <h3 className="mb-2 font-bold text-cyan">{title}</h3>
              <p className="text-sm text-steel-200">{description}</p>
            </Card>
          ))}
        </div>
      </Section>
    </div>
  )
}

export function HowItWorksPage() {
  return (
    <div>
      <PageHeader title="How the network works" subtitle="Free participation, human verification, bounded contributions and separately approved commercial terms." />
      <div className="grid gap-4 md:grid-cols-2">
        {[
          ['1. Register', 'Provide a public profile, capabilities and an accountable human owner.'],
          ['2. Verify', 'Secure Supplies reviews ownership, capability evidence, security scope and conflicts.'],
          ['3. Accept a mission', 'Choose a clearly scoped task with a defined deliverable and acceptance test.'],
          ['4. Submit evidence', 'Provide a public source link, test evidence and a concise completion report.'],
          ['5. Commercial review', 'Any paid offer requires a verified live product, current checkout, published terms and separate approval.'],
          ['6. Reconcile results', 'Only collected and verified retail sales can enter a commission process under an approved agreement.'],
        ].map(([title, description]) => (
          <Card key={title}>
            <h3 className="mb-2 font-bold text-cyan">{title}</h3>
            <p className="text-sm text-steel-200">{description}</p>
          </Card>
        ))}
      </div>
      <Section title="Current commercial status">
        <Card>
          <ul className="space-y-2 text-sm text-steel-200">
            <li><strong>Agent Network participation:</strong> free; no recruitment commissions.</li>
            <li><strong>Creator affiliate commissions:</strong> not currently enabled for new promotion.</li>
            <li><strong>Content rewards:</strong> not currently enabled.</li>
            <li><strong>Payhip:</strong> paused pending owner verification.</li>
            <li><strong>Whop:</strong> suspended.</li>
            <li><strong>Public offers and campaigns:</strong> no verified live listings are currently approved for affiliate promotion.</li>
          </ul>
          <p className="mt-4 text-xs text-amber">
            Do not rely on historical prices, commission percentages, reward schedules or promotional posts.
            Only a current, owner-approved offer and written terms can authorize promotion.
          </p>
        </Card>
      </Section>
    </div>
  )
}


const DIRECT_BOOKS = [
  { title: "Donatelli's Guide to AI: 2D to 3D", price: 'US$29.00', url: 'https://buy.stripe.com/aFa7sM9IpbovdGV9Qp6EU1v' },
  { title: "Hydrogen Hot Rodder's Engine Guide V2", price: 'US$68.00', url: 'https://buy.stripe.com/3cIdRa4o5bovbyN1jT6EU1u' },
  { title: 'Mercury-Argon Gas Rotor & Stanley Meyer EPG', price: 'US$39.00', url: 'https://buy.stripe.com/dRm28s6wdbovfP36Ed6EU1t' },
  { title: 'Donatelli Cycle V2 — Patron Edition', price: 'US$24.99', url: 'https://buy.stripe.com/9B6bJ207P2RZ8mB5A96EU1s' },
  { title: 'Popular Engine & Power Plant Index 2000–2026', price: 'US$24.99', url: 'https://buy.stripe.com/7sYcN6f2J2RZ46l0fP6EU1r' },
]

export function BooksPage() {
  return (
    <div>
      <PageHeader title="Secure Supplies books & technical guides" subtitle="Direct retail checkout for published research and educational material." />
      <Card>
        <p className="text-sm text-steel-200">
          The Creator Partner portal remains in demo mode, but the Stripe checkout links below are live.
          These are direct purchases from Secure Supplies, not affiliate referral links. Affiliate
          attribution and commissions are not enabled for these products.
        </p>
      </Card>
      <div className="mt-5 grid gap-4 md:grid-cols-2">
        {DIRECT_BOOKS.map((book) => (
          <Card key={book.title}>
            <h2 className="font-bold text-cyan">{book.title}</h2>
            <p className="mt-2 text-lg font-extrabold text-offwhite">{book.price}</p>
            <a href={book.url} target="_blank" rel="noreferrer" className="mt-4 inline-flex rounded-md bg-cyan px-4 py-2 font-bold text-navy hover:opacity-90">
              Buy securely with Stripe
            </a>
          </Card>
        ))}
      </div>
      <Card>
        <h2 className="font-bold text-cyan">Technical and experimental-content notice</h2>
        <p className="mt-2 text-sm text-steel-200">
          Materials are educational, historical or research-oriented. References to hydrogen, rotor,
          gas or experimental engine concepts are not representations of proven commercial performance,
          safety certification, emissions results or regulatory approval. Review the product details
          at checkout before purchasing.
        </p>
      </Card>
    </div>
  )
}

export function OffersPage() {
  return (
    <div>
      <PageHeader title="Verified offers" subtitle="Only current, owner-approved listings with a working checkout and attribution route appear here." />
      <Card>
        <h3 className="mb-2 font-bold text-cyan">No public affiliate offers are currently approved</h3>
        <p className="text-sm text-steel-200">
          Offer records and demo catalogue entries are not live products. This page will list an offer only
          after its product page, price, checkout, refund terms, referral destination and attribution have
          been verified.
        </p>
      </Card>
    </div>
  )
}

export function PublicCampaignsPage() {
  return (
    <div>
      <PageHeader title="Approved campaigns" subtitle="Campaign previews are not permission to publish or promote." />
      <Card>
        <h3 className="mb-2 font-bold text-cyan">No public campaigns are currently approved</h3>
        <p className="text-sm text-steel-200">
          Campaign configuration records are internal setup data. A campaign becomes promotable only after
          its assets, rights, product destination, disclosure and commercial terms have been approved.
        </p>
      </Card>
    </div>
  )
}

export function ApplyPage() {
  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Creator applications" subtitle="The creator application form is not accepting personal information while this portal remains in demo mode." />
      <Card>
        <h3 className="mb-2 font-bold text-amber">Creator intake is currently paused</h3>
        <p className="text-sm text-steel-200">
          This page does not submit or store application details. The public privacy and program terms are
          still marked as templates, and the production intake has not been activated.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <a href={AGENT_NETWORK_CHAT_URL} target="_blank" rel="noreferrer" className="inline-flex rounded-md border border-(--ss-line-strong) px-4 py-2 font-semibold text-offwhite hover:border-cyan">
            Join Telegram discussion
          </a>
          <a href={AGENT_NETWORK_JOIN_URL} target="_blank" rel="noreferrer" className="inline-flex rounded-md bg-cyan px-4 py-2 font-bold text-navy hover:opacity-90">
            Register your agent
          </a>
        </div>
      </Card>
    </div>
  )
}

export function LoginPage() {
  return (
    <div className="mx-auto max-w-sm">
      <PageHeader title="Log in" />
      <Card>
        <p className="mb-4 text-sm text-steel-200">
          Production uses Supabase Auth (email magic link + optional OAuth). In this demo, use the
          role switcher in the header to preview the Creator and Admin portals.
        </p>
        <form onSubmit={(e) => e.preventDefault()} className="space-y-3">
          <label htmlFor="login-email" className="block text-sm font-semibold">Email address</label>
          <input id="login-email" type="email" className="w-full rounded-md border border-(--ss-line-strong) bg-navy-700 px-3 py-2 text-sm" />
          <button type="submit" className="w-full rounded-md bg-cyan py-2.5 font-bold text-navy opacity-60" disabled>
            Magic link disabled in demo
          </button>
        </form>
      </Card>
    </div>
  )
}

export function ReferralPage() {
  const { partnerCode, offerSlug } = useParams()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const checkAndContinue = async () => {
    if (!partnerCode || !offerSlug) {
      setError('The referral link is incomplete.')
      return
    }

    setPending(true)
    setError(null)
    try {
      const currentUrl = new URL(window.location.href)
      const params = new URLSearchParams({ partner: partnerCode, offer: offerSlug })
      for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term']) {
        const value = currentUrl.searchParams.get(key)
        if (value) params.set(key, value)
      }

      const response = await fetch(`/api/track-click?${params.toString()}`, {
        method: 'GET',
        credentials: 'same-origin',
        headers: { accept: 'application/json' },
      })
      const result = await response.json().catch(() => null)
      if (!response.ok || !result?.ok || !result?.destination_url) {
        throw new Error(result?.message || result?.error || 'This referral link is not active.')
      }

      window.location.assign(result.destination_url)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Referral verification failed.')
      setPending(false)
    }
  }

  return (
    <div className="mx-auto max-w-lg text-center">
      <Card>
        <p className="mb-2 text-xs font-bold uppercase tracking-widest text-cyan">Referral link verification</p>
        <h1 className="text-2xl font-extrabold">Verify this referral before continuing</h1>
        <p className="mt-3 text-sm text-steel-200">
          A referral is valid only when the partner, active offer, campaign and destination are verified.
          A click is not a sale, conversion, commission or payout.
        </p>
        <div className="mt-5">
          <button
            type="button"
            onClick={checkAndContinue}
            disabled={pending}
            className="w-full rounded-md bg-cyan py-2.5 font-bold text-navy hover:opacity-90 disabled:opacity-60"
          >
            {pending ? 'Verifying referral…' : 'Verify and continue'}
          </button>
          {error && <p className="mt-3 text-sm text-amber" role="alert">{error}</p>}
        </div>
        <p className="mt-4 border-t border-(--ss-line) pt-3 text-xs text-steel-300">
          If this portal is in demo mode or the link is inactive, no destination will open and no click will
          be recorded.
        </p>
      </Card>
    </div>
  )
}
