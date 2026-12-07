from v35_transition_payload_validator import validate_transition_payload

LEAD_ID = "22222222-2222-4222-8222-222222222222"
ACTOR_ID = "11111111-1111-4111-8111-111111111111"


def valid_payload(**overrides):
    payload = {
        "verified_lead_id": LEAD_ID,
        "from_status": "evidence_pending",
        "to_status": "under_review",
        "evidence_provenance": "verified_rfq_record_2026_12_07",
        "transition_reason": "Verified buyer documentation received",
    }
    payload.update(overrides)
    return payload


def validate(payload, *, actor=ACTOR_ID, source="owner_session", approved=False):
    return validate_transition_payload(
        payload,
        authenticated_actor_user_id=actor,
        server_authorization_source=source,
        server_verified_owner_approved=approved,
    )


def test_validator_rejects_malformed_payload_types():
    for bad_payload in (None, "not-a-dict", [], 42):
        result, error = validate(bad_payload)
        assert result is None
        assert error == "malformed_transition_payload"


def test_validator_rejects_missing_or_invalid_lead_id():
    result, error = validate(valid_payload(verified_lead_id="   "))
    assert result is None
    assert error == "missing_or_invalid_verified_lead_id"


def test_validator_requires_server_authenticated_actor_context():
    result, error = validate(valid_payload(), actor="")
    assert result is None
    assert error == "missing_or_invalid_authenticated_actor"


def test_validator_rejects_invalid_lifecycle_status():
    result, error = validate(valid_payload(to_status="bogus_status"))
    assert result is None
    assert error == "invalid_lifecycle_status"


def test_validator_rejects_short_transition_reason():
    result, error = validate(valid_payload(transition_reason="ok"))
    assert result is None
    assert error == "missing_transition_reason"


def test_validator_does_not_trust_client_supplied_actor_or_authorization():
    payload = valid_payload(
        actor_user_id="33333333-3333-4333-8333-333333333333",
        authorization_source="service_role_workflow",
    )
    result, error = validate(payload)
    assert result is None
    assert error == "client_actor_does_not_match_authenticated_actor"

    payload = valid_payload(authorization_source="service_role_workflow")
    result, error = validate(payload)
    assert result is None
    assert error == "client_authorization_source_mismatch"
