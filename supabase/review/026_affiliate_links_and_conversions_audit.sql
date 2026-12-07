-- Read-only affiliate attribution audit against the CURRENT Creator Network schema.
-- Uses referral_links, affiliate_profiles, click_events, attributions, campaigns, and conversions.
-- No GRANT/REVOKE, schema mutation, payout calculation, or row mutation.
-- Run only under a role permitted by the existing RLS policies.

WITH link_platforms AS (
  SELECT
    rl.id AS referral_link_id,
    COALESCE(platform_name.platform, 'unspecified') AS platform
  FROM public.referral_links rl
  LEFT JOIN public.campaigns cp ON cp.id = rl.campaign_id
  LEFT JOIN LATERAL unnest(
    CASE WHEN COALESCE(cardinality(cp.platforms), 0) > 0
      THEN cp.platforms ELSE ARRAY['unspecified']::text[] END
  ) AS platform_name(platform) ON true
),
link_stats AS (
  SELECT
    platform,
    COUNT(DISTINCT referral_link_id)::BIGINT AS registered_referral_links
  FROM link_platforms
  GROUP BY platform
),
conversion_platforms AS (
  SELECT
    c.id AS conversion_id,
    c.external_transaction_id,
    c.source,
    c.gross_amount_minor,
    c.net_collected_revenue_minor,
    COALESCE(platform_name.platform, NULLIF(c.source, ''), 'unattributed') AS platform
  FROM public.conversions c
  LEFT JOIN public.attributions a ON a.id = c.attribution_id
  LEFT JOIN public.click_events ce ON ce.id = a.click_event_id
  LEFT JOIN public.campaigns cp ON cp.id = ce.campaign_id
  LEFT JOIN LATERAL unnest(
    CASE WHEN COALESCE(cardinality(cp.platforms), 0) > 0
      THEN cp.platforms ELSE ARRAY[COALESCE(NULLIF(c.source, ''), 'unattributed')]::text[] END
  ) AS platform_name(platform) ON true
),
conversion_stats AS (
  SELECT
    platform,
    COUNT(DISTINCT conversion_id)::BIGINT AS conversion_rows,
    COUNT(DISTINCT external_transaction_id)::BIGINT AS distinct_external_transactions,
    COALESCE(SUM(gross_amount_minor), 0)::BIGINT AS gross_amount_minor_sum,
    COALESCE(SUM(net_collected_revenue_minor), 0)::BIGINT AS net_collected_revenue_minor_sum,
    MAX(source) AS latest_source_label
  FROM conversion_platforms
  GROUP BY platform
)
SELECT
  COALESCE(l.platform, c.platform) AS platform,
  COALESCE(l.registered_referral_links, 0)::BIGINT AS registered_referral_links,
  COALESCE(c.conversion_rows, 0)::BIGINT AS conversion_rows,
  COALESCE(c.distinct_external_transactions, 0)::BIGINT AS distinct_external_transactions,
  COALESCE(c.gross_amount_minor_sum, 0)::BIGINT AS gross_amount_minor_sum,
  COALESCE(c.net_collected_revenue_minor_sum, 0)::BIGINT AS net_collected_revenue_minor_sum,
  c.latest_source_label
FROM link_stats l
FULL OUTER JOIN conversion_stats c ON c.platform = l.platform
ORDER BY conversion_rows DESC, registered_referral_links DESC, platform;
