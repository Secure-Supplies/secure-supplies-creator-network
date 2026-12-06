/**
 * Stripe provider boundary.
 *
 * All Stripe access goes through the StripeProvider interface:
 *  - MockStripeProvider: deterministic in-memory provider for demo
 *    mode and tests. It creates NO real Stripe objects. Its webhook
 *    signature scheme is Stripe's real scheme (HMAC-SHA256 over
 *    `${timestamp}.${rawBody}`, header `t=...,v1=...`), so signature
 *    verification is genuinely exercised in tests.
 *  - LiveStripeProvider: the official `stripe` SDK behind the same
 *    interface — Connect Express account creation, account
 *    onboarding links, account state reads, transfers, and webhook
 *    signature verification via the SDK's constructEvent. Used when
 *    STRIPE_SECRET_KEY is set. The client is injectable
 *    (StripeClientLike) so tests drive it with mocked responses;
 *    no test ever touches the network.
 *
 * Money movement stays gated ABOVE this layer: the only caller of
 * createTransfer is stripe-autopay-run, which requires a verified
 * staff identity AND humanApproved: true before any transfer is
 * attempted. This provider adds no path around that gate.
 *
 * Secrets come only from server env (netlify/lib/env.ts). They are
 * never logged and never returned in a response body.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'
import Stripe from 'stripe'
import { env } from '../env'
import type { StripeAccountState, StripeEventLike } from './types'

export class StripeSignatureError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'StripeSignatureError'
  }
}

export class StripeNotConfiguredError extends Error {
  constructor() {
    super('Stripe is not configured (STRIPE_SECRET_KEY / STRIPE_WEBHOOK_SECRET missing)')
    this.name = 'StripeNotConfiguredError'
  }
}

export interface CreateTransferInput {
  destinationAccountId: string
  amountMinor: number
  currency: string
  transferGroup: string
  idempotencyKey: string
  /** Stamped into transfer metadata so an uncertain transfer can be found again. */
  payoutItemId?: string
}

/**
 * Stripe DEFINITIVELY refused the transfer (a 4xx answer other than
 * 409): no money moved, so the commission claim may be released.
 * Any OTHER error from createTransfer (timeout, connection reset,
 * 5xx, 409 idempotency conflict, unknown) is AMBIGUOUS: Stripe may
 * have accepted the transfer and the response was lost. Callers
 * must then keep the claim and reconcile, never release it.
 */
export class TransferRejectedError extends Error {
  constructor(message: string, readonly statusCode?: number) {
    super(message)
    this.name = 'TransferRejectedError'
  }
}

/** Classify an error thrown by the Stripe SDK on a write. */
export function isDefinitiveRejection(err: unknown): boolean {
  if (err instanceof TransferRejectedError) return true
  const status = (err as { statusCode?: unknown } | null)?.statusCode
  return typeof status === 'number' && status >= 400 && status < 500 && status !== 409
}

export interface StripeProvider {
  readonly id: string
  /** Verify the webhook signature and return the parsed event. Throws StripeSignatureError. */
  constructEvent(rawBody: string, signatureHeader: string | null): StripeEventLike
  retrieveCheckoutPriceIds(event: StripeEventLike): Promise<{ priceIds: string[]; livemode: boolean }>
  createConnectAccount(input: { affiliateId: string; countryCode?: string }): Promise<{ accountId: string }>
  createAccountLink(input: {
    accountId: string
    refreshUrl: string
    returnUrl: string
  }): Promise<{ url: string; expiresAt: string }>
  retrieveAccount(accountId: string): Promise<StripeAccountState>
  createTransfer(input: CreateTransferInput): Promise<{ transferId: string }>
  /**
   * Read-only: the id of the transfer in `transferGroup` whose
   * metadata.payout_item_id matches, or null if none exists.
   */
  findTransferForPayoutItem(transferGroup: string, payoutItemId: string): Promise<string | null>
}

const SIGNATURE_TOLERANCE_SECONDS = 300

/**
 * Verify a Stripe-style webhook signature. Shared by both providers:
 * the scheme is identical in test and production.
 */
export function verifyStripeSignature(
  rawBody: string,
  signatureHeader: string | null,
  secret: string,
  nowSeconds: number = Math.floor(Date.now() / 1000),
): void {
  if (!signatureHeader) throw new StripeSignatureError('missing stripe-signature header')
  let timestamp: string | null = null
  const signatures: string[] = []
  for (const part of signatureHeader.split(',')) {
    const [key, value] = part.split('=', 2)
    if (key === 't') timestamp = value
    if (key === 'v1' && value) signatures.push(value)
  }
  if (!timestamp || signatures.length === 0) {
    throw new StripeSignatureError('malformed stripe-signature header')
  }
  const ts = Number(timestamp)
  if (!Number.isFinite(ts) || Math.abs(nowSeconds - ts) > SIGNATURE_TOLERANCE_SECONDS) {
    throw new StripeSignatureError('webhook timestamp outside tolerance')
  }
  const expected = createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex')
  const expectedBuf = Buffer.from(expected, 'utf8')
  const matched = signatures.some((sig) => {
    const sigBuf = Buffer.from(sig, 'utf8')
    return sigBuf.length === expectedBuf.length && timingSafeEqual(sigBuf, expectedBuf)
  })
  if (!matched) throw new StripeSignatureError('signature mismatch')
}

/** Test/demo helper: produce a valid stripe-signature header for a payload. */
export function signStripePayload(
  rawBody: string,
  secret: string,
  timestampSeconds: number = Math.floor(Date.now() / 1000),
): string {
  const sig = createHmac('sha256', secret).update(`${timestampSeconds}.${rawBody}`).digest('hex')
  return `t=${timestampSeconds},v1=${sig}`
}

function parseEvent(rawBody: string): StripeEventLike {
  let parsed: unknown
  try {
    parsed = JSON.parse(rawBody)
  } catch {
    throw new StripeSignatureError('webhook body is not valid JSON')
  }
  const event = parsed as Partial<StripeEventLike>
  if (!event || typeof event.id !== 'string' || typeof event.type !== 'string' || !event.data?.object) {
    throw new StripeSignatureError('webhook body is not a Stripe event')
  }
  return event as StripeEventLike
}

// ---------------------------------------------------------------------------
// Mock provider (demo + tests). Deterministic, in-memory, no network.
// ---------------------------------------------------------------------------

export interface MockTransferRecord extends CreateTransferInput {
  transferId: string
}

export class MockStripeProvider implements StripeProvider {
  readonly id = 'mock'
  readonly accounts = new Map<string, StripeAccountState>()
  readonly transfers: MockTransferRecord[] = []
  private accountSeq = 0
  private transferSeq = 0
  private readonly transfersByIdempotencyKey = new Map<string, string>()

  constructor(private readonly webhookSecret: string) {}

  constructEvent(rawBody: string, signatureHeader: string | null): StripeEventLike {
    verifyStripeSignature(rawBody, signatureHeader, this.webhookSecret)
    return parseEvent(rawBody)
  }

  async retrieveCheckoutPriceIds(event: StripeEventLike): Promise<{ priceIds: string[]; livemode: boolean }> {
    if (typeof event.livemode !== 'boolean') throw new Error('stripe_event_livemode_missing')
    const lineItems = event.data.object.line_items as { data?: Array<{ price?: string | { id?: string } | null }> } | undefined
    const priceIds = (lineItems?.data ?? []).map((item) =>
      typeof item.price === 'string' ? item.price :
      item.price && typeof item.price === 'object' && typeof item.price.id === 'string' ? item.price.id : null
    ).filter((id): id is string => Boolean(id))
    if (priceIds.length === 0) throw new Error('stripe_checkout_price_ids_missing')
    return { priceIds: [...new Set(priceIds)], livemode: event.livemode }
  }

  async createConnectAccount(_input: { affiliateId: string; countryCode?: string }): Promise<{ accountId: string }> {
    this.accountSeq += 1
    const accountId = `acct_mock_${String(this.accountSeq).padStart(4, '0')}`
    this.accounts.set(accountId, {
      chargesEnabled: false,
      payoutsEnabled: false,
      detailsSubmitted: false,
      disabledReason: null,
    })
    return { accountId }
  }

  async createAccountLink(input: { accountId: string }): Promise<{ url: string; expiresAt: string }> {
    if (!this.accounts.has(input.accountId)) throw new Error(`unknown mock account ${input.accountId}`)
    return {
      url: `https://connect.stripe.mock/onboarding/${input.accountId}`,
      expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
    }
  }

  async retrieveAccount(accountId: string): Promise<StripeAccountState> {
    const state = this.accounts.get(accountId)
    if (!state) throw new Error(`unknown mock account ${accountId}`)
    return { ...state }
  }

  /** Test helper: simulate the affiliate completing (or failing) onboarding. */
  setAccountState(accountId: string, state: StripeAccountState): void {
    if (!this.accounts.has(accountId)) throw new Error(`unknown mock account ${accountId}`)
    this.accounts.set(accountId, { ...state })
  }

  /** Test helper: the next transfer SUCCEEDS at Stripe but the response is lost. */
  loseNextTransferResponse = false
  /** Test helper: the next transfer fails before reaching Stripe (connection error). */
  failNextTransferAmbiguously = false

  async createTransfer(input: CreateTransferInput): Promise<{ transferId: string }> {
    const existing = this.transfersByIdempotencyKey.get(input.idempotencyKey)
    if (existing) return { transferId: existing }
    if (this.failNextTransferAmbiguously) {
      this.failNextTransferAmbiguously = false
      throw new Error('mock stripe: connection reset before response')
    }
    const state = this.accounts.get(input.destinationAccountId)
    if (!state) throw new TransferRejectedError(`unknown mock account ${input.destinationAccountId}`, 404)
    if (!state.payoutsEnabled) {
      throw new TransferRejectedError(`destination account ${input.destinationAccountId} cannot receive payouts`, 400)
    }
    this.transferSeq += 1
    const transferId = `tr_mock_${String(this.transferSeq).padStart(4, '0')}`
    this.transfers.push({ ...input, transferId })
    this.transfersByIdempotencyKey.set(input.idempotencyKey, transferId)
    if (this.loseNextTransferResponse) {
      this.loseNextTransferResponse = false
      throw new Error('mock stripe: response lost after transfer was created')
    }
    return { transferId }
  }

  async findTransferForPayoutItem(transferGroup: string, payoutItemId: string): Promise<string | null> {
    const t = this.transfers.find((x) => x.transferGroup === transferGroup && x.payoutItemId === payoutItemId)
    return t ? t.transferId : null
  }
}

// ---------------------------------------------------------------------------
// Live provider — the official stripe SDK behind the same interface.
// The client surface actually used is declared structurally
// (StripeClientLike) so tests can inject a mocked client; production
// constructs the real SDK client from the secret key.
// ---------------------------------------------------------------------------

export interface StripeClientLike {
  checkout: {
    sessions: {
      list(params: Record<string, unknown>): Promise<{ data: Array<{ id: string }>; has_more: boolean }>
      listLineItems(sessionId: string, params: Record<string, unknown>): Promise<{
        data: Array<{ price?: string | { id?: string } | null }>
        has_more: boolean
      }>
    }
  }
  webhooks: {
    constructEvent(payload: string, header: string, secret: string): {
      id: string
      type: string
      created?: number
      livemode?: boolean
      data: { object: Record<string, unknown> }
    }
  }
  accounts: {
    create(params: Record<string, unknown>): Promise<{ id: string }>
    retrieve(accountId: string): Promise<{
      charges_enabled?: boolean | null
      payouts_enabled?: boolean | null
      details_submitted?: boolean | null
      requirements?: { disabled_reason?: string | null } | null
    }>
  }
  accountLinks: {
    create(params: Record<string, unknown>): Promise<{ url: string; expires_at: number }>
  }
  transfers: {
    create(
      params: Record<string, unknown>,
      options?: { idempotencyKey?: string },
    ): Promise<{ id: string }>
    list?(params: {
      transfer_group: string
      limit: number
      starting_after?: string
    }): Promise<{ data: { id: string; metadata?: Record<string, string> | null }[]; has_more: boolean }>
  }
}

export class LiveStripeProvider implements StripeProvider {
  readonly id = 'live'
  private readonly client: StripeClientLike
  private readonly webhookSecret: string

  constructor(opts: { secretKey: string; webhookSecret: string; client?: StripeClientLike }) {
    this.webhookSecret = opts.webhookSecret
    this.client =
      opts.client ?? (new Stripe(opts.secretKey) as unknown as StripeClientLike)
  }

  constructEvent(rawBody: string, signatureHeader: string | null): StripeEventLike {
    if (!signatureHeader) throw new StripeSignatureError('missing stripe-signature header')
    try {
      const event = this.client.webhooks.constructEvent(rawBody, signatureHeader, this.webhookSecret)
      return {
        id: event.id,
        type: event.type,
        created: event.created,
        livemode: event.livemode,
        data: { object: event.data?.object ?? {} },
      }
    } catch (err) {
      throw new StripeSignatureError(
        err instanceof Error ? err.message : 'webhook signature verification failed',
      )
    }
  }

  async retrieveCheckoutPriceIds(event: StripeEventLike): Promise<{ priceIds: string[]; livemode: boolean }> {
    if (typeof event.livemode !== 'boolean') throw new Error('stripe_event_livemode_missing')
    const object = event.data.object
    let sessionId: string
    if (event.type === 'checkout.session.completed') {
      if (typeof object.id !== 'string') throw new Error('stripe_checkout_session_id_missing')
      sessionId = object.id
    } else if (event.type === 'payment_intent.succeeded') {
      if (typeof object.id !== 'string') throw new Error('stripe_payment_intent_id_missing')
      const sessions = await this.client.checkout.sessions.list({ payment_intent: object.id, limit: 2 })
      if (sessions.has_more || sessions.data.length !== 1) throw new Error('stripe_checkout_session_resolution_ambiguous')
      sessionId = sessions.data[0].id
    } else {
      throw new Error('stripe_event_type_not_supported_for_price_lookup')
    }
    const result = await this.client.checkout.sessions.listLineItems(sessionId, { limit: 100 })
    if (result.has_more) throw new Error('stripe_checkout_line_items_over_limit')
    const priceIds = result.data.map((item) =>
      typeof item.price === 'string' ? item.price :
      item.price && typeof item.price === 'object' && typeof item.price.id === 'string' ? item.price.id : null
    ).filter((id): id is string => Boolean(id))
    if (priceIds.length === 0) throw new Error('stripe_checkout_price_ids_missing')
    return { priceIds: [...new Set(priceIds)], livemode: event.livemode }
  }

  async createConnectAccount(input: {
    affiliateId: string
    countryCode?: string
  }): Promise<{ accountId: string }> {
    const account = await this.client.accounts.create({
      type: 'express',
      ...(input.countryCode ? { country: input.countryCode } : {}),
      metadata: { affiliate_id: input.affiliateId },
    })
    return { accountId: account.id }
  }

  async createAccountLink(input: {
    accountId: string
    refreshUrl: string
    returnUrl: string
  }): Promise<{ url: string; expiresAt: string }> {
    const link = await this.client.accountLinks.create({
      account: input.accountId,
      refresh_url: input.refreshUrl,
      return_url: input.returnUrl,
      type: 'account_onboarding',
    })
    return { url: link.url, expiresAt: new Date(link.expires_at * 1000).toISOString() }
  }

  async retrieveAccount(accountId: string): Promise<StripeAccountState> {
    const account = await this.client.accounts.retrieve(accountId)
    return {
      chargesEnabled: Boolean(account.charges_enabled),
      payoutsEnabled: Boolean(account.payouts_enabled),
      detailsSubmitted: Boolean(account.details_submitted),
      disabledReason: account.requirements?.disabled_reason ?? null,
    }
  }

  async createTransfer(input: CreateTransferInput): Promise<{ transferId: string }> {
    try {
      const transfer = await this.client.transfers.create(
        {
          amount: input.amountMinor,
          currency: input.currency.toLowerCase(),
          destination: input.destinationAccountId,
          transfer_group: input.transferGroup,
          ...(input.payoutItemId ? { metadata: { payout_item_id: input.payoutItemId } } : {}),
        },
        { idempotencyKey: input.idempotencyKey },
      )
      return { transferId: transfer.id }
    } catch (err) {
      // Only a definitive 4xx refusal becomes TransferRejectedError.
      // Everything else is rethrown unchanged = outcome unknown.
      if (isDefinitiveRejection(err)) {
        const status = (err as { statusCode?: number }).statusCode
        throw new TransferRejectedError(err instanceof Error ? err.message : 'transfer_rejected', status)
      }
      throw err
    }
  }

  async findTransferForPayoutItem(transferGroup: string, payoutItemId: string): Promise<string | null> {
    const list = this.client.transfers.list
    if (!list) throw new Error('stripe client has no transfers.list API')
    let startingAfter: string | undefined
    for (let page = 0; page < 20; page++) {
      const res = await list.call(this.client.transfers, {
        transfer_group: transferGroup,
        limit: 100,
        ...(startingAfter ? { starting_after: startingAfter } : {}),
      })
      const hit = res.data.find((t) => t.metadata?.payout_item_id === payoutItemId)
      if (hit) return hit.id
      if (!res.has_more || res.data.length === 0) return null
      startingAfter = res.data[res.data.length - 1].id
    }
    throw new Error(`transfer group ${transferGroup} has more than 2000 transfers`)
  }
}

/**
 * Provider selection, mirroring the demo/live split used elsewhere:
 * demo mode (or an explicit test secret) yields the mock provider;
 * live mode requires STRIPE_SECRET_KEY + STRIPE_WEBHOOK_SECRET.
 */
export function stripeProviderFromEnv(demo: boolean): StripeProvider {
  const webhookSecret = env('STRIPE_WEBHOOK_SECRET')
  if (demo) {
    return new MockStripeProvider(webhookSecret ?? 'whsec_demo_only_not_a_real_secret')
  }
  const secretKey = env('STRIPE_SECRET_KEY')
  if (!secretKey || !webhookSecret) throw new StripeNotConfiguredError()
  return new LiveStripeProvider({ secretKey, webhookSecret })
}
