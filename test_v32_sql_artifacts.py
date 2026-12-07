from pathlib import Path


ROOT = Path(__file__).resolve().parent
REVIEW = ROOT / "supabase" / "review"


def _read(name: str) -> str:
    return (REVIEW / name).read_text(encoding="utf-8")


def test_creator_network_audit_sql_artifacts_are_present_and_read_only():
    # Test artifacts actually present in this PR. Do not fabricate or require
    # unreviewed migration files 021-024 or the deliberately held migration 027.
    sql_025 = _read("025_swarm_invitations_status_audit.sql")
    sql_026 = _read("026_affiliate_links_and_conversions_audit.sql")
    sql_028 = _read("028_schema_and_trigger_verification.sql")
    sql_029 = _read("029_under_review_queue_age.sql")
    sql_030 = _read("030_evidence_pending_queue_age.sql")

    assert "to_regclass" in sql_025
    assert "GROUP BY" in sql_025
    assert "REVOKE " not in sql_025.upper()
    assert "GRANT " not in sql_025.upper()

    assert "public.referral_links" in sql_026
    assert "public.conversions" in sql_026
    assert "public.affiliate_links" not in sql_026
    assert "public.affiliate_conversions" not in sql_026
    assert "FULL OUTER JOIN" in sql_026
    assert "commission_amount" not in sql_026.lower()
    assert "REVOKE " not in sql_026.upper()
    assert "GRANT " not in sql_026.upper()

    assert "information_schema.columns" in sql_028
    assert "pg_trigger" in sql_028
    assert "pg_constraint" in sql_028
    assert "to_regclass" in sql_028

    for sql in (sql_029, sql_030):
        assert "public.verified_commercial_leads" in sql
        assert "ORDER BY vcl.updated_at ASC" in sql
        assert "REVOKE " not in sql.upper()
        assert "GRANT " not in sql.upper()
        assert "INSERT " not in sql.upper()
        assert "UPDATE " not in sql.upper()
        assert "DELETE " not in sql.upper()

    assert "qualification_status = 'under_review'" in sql_029
    assert "qualification_status = 'evidence_pending'" in sql_030
    assert "volume_evidence" in sql_030
