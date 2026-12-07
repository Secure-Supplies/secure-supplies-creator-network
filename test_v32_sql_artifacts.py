from pathlib import Path
import re

ROOT = Path(__file__).resolve().parent
REVIEW = ROOT / "supabase" / "review"


def _read(name: str) -> str:
    return (REVIEW / name).read_text(encoding="utf-8")


def _assert_read_only(sql: str) -> None:
    normalized = re.sub(r"--[^\\n]*", "", sql).upper()
    assert not re.search(
        r"\\b(REVOKE|GRANT|CREATE|ALTER|DROP|INSERT|UPDATE|DELETE|TRUNCATE)\\b",
        normalized,
    )


def test_creator_network_audit_sql_artifacts_are_present_and_read_only():
    sql_025 = _read("025_swarm_invitations_status_audit.sql")
    sql_026 = _read("026_affiliate_links_and_conversions_audit.sql")
    sql_028 = _read("028_schema_and_trigger_verification.sql")
    sql_029 = _read("029_under_review_queue_age.sql")
    sql_030 = _read("030_evidence_pending_queue_age.sql")
    sql_035 = _read("035_public_table_triggers_audit.sql")
    sql_037 = _read("037_public_rls_policy_definitions_audit.sql")
    sql_047 = _read("047_unverified_agent_signals_audit.sql")
    sql_049 = _read("049_recent_lead_status_transitions_audit.sql")
    sql_050 = _read("050_verified_leads_status_region_audit.sql")
    sql_051 = _read("051_evidence_pending_provenance_audit.sql")

    assert "to_regclass" in sql_025
    assert "GROUP BY" in sql_025
    _assert_read_only(sql_025)

    assert "public.referral_links" in sql_026
    assert "public.conversions" in sql_026
    assert "public.affiliate_links" not in sql_026
    assert "public.affiliate_conversions" not in sql_026
    assert "FULL OUTER JOIN" in sql_026.upper()
    _assert_read_only(sql_026)

    assert "information_schema.columns" in sql_028
    assert "pg_trigger" in sql_028
    assert "pg_constraint" in sql_028
    assert "to_regclass" in sql_028

    for sql, status in ((sql_029, "under_review"), (sql_030, "evidence_pending")):
        assert "public.verified_commercial_leads" in sql
        assert f"qualification_status = '{status}'" in sql
        assert "ORDER BY vcl.updated_at ASC" in sql
        _assert_read_only(sql)

    assert "pg_trigger" in sql_035
    assert "pg_get_triggerdef" in sql_035
    assert "NOT t.tgisinternal" in sql_035
    assert "table_exists" in sql_035
    _assert_read_only(sql_035)

    assert "pg_policies" in sql_037
    assert "policyname" in sql_037
    assert "with_check" in sql_037
    assert "policy_exists" in sql_037
    _assert_read_only(sql_037)

    assert "to_regclass('public.agent_signals')" in sql_047
    assert "pg_policies" in sql_047
    assert "pg_roles" in sql_047
    assert "is_verified_agent" in sql_047
    _assert_read_only(sql_047)

    for sql, table_name in (
        (sql_049, "lead_status_transitions"),
        (sql_050, "verified_commercial_leads"),
        (sql_051, "verified_commercial_leads"),
    ):
        assert "to_regclass" in sql
        assert f"public.{table_name}" in sql
        assert "pg_policies" in sql
        assert "role_table_grants" in sql
        assert "pg_roles" in sql
        _assert_read_only(sql)

    assert "from_status" in sql_049 and "to_status" in sql_049
    assert "qualification_status" in sql_050 and "region_status" in sql_050
    assert "evidence_provenance" in sql_051 and "qualification_score" in sql_051
