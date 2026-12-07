BEGIN;

ALTER TABLE certificates
  ADD COLUMN IF NOT EXISTS trust_level text NOT NULL DEFAULT 'Self-declared' CHECK (trust_level IN ('Self-declared', 'Faculty-verified', 'Issuer-verified')),
  ADD COLUMN IF NOT EXISTS verified_by uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS verified_at timestamptz,
  ADD COLUMN IF NOT EXISTS revoked_by uuid REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS revoked_at timestamptz,
  ADD COLUMN IF NOT EXISTS revoke_reason text,
  ADD COLUMN IF NOT EXISTS file_hash text;

CREATE INDEX IF NOT EXISTS certificates_file_hash ON certificates(file_hash) WHERE file_hash IS NOT NULL;

ALTER TABLE student_profiles
  ADD COLUMN IF NOT EXISTS admission_batch text NOT NULL DEFAULT '2023',
  ADD COLUMN IF NOT EXISTS student_type text NOT NULL DEFAULT 'Regular',
  ADD COLUMN IF NOT EXISTS statement_code uuid NOT NULL DEFAULT uuid_generate_v4();

CREATE UNIQUE INDEX IF NOT EXISTS student_statement_codes ON student_profiles(statement_code);

CREATE TABLE IF NOT EXISTS rule_sets (
  id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  institution text NOT NULL,
  name text NOT NULL,
  admission_batch text NOT NULL DEFAULT 'All',
  student_type text NOT NULL DEFAULT 'Regular' CHECK (student_type IN ('Regular', 'Lateral Entry')),
  total_required integer NOT NULL DEFAULT 100 CHECK (total_required >= 0),
  group_minimums jsonb NOT NULL DEFAULT '{}',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rule_categories (
  id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  rule_set_id uuid NOT NULL REFERENCES rule_sets(id) ON DELETE CASCADE,
  group_name text NOT NULL,
  name text NOT NULL,
  points_by_level jsonb NOT NULL DEFAULT '{}',
  cap integer NOT NULL DEFAULT 30 CHECK (cap >= 0),
  min_hours integer NOT NULL DEFAULT 0 CHECK (min_hours >= 0),
  required_evidence text NOT NULL DEFAULT 'Certificate or attendance proof'
);

CREATE TABLE IF NOT EXISTS claims (
  id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rule_set_id uuid NOT NULL REFERENCES rule_sets(id) ON DELETE RESTRICT,
  category_id uuid NOT NULL REFERENCES rule_categories(id) ON DELETE RESTRICT,
  title text NOT NULL,
  organization text NOT NULL DEFAULT '',
  level text NOT NULL,
  start_date date,
  end_date date,
  hours integer NOT NULL DEFAULT 0 CHECK (hours >= 0),
  file_url text,
  file_name text,
  file_size integer,
  file_type text,
  file_hash text,
  certificate_id uuid REFERENCES certificates(id) ON DELETE SET NULL,
  leave_request_id uuid REFERENCES leave_requests(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'revoked')),
  trust_level text NOT NULL DEFAULT 'Self-declared' CHECK (trust_level IN ('Self-declared', 'Faculty-verified', 'Issuer-verified')),
  points_claimed integer NOT NULL DEFAULT 0,
  points_awarded integer NOT NULL DEFAULT 0,
  flags text[] NOT NULL DEFAULT '{}',
  remark text,
  verified_by uuid REFERENCES users(id) ON DELETE SET NULL,
  verified_at timestamptz,
  revoked_by uuid REFERENCES users(id) ON DELETE SET NULL,
  revoked_at timestamptz,
  revoke_reason text,
  is_backfill boolean NOT NULL DEFAULT false,
  verify_code uuid NOT NULL DEFAULT uuid_generate_v4(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS claims_owner ON claims(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS claims_status ON claims(status, created_at DESC);
CREATE INDEX IF NOT EXISTS claims_file_hash ON claims(file_hash) WHERE file_hash IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS claims_verify_code ON claims(verify_code);

CREATE TABLE IF NOT EXISTS points_ledger (
  id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  claim_id uuid NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  category_id uuid NOT NULL REFERENCES rule_categories(id) ON DELETE RESTRICT,
  points_delta integer NOT NULL,
  reason text NOT NULL,
  verifier_id uuid REFERENCES users(id) ON DELETE SET NULL,
  verifier_name text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ledger_owner ON points_ledger(user_id, created_at DESC);


COMMIT;
