from pathlib import Path


ROOT = Path(__file__).resolve().parent


def test_creator_network_audit_sql_artifacts_are_present_and_read_only():
    review = ROOT / "supabase" / "review"
    sql_025 = (review / "025_swarm_invitations_status_audit.sql").read_text(encoding="utf-8")
    sql_026 = (review / "026_affiliate_links_and_conversions_audit.sql").read_text(encoding="utf-8")
    sql_028 = (review / "028_schema_and_trigger_verification.sql").read_text(encoding="utf-8")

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
