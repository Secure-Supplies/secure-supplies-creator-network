-- V36: SELECT-only evidence_pending queue-age report.
-- PRECONDITION: public.verified_commercial_leads must exist; its RLS policies,
-- role grants, column definitions, and reviewer access must be independently
-- verified using 028_schema_and_trigger_verification.sql and the access audit.
-- Run only as an authorized internal reviewer. This file intentionally does
-- not GRANT or REVOKE privileges and does not mutate schema or rows.
SELECT
  vcl.verified_lead_id,
  vcl.updated_at,
  ROUND(EXTRACT(EPOCH FROM (NOW() - vcl.updated_at)) / 3600.0, 2) AS hours_in_evidence_pending,
  vcl.qualification_score,
  vcl.qualification_status,
  vcl.next_action,
  vcl.vertical,
  vcl.company_name,
  vcl.contact_route,
  vcl.region_status,
  vcl.volume_evidence,
  vcl.evidence_provenance,
  vcl.authenticated_agent_id
FROM public.verified_commercial_leads AS vcl
WHERE vcl.qualification_status = 'evidence_pending'
ORDER BY vcl.updated_at ASC, vcl.qualification_score DESC
LIMIT 200;
