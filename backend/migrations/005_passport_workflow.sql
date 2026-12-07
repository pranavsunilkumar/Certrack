BEGIN;
ALTER TABLE rule_sets ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;
CREATE TABLE IF NOT EXISTS passport_rule_versions (
 rule_set_id uuid REFERENCES rule_sets(id), version integer NOT NULL, definition jsonb NOT NULL,
 published_by uuid REFERENCES users(id), published_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(rule_set_id,version)
);
ALTER TABLE claims ADD COLUMN IF NOT EXISTS rule_version integer NOT NULL DEFAULT 1,
 ADD COLUMN IF NOT EXISTS intake_stage text CHECK(intake_stage IN ('planned','proof','review')),
 ADD COLUMN IF NOT EXISTS category_cap integer, ADD COLUMN IF NOT EXISTS minimum_hours integer;
CREATE TABLE IF NOT EXISTS claim_files (
 id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), claim_id uuid NOT NULL REFERENCES claims(id),
 certificate_id uuid REFERENCES certificates(id), file_url text, file_name text, file_type text,
 file_hash text, created_at timestamptz NOT NULL DEFAULT now(), CHECK(file_url IS NOT NULL OR certificate_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS passport_proof_hash ON claim_files(file_hash);
CREATE TABLE IF NOT EXISTS passport_statements (
 code uuid PRIMARY KEY DEFAULT uuid_generate_v4(), user_id uuid NOT NULL REFERENCES users(id),
 signature text NOT NULL, rule_version integer NOT NULL, issued_at timestamptz NOT NULL DEFAULT now()
);
CREATE OR REPLACE FUNCTION protect_passport_ledger() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Ledger entries are permanent. Record a reversal instead.';
END;
$$;
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid='points_ledger'::regclass AND tgname='passport_ledger_immutable') THEN
    CREATE TRIGGER passport_ledger_immutable BEFORE UPDATE OR DELETE ON points_ledger
    FOR EACH ROW EXECUTE FUNCTION protect_passport_ledger();
  END IF;
END;
$$;
ALTER TABLE certificates ALTER COLUMN is_public SET DEFAULT false;
COMMIT;
