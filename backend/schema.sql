BEGIN;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE TABLE IF NOT EXISTS users (
 id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), email text UNIQUE NOT NULL, name text NOT NULL,
 role text NOT NULL CHECK(role IN ('student','teacher','admin')), password_hash text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS student_profiles (
 user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, details jsonb NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS teacher_profiles (
 user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, details jsonb NOT NULL DEFAULT '{}'
);
CREATE TABLE IF NOT EXISTS institutes (
 id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), name text UNIQUE NOT NULL
);
CREATE TABLE IF NOT EXISTS certificates (
 id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 name text NOT NULL, organization text, link text, issue_date date, expiry_date date, credential_id text,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS leave_requests (
 id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 event_name text NOT NULL, type text NOT NULL, start_date date NOT NULL, end_date date NOT NULL CHECK(end_date>=start_date),
 proof text, notes text, status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
 approved_by uuid REFERENCES users(id) ON DELETE SET NULL, decided_at timestamptz, mail_sent boolean DEFAULT false NOT NULL,
 mail_sent_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS analytics_events (
 id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), user_id uuid REFERENCES users(id) ON DELETE SET NULL,
 kind text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS requests_owner ON leave_requests(user_id);
CREATE INDEX IF NOT EXISTS requests_status_time ON leave_requests(status, created_at DESC);
CREATE INDEX IF NOT EXISTS certificates_owner ON certificates(user_id);
CREATE INDEX IF NOT EXISTS events_kind_time ON analytics_events(kind,created_at);
COMMIT;

-- Feature schema, also available as an incremental migration.
BEGIN;
ALTER TABLE users ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;
-- Existing accounts predate email verification. Only new signups start unverified.
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT true;
ALTER TABLE users ALTER COLUMN email_verified SET DEFAULT false;
ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS department text NOT NULL DEFAULT '';
ALTER TABLE teacher_profiles ADD COLUMN IF NOT EXISTS department text NOT NULL DEFAULT '';
ALTER TABLE teacher_profiles ADD COLUMN IF NOT EXISTS is_hod boolean NOT NULL DEFAULT false;
UPDATE teacher_profiles SET department=details->>'department' WHERE department='' AND details->>'department' IS NOT NULL;
ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS file_url text, ADD COLUMN IF NOT EXISTS file_name text, ADD COLUMN IF NOT EXISTS file_size integer, ADD COLUMN IF NOT EXISTS file_type text, ADD COLUMN IF NOT EXISTS remark text, ADD COLUMN IF NOT EXISTS overridden_by uuid REFERENCES users(id), ADD COLUMN IF NOT EXISTS overridden_at timestamptz;
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS file_url text, ADD COLUMN IF NOT EXISTS file_name text, ADD COLUMN IF NOT EXISTS file_size integer, ADD COLUMN IF NOT EXISTS file_type text;
ALTER TABLE leave_requests DROP CONSTRAINT IF EXISTS leave_requests_status_check;
ALTER TABLE leave_requests ADD CONSTRAINT leave_requests_status_check CHECK(status IN ('pending','approved','rejected','withdrawn'));
CREATE TABLE IF NOT EXISTS account_tokens(token_hash text PRIMARY KEY,user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,purpose text NOT NULL,expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS refresh_tokens(token_hash text PRIMARY KEY,user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,family uuid NOT NULL,expires_at timestamptz NOT NULL,revoked_at timestamptz);
CREATE TABLE IF NOT EXISTS mail_queue(id bigserial PRIMARY KEY,recipient text NOT NULL,title text NOT NULL,body text NOT NULL,attempted_at timestamptz,sent boolean);
CREATE TABLE IF NOT EXISTS notifications(id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,type text NOT NULL,title text NOT NULL,body text NOT NULL,link text NOT NULL,read_at timestamptz,created_at timestamptz DEFAULT now());
CREATE INDEX IF NOT EXISTS notifications_owner_date ON notifications(user_id,created_at DESC);
CREATE TABLE IF NOT EXISTS audit_logs(id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),actor_id uuid REFERENCES users ON DELETE SET NULL,action text NOT NULL,entity text NOT NULL,entity_id uuid,meta jsonb,ip inet,created_at timestamptz DEFAULT now());
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}', ADD COLUMN IF NOT EXISTS deleted_at timestamptz, ADD COLUMN IF NOT EXISTS verify_code uuid NOT NULL DEFAULT uuid_generate_v4(), ADD COLUMN IF NOT EXISTS is_public boolean NOT NULL DEFAULT false;
ALTER TABLE certificates ADD COLUMN IF NOT EXISTS thumbnail_url text, ADD COLUMN IF NOT EXISTS thumbnail_type text, ADD COLUMN IF NOT EXISTS thumbnail_name text;
CREATE UNIQUE INDEX IF NOT EXISTS certificate_codes ON certificates(verify_code);
CREATE INDEX IF NOT EXISTS certificate_tags ON certificates USING gin(tags);
ALTER TABLE institutes ADD COLUMN IF NOT EXISTS day_limit integer NOT NULL DEFAULT 10, ADD COLUMN IF NOT EXISTS deleted_at timestamptz, ADD COLUMN IF NOT EXISTS event_types text[] NOT NULL DEFAULT ARRAY['Hackathon','Competition','Conference','Workshop','Sports','Leave','Other'];
ALTER TABLE leave_requests ADD COLUMN IF NOT EXISTS flags text[] NOT NULL DEFAULT '{}',ADD COLUMN IF NOT EXISTS balance_warning boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS reminders_sent(certificate_id uuid REFERENCES certificates ON DELETE CASCADE,expiry_date date,threshold integer,PRIMARY KEY(certificate_id,expiry_date,threshold));
ALTER TABLE student_profiles ADD COLUMN IF NOT EXISTS username text, ADD COLUMN IF NOT EXISTS portfolio_public boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS portfolio_usernames ON student_profiles(lower(username));
CREATE TABLE IF NOT EXISTS job_roles(id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),name text UNIQUE NOT NULL,skills text[] NOT NULL,certificates text[] NOT NULL,courses text[] NOT NULL);
CREATE TABLE IF NOT EXISTS courses_contests(id uuid PRIMARY KEY DEFAULT uuid_generate_v4(),title text NOT NULL,type text NOT NULL CHECK(type IN ('Course','Contest')),topic text,link text UNIQUE NOT NULL,deadline date,source text);
CREATE TABLE IF NOT EXISTS bookmarks(user_id uuid REFERENCES users ON DELETE CASCADE,item_id uuid REFERENCES courses_contests ON DELETE CASCADE,PRIMARY KEY(user_id,item_id));
CREATE OR REPLACE FUNCTION leave_balance(owner uuid,yr integer) RETURNS TABLE(used integer,day_limit integer) LANGUAGE SQL STABLE AS $balance$
 SELECT coalesce((SELECT sum(least(end_date,make_date(yr,12,31))-greatest(start_date,make_date(yr,1,1))+1) FROM leave_requests WHERE user_id=owner AND status='approved' AND start_date<=make_date(yr,12,31) AND end_date>=make_date(yr,1,1)),0)::int,coalesce((SELECT i.day_limit FROM student_profiles s JOIN institutes i ON i.name=s.details->>'institute' AND i.deleted_at IS NULL WHERE s.user_id=owner),10)
$balance$;
INSERT INTO job_roles(name,skills,certificates,courses) VALUES
('Software engineer',ARRAY['Programming','Algorithms','Git','SQL'],ARRAY['CS50 Certificate'],ARRAY['CS50x']),
('Data analyst',ARRAY['SQL','Statistics','Python','Visualization'],ARRAY['Google Data Analytics Professional Certificate'],ARRAY['Machine Learning Crash Course']),
('Frontend developer',ARRAY['HTML','CSS','JavaScript','Accessibility'],ARRAY['Responsive Web Design Certification'],ARRAY['Learn web development'])
ON CONFLICT(name) DO NOTHING;
INSERT INTO courses_contests(title,type,topic,link,source) VALUES
('CS50x','Course','Programming','https://cs50.harvard.edu/x/','Harvard University'),
('Machine Learning Crash Course','Course','Data science','https://developers.google.com/machine-learning/crash-course','Google'),
('Learn web development','Course','Web development','https://developer.mozilla.org/en-US/docs/Learn_web_development','MDN'),
('Programming contests','Contest','Programming','https://codeforces.com/contests','Codeforces'),
('Data science competitions','Contest','Data science','https://www.kaggle.com/competitions','Kaggle')
ON CONFLICT(link) DO NOTHING;
COMMIT;
CREATE TABLE IF NOT EXISTS contact_messages (
 id uuid PRIMARY KEY DEFAULT uuid_generate_v4(), name text NOT NULL, email text NOT NULL,
 message text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);

-- Activity Passport & Trust Engine (004)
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
