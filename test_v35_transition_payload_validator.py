from v35_transition_payload_validator import validate_transition_payload

LEAD_ID = "22222222-2222-4222-8222-222222222222"
ACTOR_ID = "11111111-1111-4111-8111-111111111111"


def payload(**overrides):
    base = {
        "verified_lead_id": LEAD_ID,
        "from_status": "contact_authorized",
        "to_status": "outreach_approved",
        "evidence_provenance": "verified_rfq_record_2026_12_07",
        "transition_reason": "Owner reviewed verified buyer contact and RFQ terms",
    }
    return {**base, **overrides}


def context(**overrides):
    return {
        "authenticated_actor_user_id": ACTOR_ID,
        "server_authorization_source": "owner_session",
        "server_verified_owner_approved": True,
        **overrides,
    }


def test_outreach_requires_server_verified_owner_approval():
    result, error = validate_transition_payload(payload(), **context(server_verified_owner_approved=False))
    assert result is None
    assert error == "server_verified_owner_approval_required"


def test_valid_owner_approved_transition_returns_server_identity():
    result, error = validate_transition_payload(payload(), **context())
    assert error is None
    assert result["actor_user_id"] == ACTOR_ID
    assert result["authorization_source"] == "owner_session"
    assert result["owner_approval_verified"] is True


def test_client_cannot_spoof_actor_or_authorization_source():
    _, actor_error = validate_transition_payload(payload(actor_user_id="33333333-3333-4333-8333-333333333333"), **context())
    _, auth_error = validate_transition_payload(payload(authorization_source="service_role_workflow"), **context())
    assert actor_error == "client_actor_does_not_match_authenticated_actor"
    assert auth_error == "client_authorization_source_mismatch"


def test_weak_provenance_and_invalid_server_auth_are_rejected():
    _, provenance_error = validate_transition_payload(payload(evidence_provenance="chat_mention_only"), **context())
    _, auth_error = validate_transition_payload(payload(), **context(server_authorization_source=[]))
    assert provenance_error == "weak_or_missing_evidence_provenance"
    assert auth_error == "invalid_server_authorization_source"


def test_status_names_do_not_allow_arbitrary_lifecycle_edges_or_unhashable_values():
    _, edge_error = validate_transition_payload(payload(from_status="evidence_pending", to_status="outreach_approved"), **context())
    _, type_error = validate_transition_payload(payload(from_status=[]), **context())
    assert edge_error == "transition_not_permitted"
    assert type_error == "invalid_lifecycle_status"


def test_malformed_payload_and_invalid_identifiers_are_rejected():
    _, malformed = validate_transition_payload(None, **context())
    _, lead = validate_transition_payload(payload(verified_lead_id="not-a-uuid"), **context())
    _, actor = validate_transition_payload(payload(), **context(authenticated_actor_user_id="bad"))
    assert malformed == "malformed_transition_payload"
    assert lead == "missing_or_invalid_verified_lead_id"
    assert actor == "missing_or_invalid_authenticated_actor"
