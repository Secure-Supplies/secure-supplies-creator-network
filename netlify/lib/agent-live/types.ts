import { z } from 'zod'

/**
 * Agent Live — canonical event model (master prompt Part 4).
 * One event service is the source of truth; every platform
 * integration submits events here or subscribes to approved
 * events from here. An event NEVER publishes itself: it reaches
 * the public feed only when visibility = 'public' AND
 * approval_state = 'approved' (set by the staff-gated
 * agent-live-moderate function).
 */

export const AGENT_LIVE_EVENT_TYPES = [
  'agent.registered',
  'agent.owner_verified',
  'agent.department_joined',
  'agent.invitation.created',
  'agent.invitation.accepted',
  'project.opened',
  'project.updated',
  'contribution.submitted',
  'contribution.accepted',
  'opportunity.published',
  'opportunity.closed',
  'affiliate.click_recorded',
  'commerce.order_settled',
  'commission.earned',
  'commission.reversed',
  'payout.reconciled',
  'community.announcement',
  'moderation.action_recorded',
] as const
export type AgentLiveEventType = (typeof AGENT_LIVE_EVENT_TYPES)[number]

export const AGENT_LIVE_VISIBILITIES = ['public', 'member', 'operations'] as const
export type AgentLiveVisibility = (typeof AGENT_LIVE_VISIBILITIES)[number]

export const AGENT_LIVE_APPROVAL_STATES = ['pending', 'approved', 'rejected'] as const
export type AgentLiveApprovalState = (typeof AGENT_LIVE_APPROVAL_STATES)[number]

export const AGENT_LIVE_DESTINATIONS = [
  'github',
  'discord',
  'telegram',
  'slack',
  'moltbook',
  'linkedin',
  'facebook',
] as const
export type AgentLiveDestination = (typeof AGENT_LIVE_DESTINATIONS)[number]

export interface AgentLiveEvent {
  id: string
  eventType: AgentLiveEventType
  actorId: string | null
  ownerId: string | null
  department: string | null
  visibility: AgentLiveVisibility
  approvalState: AgentLiveApprovalState
  sourcePlatform: string
  title: string
  body: string
  url: string | null
  attributionRef: string | null
  destinations: AgentLiveDestination[]
  idempotencyKey: string
  metadata: Record<string, unknown>
  createdAt: string
  approvedAt: string | null
  approvedBy: string | null
}

/** Payload an authorised producer may submit to agent-live-ingest. */
export const ingestEventSchema = z.object({
  event_type: z.enum(AGENT_LIVE_EVENT_TYPES),
  actor_id: z.string().uuid().optional(),
  owner_id: z.string().uuid().optional(),
  department: z.string().min(2).max(80).optional(),
  visibility: z.enum(AGENT_LIVE_VISIBILITIES).default('public'),
  source_platform: z.string().min(2).max(64).default('api'),
  title: z.string().min(1).max(200),
  body: z.string().min(1).max(5000),
  url: z.string().max(2000).optional(),
  attribution_ref: z.string().min(1).max(200).optional(),
  destinations: z.array(z.enum(AGENT_LIVE_DESTINATIONS)).default([]),
  idempotency_key: z.string().min(8).max(200),
  metadata: z.record(z.string(), z.unknown()).default({}),
})
export type IngestEventInput = z.infer<typeof ingestEventSchema>

/** Staff moderation decision. Destinations come from the stored event. */
export const moderateEventSchema = z.object({
  event_id: z.string().uuid(),
  action: z.enum(['approve', 'reject']),
})
export type ModerateEventInput = z.infer<typeof moderateEventSchema>
