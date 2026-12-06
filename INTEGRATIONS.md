# Integrations and source-of-truth boundaries

| Integration | Role | Release condition |
|---|---|---|
| Supabase | Profiles, applications, offers, attribution, conversions, commissions and payout records | Migration, RLS, grants, function and webhook review |
| Netlify Functions | OAuth, webhooks, attribution and workflows | Production source/deploy linkage verified |
| Stripe | Payment events and Connect infrastructure | Signature, product-line mapping, idempotency and finance controls |
| Patreon | Membership OAuth, sync and webhook events | HMAC, tier mapping, deduplication and token protection |
| Gumroad | Digital products and affiliate distribution | Live products, current terms and eligibility verified |
| Payhip | Digital storefront | Paused pending checkout verification |
| GitHub | Code, reviews, releases and issue tracking | Reviewed PRs and passing CI |
| Discord/Slack | Partner communications and operations | Conversation only; not finance ledger |

The Agent Network is discovery/mission coordination. The Creator Network is distribution/attribution. The CRM is the customer/opportunity system. Payment platforms remain payment systems.

The current production Netlify site securesupplies.us is deployed from an agent-run source ZIP and is not confirmed to deploy this repository.
