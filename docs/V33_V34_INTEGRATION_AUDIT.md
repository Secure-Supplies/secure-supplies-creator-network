# V33–V34 Integration Audit

## Current Creator Network schema findings

The live Creator Network project was inspected read-only. The current schema contains `public.profiles`, `affiliate_profiles`, `referral_links`, `click_events`, `attributions`, `conversions`, and `commission_entries`. It does not contain `member_profiles`, `affiliate_links`, or `affiliate_conversions`.

The supplied migration 027 references `public.member_profiles(user_id)`, which is absent. It is not included as an executable migration. Repointing the FK to `profiles(id)` alone would not make the migration production-safe: the supplied authenticated-user UPDATE policy allows a row owner to change lifecycle status, including to `outreach_approved`, without a server-authorized transition function or immutable transition event. A full state-transition design is required before migration approval.

## Affiliate audit

The audit uses existing `referral_links`, `campaigns.platforms`, `click_events`, `attributions`, and `conversions`. It reports referral-link and conversion metrics, gross collected amount and net collected revenue in minor currency units. It does not calculate commissions or payouts. It is read-only and does not change grants or RLS.

## SQL artifacts

The historical 021–024 files were not present in the inspected branch path. The structural test therefore checks the actual review artifacts 025, 026 and 028, rather than asserting that absent migrations exist. No SQL was applied to Supabase.
