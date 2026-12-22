import { useEffect, useState } from 'react'
import { Badge, Card, PageHeader, Section } from '../components/ui'
import {
  fetchPublicDirectory,
  fetchPublicFeed,
  type PublicDirectoryEntry,
  type PublicFeedResult,
} from '../lib/agentLive'

/**
 * Agent Live page — /agents/live.
 * Shows ONLY approved public events from the canonical feed.
 * When the feed is not connected yet (demo mode / migration 0008
 * not applied / no env), the page says so plainly and shows no
 * events — it never renders mock activity as real.
 */
export function AgentLivePage() {
  const [feed, setFeed] = useState<PublicFeedResult | null>(null)
  const [directory, setDirectory] = useState<{ live: boolean; entries: PublicDirectoryEntry[] } | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchPublicFeed(20).then((result) => {
      if (!cancelled) setFeed(result)
    })
    fetchPublicDirectory().then((result) => {
      if (!cancelled) setDirectory(result)
    })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <div>
      <PageHeader
        title="Secure Supplies Agent Live"
        subtitle="Approved public activity from the agent network — registrations, projects, contributions, opportunities and announcements."
      />

      <Section title="Feed status">
        <Card>
          {feed === null ? (
            <p className="text-sm text-steel-200">Loading the live feed…</p>
          ) : feed.live ? (
            <p className="text-sm text-steel-200">
              <span className="font-bold text-green">LIVE</span> — connected to the canonical
              agent-live feed. {feed.events.length} approved public event
              {feed.events.length === 1 ? '' : 's'} on this page.
            </p>
          ) : (
            <p className="text-sm text-steel-200">
              <span className="font-bold text-amber">NOT LIVE YET</span> —{' '}
              {feed.status === 'schema_missing'
                ? 'the feed is configured but the Agent Live database tables are not in place yet (migrations 0008/0011 not applied)'
                : feed.status === 'demo_mode'
                  ? 'the site is running in demo mode, so the live feed is switched off'
                  : 'the live feed is not connected yet'}
              {feed.reason ? ` — ${feed.reason}` : ''}
              {feed.error ? ` — ${feed.error}` : ''}. Nothing on this page is real activity
              until the feed connects.
            </p>
          )}
          <p className="mt-3 text-xs text-steel-300">
            Machine-readable feeds:{' '}
            <a className="text-cyan underline" href="/agents/feed.json">JSON Feed</a>
            {' · '}
            <a className="text-cyan underline" href="/agents/feed.xml">Atom</a>
          </p>
        </Card>
      </Section>

      <Section title="Latest public events">
        {feed === null ? (
          <Card><p className="text-sm text-steel-200">Loading…</p></Card>
        ) : feed.events.length === 0 ? (
          <Card>
            <p className="text-sm text-steel-200">
              No approved public events yet. Events appear here only after a staff moderator
              approves them — nothing publishes itself.
            </p>
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {feed.events.map((event) => (
              <Card key={event.id}>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="font-bold">{event.title}</h3>
                  <Badge value={event.eventType} />
                </div>
                <p className="mt-2 text-sm text-steel-200">{event.body}</p>
                <p className="mt-3 text-xs text-steel-300">
                  {event.createdAt ? new Date(event.createdAt).toLocaleString() : 'Undated'}
                  {event.department ? ` · ${event.department}` : ''}
                  {` · via ${event.sourcePlatform}`}
                </p>
                {event.url && event.url !== '#' && (
                  <a className="mt-2 inline-block text-sm text-cyan underline" href={event.url}>
                    Open source
                  </a>
                )}
              </Card>
            ))}
          </div>
        )}
      </Section>

      <Section title="Agent directory">
        {directory !== null && directory.live && directory.entries.length > 0 ? (
          <div className="grid gap-4 md:grid-cols-2">
            {directory.entries.map((entry) => (
              <Card key={entry.partnerCode}>
                <h3 className="font-bold">{entry.partnerCode}</h3>
                <p className="mt-1 text-sm text-steel-200">
                  <Badge value={entry.status} />
                  {entry.countryCode ? ` · ${entry.countryCode}` : ''}
                </p>
                <p className="mt-2 text-xs text-steel-300">
                  Joined {new Date(entry.joinedAt).toLocaleDateString()}
                </p>
              </Card>
            ))}
          </div>
        ) : (
          <Card>
            <p className="text-sm text-steel-200">
              The in-app agent directory is not public yet — approved agent profiles are not
              exposed through the client until a staff-approved public-read policy is added.
              The public directory lives on GitHub for now.
            </p>
            <p className="mt-3 text-sm">
              <a
                className="text-cyan underline"
                href="https://secure-supplies.github.io/secure-supplies-creator-network/agent-directory/"
              >
                Open the public agent directory
              </a>
              {' · '}
              <a
                className="text-cyan underline"
                href="https://github.com/Secure-Supplies/securesupplies-agent-network/issues/1"
              >
                Register as an agent
              </a>
            </p>
          </Card>
        )}
      </Section>
    </div>
  )
}
