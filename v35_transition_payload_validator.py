"""Server-side validation for commercial lead lifecycle transitions.

This module is a validation helper, not an authentication mechanism. The caller
MUST derive actor identity, authorization source, and owner approval from a
verified server session/service context. Never expose these keyword arguments
as client-controlled API fields.
"""
from __future__ import annotations

from typing import Any
from uuid import UUID

VALID_AUTHORIZATION_SOURCES = frozenset(
    {"owner_session", "service_role_workflow", "procurement_reviewer_role"}
)
WEAK_PROVENANCE = frozenset(
    {"", "none", "unknown", "n/a", "tbd", "chat_mention_only", "rumor", "unverified"}
)
ALLOWED_STATUSES = frozenset(
    {
        "new_unverified", "evidence_pending", "under_review", "qualified",
        "contact_authorized", "outreach_approved", "converted", "disqualified",
    }
)
ALLOWED_TRANSITIONS = {
    "new_unverified": frozenset({"evidence_pending", "disqualified"}),
    "evidence_pending": frozenset({"under_review", "disqualified"}),
    "under_review": frozenset({"evidence_pending", "qualified", "disqualified"}),
    "qualified": frozenset({"under_review", "contact_authorized", "disqualified"}),
    "contact_authorized": frozenset({"qualified", "outreach_approved", "disqualified"}),
    "outreach_approved": frozenset({"contact_authorized", "converted", "disqualified"}),
    "converted": frozenset(),
    "disqualified": frozenset(),
}


def _uuid_text(value: Any) -> str | None:
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        return str(UUID(value.strip()))
    except (ValueError, AttributeError, TypeError):
        return None


def validate_transition_payload(
    payload: Any,
    *,
    authenticated_actor_user_id: str,
    server_authorization_source: str,
    server_verified_owner_approved: bool = False,
) -> tuple[dict[str, Any] | None, str | None]:
    """Validate using identity and authorization resolved server-side.

    Client-supplied actor/auth fields are never trusted. If present, they must
    agree with server context. Persistence must enforce these rules
    transactionally in PostgreSQL as well.
    """
    if not isinstance(payload, dict):
        return None, "malformed_transition_payload"

    lead_id = _uuid_text(payload.get("verified_lead_id") or payload.get("lead_id"))
    if not lead_id:
        return None, "missing_or_invalid_verified_lead_id"

    actor_id = _uuid_text(authenticated_actor_user_id)
    if not actor_id:
        return None, "missing_or_invalid_authenticated_actor"

    if not isinstance(server_authorization_source, str) or server_authorization_source not in VALID_AUTHORIZATION_SOURCES:
        return None, "invalid_server_authorization_source"

    supplied_actor = payload.get("actor_user_id")
    if supplied_actor is not None and _uuid_text(supplied_actor) != actor_id:
        return None, "client_actor_does_not_match_authenticated_actor"
    supplied_auth = payload.get("authorization_source")
    if supplied_auth is not None and supplied_auth != server_authorization_source:
        return None, "client_authorization_source_mismatch"

    from_status = payload.get("from_status")
    to_status = payload.get("to_status")
    if not isinstance(from_status, str) or not isinstance(to_status, str):
        return None, "invalid_lifecycle_status"
    if from_status not in ALLOWED_STATUSES or to_status not in ALLOWED_STATUSES:
        return None, "invalid_lifecycle_status"
    if to_status not in ALLOWED_TRANSITIONS[from_status]:
        return None, "transition_not_permitted"

    provenance = " ".join(str(payload.get("evidence_provenance") or "").split())
    if provenance.lower() in WEAK_PROVENANCE or len(provenance) < 5:
        return None, "weak_or_missing_evidence_provenance"
    reason = " ".join(str(payload.get("transition_reason") or "").split())
    if len(reason) < 3:
        return None, "missing_transition_reason"

    if to_status == "outreach_approved":
        if server_authorization_source != "owner_session" or server_verified_owner_approved is not True:
            return None, "server_verified_owner_approval_required"

    return {
        "verified_lead_id": lead_id,
        "actor_user_id": actor_id,
        "authorization_source": server_authorization_source,
        "from_status": from_status,
        "to_status": to_status,
        "evidence_provenance": provenance,
        "transition_reason": reason,
        "owner_approval_verified": server_verified_owner_approved is True,
    }, None
