-- SAMAY initial schema.
-- Tenant isolation: every tenant-owned table has org_id and FORCE ROW LEVEL SECURITY.
--   samay_app      : request-path role. Sees only rows where org_id = app_org() (set per transaction).
--   samay_platform : privileged role for super-admin + narrow cross-tenant lookups (token verification, join by code). Audited in code.
-- Roles are created by scripts/create-roles.sql (needs superuser); this migration only grants.

CREATE OR REPLACE FUNCTION app_org() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.org_id', true), '')::uuid $$;
CREATE OR REPLACE FUNCTION app_user() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;

CREATE OR REPLACE FUNCTION touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS
$$ BEGIN NEW.updated_at = now(); RETURN NEW; END $$;

-- ============================================================ identity (global)
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text,
  email_verified_at timestamptz,
  phone text,
  phone_verified_at timestamptz,
  password_hash text,
  full_name text NOT NULL DEFAULT '',
  avatar_url text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','deleted')),
  platform_role text CHECK (platform_role IN ('super_admin','support','billing')),
  failed_login_count int NOT NULL DEFAULT 0,
  locked_until timestamptz,
  last_login_at timestamptz,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_uq ON users (lower(email)) WHERE email IS NOT NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX users_phone_uq ON users (phone) WHERE phone IS NOT NULL AND deleted_at IS NULL;
CREATE TRIGGER users_touch BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE user_preferences (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  locale text NOT NULL DEFAULT 'en' CHECK (locale IN ('en','ne')),
  calendar text NOT NULL DEFAULT 'BS' CHECK (calendar IN ('BS','AD')),
  show_secondary_calendar boolean NOT NULL DEFAULT true,
  time_format text NOT NULL DEFAULT '12h' CHECK (time_format IN ('12h','24h')),
  numerals text NOT NULL DEFAULT 'auto' CHECK (numerals IN ('auto','latin','devanagari')),
  theme text NOT NULL DEFAULT 'system' CHECK (theme IN ('system','light','dark')),
  timezone text,
  quiet_hours jsonb,
  notification_prefs jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_org_id uuid,
  onboarding_completed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE auth_identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider text NOT NULL CHECK (provider IN ('google','apple')),
  subject text NOT NULL,
  email text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, subject)
);

CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  device_name text,
  platform text,
  ip inet,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz
);
CREATE INDEX sessions_user_idx ON sessions (user_id) WHERE revoked_at IS NULL;

CREATE TABLE otp_challenges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  purpose text NOT NULL CHECK (purpose IN ('login','verify_phone')),
  destination text NOT NULL,
  code_hash text NOT NULL,
  attempts int NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX otp_dest_idx ON otp_challenges (destination, created_at DESC);

CREATE TABLE email_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('verify_email','reset_password')),
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================ tenancy
CREATE TABLE organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  code text NOT NULL UNIQUE,
  logo_url text,
  timezone text NOT NULL DEFAULT 'Asia/Kathmandu',
  country text NOT NULL DEFAULT 'NP',
  default_calendar text NOT NULL DEFAULT 'BS' CHECK (default_calendar IN ('BS','AD')),
  weekly_off int[] NOT NULL DEFAULT '{6}',
  province text,
  address text,
  phone text,
  email text,
  pan_vat text,
  industry text,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','closed')),
  suspended_reason text,
  join_by_code_enabled boolean NOT NULL DEFAULT true,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER organizations_touch BEFORE UPDATE ON organizations FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  key text NOT NULL,
  name text NOT NULL,
  name_ne text,
  is_system boolean NOT NULL DEFAULT false,
  scope text NOT NULL CHECK (scope IN ('organization','branches','teams','self')),
  permissions text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, key)
);

-- employees is referenced by memberships; create structure tables first
CREATE TABLE branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  code text,
  address text,
  province text,
  phone text,
  qr_mode text NOT NULL DEFAULT 'dynamic' CHECK (qr_mode IN ('dynamic','static','disabled')),
  qr_secret text NOT NULL,
  qr_rotation_seconds int NOT NULL DEFAULT 30 CHECK (qr_rotation_seconds BETWEEN 10 AND 3600),
  qr_static_version int NOT NULL DEFAULT 1,
  allowed_networks cidr[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id)
);
CREATE TRIGGER branches_touch BEFORE UPDATE ON branches FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE branch_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  branch_id uuid NOT NULL,
  name text NOT NULL,
  lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90),
  lng double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  radius_m int NOT NULL CHECK (radius_m BETWEEN 10 AND 5000),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, branch_id) REFERENCES branches(org_id, id) ON DELETE CASCADE
);
CREATE INDEX branch_locations_branch_idx ON branch_locations (org_id, branch_id);

CREATE TABLE departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  parent_id uuid REFERENCES departments(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, name),
  UNIQUE (org_id, id)
);

CREATE TABLE teams (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  department_id uuid,
  branch_id uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, name),
  UNIQUE (org_id, id),
  FOREIGN KEY (org_id, department_id) REFERENCES departments(org_id, id),
  FOREIGN KEY (org_id, branch_id) REFERENCES branches(org_id, id)
);

CREATE TABLE shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('fixed','flexible','rotating','night','split','part_time')),
  segments jsonb NOT NULL DEFAULT '[]'::jsonb,
  workdays int[] NOT NULL DEFAULT '{0,1,2,3,4,5}',
  required_minutes int,
  flex_window jsonb,
  color text,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id)
);

CREATE TABLE attendance_policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  is_default boolean NOT NULL DEFAULT false,
  current_version int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id)
);
CREATE UNIQUE INDEX attendance_policies_default_uq ON attendance_policies (org_id) WHERE is_default;

CREATE TABLE attendance_policy_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  policy_id uuid NOT NULL,
  version int NOT NULL,
  config jsonb NOT NULL,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (policy_id, version),
  FOREIGN KEY (org_id, policy_id) REFERENCES attendance_policies(org_id, id) ON DELETE CASCADE
);

CREATE TABLE employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id uuid REFERENCES users(id),
  employee_code text NOT NULL,
  full_name text NOT NULL,
  photo_url text,
  phone text,
  email text,
  designation text,
  department_id uuid,
  branch_id uuid,
  team_id uuid,
  manager_id uuid,
  employment_type text NOT NULL DEFAULT 'full_time' CHECK (employment_type IN ('full_time','part_time','contract','intern','temporary')),
  joining_date date,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive','terminated')),
  working_mode text NOT NULL DEFAULT 'office' CHECK (working_mode IN ('office','remote','field')),
  shift_id uuid,
  attendance_policy_id uuid,
  emergency_contact jsonb,
  deactivated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, employee_code),
  UNIQUE (org_id, id),
  FOREIGN KEY (org_id, department_id) REFERENCES departments(org_id, id),
  FOREIGN KEY (org_id, branch_id) REFERENCES branches(org_id, id),
  FOREIGN KEY (org_id, team_id) REFERENCES teams(org_id, id),
  FOREIGN KEY (org_id, manager_id) REFERENCES employees(org_id, id),
  FOREIGN KEY (org_id, shift_id) REFERENCES shifts(org_id, id),
  FOREIGN KEY (org_id, attendance_policy_id) REFERENCES attendance_policies(org_id, id)
);
CREATE UNIQUE INDEX employees_user_uq ON employees (org_id, user_id) WHERE user_id IS NOT NULL;
CREATE INDEX employees_branch_idx ON employees (org_id, branch_id);
CREATE INDEX employees_status_idx ON employees (org_id, status);
CREATE INDEX employees_name_idx ON employees (org_id, lower(full_name));
CREATE TRIGGER employees_touch BEFORE UPDATE ON employees FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE employee_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('transfer','promotion','status','shift','created')),
  from_value jsonb,
  to_value jsonb,
  effective_date date NOT NULL DEFAULT current_date,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, employee_id) REFERENCES employees(org_id, id) ON DELETE CASCADE
);

CREATE TABLE shift_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  shift_id uuid NOT NULL,
  effective_from date NOT NULL,
  effective_to date,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, employee_id) REFERENCES employees(org_id, id) ON DELETE CASCADE,
  FOREIGN KEY (org_id, shift_id) REFERENCES shifts(org_id, id),
  CHECK (effective_to IS NULL OR effective_to >= effective_from)
);
CREATE INDEX shift_assignments_emp_idx ON shift_assignments (org_id, employee_id, effective_from);

CREATE TABLE employee_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  device_id text NOT NULL,
  platform text,
  model text,
  registered_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  UNIQUE (org_id, employee_id, device_id),
  FOREIGN KEY (org_id, employee_id) REFERENCES employees(org_id, id) ON DELETE CASCADE
);

CREATE TABLE employee_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  kind text NOT NULL,
  storage_key text NOT NULL,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  size_bytes int NOT NULL,
  uploaded_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, employee_id) REFERENCES employees(org_id, id) ON DELETE CASCADE
);

CREATE TABLE memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES roles(id),
  employee_id uuid,
  scope_branch_ids uuid[] NOT NULL DEFAULT '{}',
  scope_team_ids uuid[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','removed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, user_id),
  FOREIGN KEY (org_id, employee_id) REFERENCES employees(org_id, id) ON DELETE SET NULL (employee_id)
);
CREATE INDEX memberships_user_idx ON memberships (user_id);

CREATE TABLE invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email text,
  phone text,
  role_id uuid NOT NULL REFERENCES roles(id),
  employee_id uuid,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  max_uses int NOT NULL DEFAULT 1,
  use_count int NOT NULL DEFAULT 0,
  revoked_at timestamptz,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, employee_id) REFERENCES employees(org_id, id) ON DELETE CASCADE
);

CREATE TABLE join_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  decided_by uuid REFERENCES users(id),
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX join_requests_pending_uq ON join_requests (org_id, user_id) WHERE status = 'pending';

-- ============================================================ attendance
CREATE TABLE attendance_corrections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  work_date date NOT NULL,
  kind text NOT NULL CHECK (kind IN ('missed_check_in','missed_check_out','wrong_status','location_failure','offline_sync','wrong_shift','fieldwork','other')),
  target_event_id uuid,
  proposed jsonb NOT NULL,
  reason text NOT NULL,
  evidence_key text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  requested_by uuid NOT NULL REFERENCES users(id),
  decided_by uuid REFERENCES users(id),
  decided_at timestamptz,
  decision_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, employee_id) REFERENCES employees(org_id, id) ON DELETE CASCADE
);
CREATE INDEX corrections_status_idx ON attendance_corrections (org_id, status, created_at);

CREATE TABLE attendance_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  branch_id uuid,
  client_event_id uuid NOT NULL,
  type text NOT NULL CHECK (type IN ('check_in','check_out','break_start','break_end','field_check_in','field_check_out','remote_check_in','remote_check_out','manual_adjustment')),
  method text NOT NULL CHECK (method IN ('gps','geofence','qr','gps_qr','selfie','gps_selfie','face','web','manual','biometric')),
  working_mode text NOT NULL CHECK (working_mode IN ('office','remote','field')),
  occurred_at timestamptz NOT NULL,
  server_received_at timestamptz NOT NULL DEFAULT now(),
  device_recorded_at timestamptz,
  synced_at timestamptz,
  is_offline boolean NOT NULL DEFAULT false,
  clock_skew_s int,
  work_date date NOT NULL,
  lat double precision,
  lng double precision,
  accuracy_m real,
  location_captured_at timestamptz,
  location_redacted_at timestamptz,
  geofence_result text CHECK (geofence_result IN ('inside','outside','uncertain','no_geofence','not_required')),
  geofence_location_id uuid,
  distance_m real,
  verification_status text NOT NULL CHECK (verification_status IN ('verified','pending_sync','pending_review','rejected','corrected')),
  policy_id uuid,
  policy_version int,
  shift_id uuid,
  device_id text,
  auth_session_id uuid,
  ip inet,
  user_agent text,
  app_version text,
  risk_score int NOT NULL DEFAULT 0,
  risk_flags text[] NOT NULL DEFAULT '{}',
  risk_evidence jsonb NOT NULL DEFAULT '{}'::jsonb,
  qr_nonce text,
  selfie_key text,
  note text,
  visit_reference text,
  adjustment_of text CHECK (adjustment_of IN ('check_in','check_out','break_start','break_end')),
  supersedes_event_id uuid,
  correction_id uuid REFERENCES attendance_corrections(id),
  source_device_id uuid,
  reviewed_by uuid REFERENCES users(id),
  reviewed_at timestamptz,
  review_note text,
  created_by uuid REFERENCES users(id),
  UNIQUE (org_id, employee_id, client_event_id),
  FOREIGN KEY (org_id, employee_id) REFERENCES employees(org_id, id)
);
CREATE INDEX att_events_emp_time_idx ON attendance_events (org_id, employee_id, occurred_at DESC);
CREATE INDEX att_events_date_idx ON attendance_events (org_id, work_date);
CREATE INDEX att_events_review_idx ON attendance_events (org_id, verification_status) WHERE verification_status = 'pending_review';

-- Original attendance events are immutable. Only review decisions and retention redaction may change.
CREATE OR REPLACE FUNCTION attendance_events_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'attendance_events are append-only' USING ERRCODE = 'P0001';
  END IF;
  IF (to_jsonb(NEW) - ARRAY['verification_status','reviewed_by','reviewed_at','review_note','lat','lng','accuracy_m','location_redacted_at'])
     IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['verification_status','reviewed_by','reviewed_at','review_note','lat','lng','accuracy_m','location_redacted_at']) THEN
    RAISE EXCEPTION 'attendance_events original fields are immutable' USING ERRCODE = 'P0001';
  END IF;
  IF (NEW.lat IS DISTINCT FROM OLD.lat AND NEW.lat IS NOT NULL)
     OR (NEW.lng IS DISTINCT FROM OLD.lng AND NEW.lng IS NOT NULL)
     OR (NEW.accuracy_m IS DISTINCT FROM OLD.accuracy_m AND NEW.accuracy_m IS NOT NULL) THEN
    RAISE EXCEPTION 'location may only be redacted, not changed' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER attendance_events_guard BEFORE UPDATE OR DELETE ON attendance_events FOR EACH ROW EXECUTE FUNCTION attendance_events_guard();

CREATE TABLE qr_nonce_uses (
  org_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  nonce text NOT NULL,
  branch_id uuid NOT NULL,
  used_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, employee_id, nonce)
);

-- ============================================================ leave & holidays
CREATE TABLE leave_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  code text NOT NULL,
  name text NOT NULL,
  name_ne text,
  paid boolean NOT NULL DEFAULT true,
  annual_days numeric(5,1) NOT NULL DEFAULT 0,
  accrual text NOT NULL DEFAULT 'upfront' CHECK (accrual IN ('upfront','monthly','none')),
  carry_forward_max numeric(5,1),
  allow_half_day boolean NOT NULL DEFAULT true,
  allow_negative boolean NOT NULL DEFAULT false,
  count_non_working_days boolean NOT NULL DEFAULT false,
  document_required_after_days numeric(5,1),
  approval_levels int NOT NULL DEFAULT 1 CHECK (approval_levels BETWEEN 1 AND 3),
  color text,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, code),
  UNIQUE (org_id, id)
);

CREATE TABLE leave_balances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  leave_type_id uuid NOT NULL,
  period_start date NOT NULL,
  period_end date NOT NULL,
  entitled numeric(5,1),
  carried_forward numeric(5,1) NOT NULL DEFAULT 0,
  adjustment numeric(5,1) NOT NULL DEFAULT 0,
  UNIQUE (org_id, employee_id, leave_type_id, period_start),
  FOREIGN KEY (org_id, employee_id) REFERENCES employees(org_id, id) ON DELETE CASCADE,
  FOREIGN KEY (org_id, leave_type_id) REFERENCES leave_types(org_id, id) ON DELETE CASCADE
);

CREATE TABLE leave_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  leave_type_id uuid NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  start_half boolean NOT NULL DEFAULT false,
  end_half boolean NOT NULL DEFAULT false,
  days numeric(5,1) NOT NULL,
  reason text NOT NULL,
  document_key text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  current_level int NOT NULL DEFAULT 1,
  requested_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date),
  FOREIGN KEY (org_id, employee_id) REFERENCES employees(org_id, id) ON DELETE CASCADE,
  FOREIGN KEY (org_id, leave_type_id) REFERENCES leave_types(org_id, id)
);
CREATE INDEX leave_requests_emp_idx ON leave_requests (org_id, employee_id, start_date);
CREATE INDEX leave_requests_status_idx ON leave_requests (org_id, status);
CREATE TRIGGER leave_requests_touch BEFORE UPDATE ON leave_requests FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE leave_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  request_id uuid NOT NULL REFERENCES leave_requests(id) ON DELETE CASCADE,
  level int NOT NULL,
  approver_user_id uuid NOT NULL REFERENCES users(id),
  decision text NOT NULL CHECK (decision IN ('approved','rejected','cancelled')),
  note text,
  decided_at timestamptz NOT NULL DEFAULT now()
);

-- org_id NULL rows = platform-curated national/provincial catalogue (read-only to tenants; imported as drafts).
CREATE TABLE holidays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid REFERENCES organizations(id) ON DELETE CASCADE,
  branch_id uuid,
  date date NOT NULL,
  name text NOT NULL,
  name_ne text,
  kind text NOT NULL CHECK (kind IN ('national','provincial','organization','branch')),
  province text,
  is_optional boolean NOT NULL DEFAULT false,
  is_working_day boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published')),
  source text,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX holidays_org_date_idx ON holidays (org_id, date);

CREATE TABLE calendar_years (
  year int PRIMARY KEY CHECK (year BETWEEN 2000 AND 2200),
  month_days int[] NOT NULL CHECK (array_length(month_days, 1) = 12),
  source text NOT NULL,
  verified_by uuid REFERENCES users(id),
  verified_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================ commercial (platform-owned catalogue)
CREATE TABLE plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  name_ne text,
  monthly_price_paisa bigint,
  annual_price_paisa bigint,
  min_employees int NOT NULL DEFAULT 1,
  max_employees int,
  max_branches int,
  trial_days int NOT NULL DEFAULT 0,
  is_public boolean NOT NULL DEFAULT true,
  active boolean NOT NULL DEFAULT true,
  sort int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE plan_features (
  plan_id uuid NOT NULL REFERENCES plans(id) ON DELETE CASCADE,
  feature text NOT NULL,
  PRIMARY KEY (plan_id, feature)
);

CREATE TABLE subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE CASCADE,
  plan_id uuid NOT NULL REFERENCES plans(id),
  status text NOT NULL CHECK (status IN ('trialing','active','past_due','grace','expired','cancelled')),
  billing_cycle text NOT NULL DEFAULT 'monthly' CHECK (billing_cycle IN ('monthly','annual')),
  current_period_start timestamptz NOT NULL DEFAULT now(),
  current_period_end timestamptz,
  grace_until timestamptz,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER subscriptions_touch BEFORE UPDATE ON subscriptions FOR EACH ROW EXECUTE FUNCTION touch_updated_at();

CREATE TABLE payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  subscription_id uuid REFERENCES subscriptions(id),
  plan_id uuid REFERENCES plans(id),
  provider text NOT NULL CHECK (provider IN ('khalti','esewa','fonepay','bank_transfer')),
  amount_paisa bigint NOT NULL CHECK (amount_paisa > 0),
  currency text NOT NULL DEFAULT 'NPR',
  months int NOT NULL DEFAULT 1,
  status text NOT NULL DEFAULT 'initiated' CHECK (status IN ('initiated','pending','completed','failed','refunded','expired')),
  provider_ref text,
  provider_payload jsonb,
  failure_reason text,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE UNIQUE INDEX payments_provider_ref_uq ON payments (provider, provider_ref) WHERE provider_ref IS NOT NULL;

CREATE TABLE invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  number text NOT NULL UNIQUE,
  payment_id uuid REFERENCES payments(id),
  period_start date NOT NULL,
  period_end date NOT NULL,
  subtotal_paisa bigint NOT NULL,
  vat_paisa bigint NOT NULL DEFAULT 0,
  total_paisa bigint NOT NULL,
  buyer jsonb NOT NULL,
  seller jsonb NOT NULL,
  lines jsonb NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE enterprise_inquiries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid REFERENCES organizations(id) ON DELETE SET NULL,
  name text NOT NULL,
  email text NOT NULL,
  phone text,
  company text NOT NULL,
  employee_count int,
  message text,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','contacted','won','lost')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================ platform / integrations / misc
CREATE TABLE audit_logs (
  id bigserial PRIMARY KEY,
  org_id uuid,
  actor_user_id uuid,
  actor_kind text NOT NULL CHECK (actor_kind IN ('user','platform','api_key','system','device')),
  action text NOT NULL,
  target_type text,
  target_id text,
  justification text,
  ip inet,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_org_idx ON audit_logs (org_id, created_at DESC);

CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid REFERENCES organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  dedupe_key text,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX notifications_dedupe_uq ON notifications (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC);

CREATE TABLE push_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token text NOT NULL UNIQUE,
  platform text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  name text NOT NULL,
  prefix text NOT NULL UNIQUE,
  key_hash text NOT NULL,
  scopes text[] NOT NULL,
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE webhook_endpoints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  url text NOT NULL,
  secret text NOT NULL,
  events text[] NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE webhook_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  endpoint_id uuid NOT NULL REFERENCES webhook_endpoints(id) ON DELETE CASCADE,
  event text NOT NULL,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','delivered','failed')),
  attempts int NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_status_code int,
  last_error text,
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX webhook_deliveries_due_idx ON webhook_deliveries (next_attempt_at) WHERE status = 'pending';

CREATE TABLE jobs (
  id bigserial PRIMARY KEY,
  kind text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  run_at timestamptz NOT NULL DEFAULT now(),
  attempts int NOT NULL DEFAULT 0,
  max_attempts int NOT NULL DEFAULT 5,
  locked_at timestamptz,
  locked_by text,
  last_error text,
  done_at timestamptz,
  dedupe_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX jobs_due_idx ON jobs (run_at) WHERE done_at IS NULL;

CREATE TABLE support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid REFERENCES organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id),
  subject text NOT NULL,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','pending','resolved','closed')),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sos_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  message text,
  location_shared boolean NOT NULL DEFAULT false,
  lat double precision,
  lng double precision,
  accuracy_m real,
  delivered_count int NOT NULL DEFAULT 0,
  acknowledged_by uuid REFERENCES users(id),
  acknowledged_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, employee_id) REFERENCES employees(org_id, id) ON DELETE CASCADE,
  CHECK (location_shared OR (lat IS NULL AND lng IS NULL))
);

CREATE TABLE announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid REFERENCES organizations(id) ON DELETE CASCADE,
  title text NOT NULL,
  body text NOT NULL,
  published_at timestamptz,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE system_settings (key text PRIMARY KEY, value jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE feature_flags (key text PRIMARY KEY, enabled boolean NOT NULL DEFAULT false, rules jsonb NOT NULL DEFAULT '{}'::jsonb, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE app_versions (platform text PRIMARY KEY CHECK (platform IN ('android','ios')), min_supported text NOT NULL, latest text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE id_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  serial text NOT NULL,
  public_token text NOT NULL UNIQUE,
  valid_until date,
  revoked_at timestamptz,
  issued_by uuid REFERENCES users(id),
  issued_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, employee_id) REFERENCES employees(org_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX id_cards_active_uq ON id_cards (org_id, employee_id) WHERE revoked_at IS NULL;

CREATE TABLE certificates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  employee_id uuid NOT NULL,
  number text NOT NULL,
  public_token text NOT NULL UNIQUE,
  period_start date NOT NULL,
  period_end date NOT NULL,
  data jsonb NOT NULL,
  signatory jsonb,
  status text NOT NULL DEFAULT 'issued' CHECK (status IN ('issued','revoked')),
  issued_by uuid REFERENCES users(id),
  issued_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  supersedes_id uuid REFERENCES certificates(id),
  UNIQUE (org_id, number),
  FOREIGN KEY (org_id, employee_id) REFERENCES employees(org_id, id) ON DELETE CASCADE
);

CREATE TABLE devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  branch_id uuid,
  name text NOT NULL,
  vendor text NOT NULL,
  model text,
  serial text,
  key_prefix text NOT NULL UNIQUE,
  key_hash text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id),
  FOREIGN KEY (org_id, branch_id) REFERENCES branches(org_id, id)
);
CREATE TABLE device_user_map (
  org_id uuid NOT NULL,
  device_id uuid NOT NULL,
  device_user_id text NOT NULL,
  employee_id uuid NOT NULL,
  PRIMARY KEY (device_id, device_user_id),
  FOREIGN KEY (org_id, device_id) REFERENCES devices(org_id, id) ON DELETE CASCADE,
  FOREIGN KEY (org_id, employee_id) REFERENCES employees(org_id, id) ON DELETE CASCADE
);
CREATE TABLE device_sync_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id uuid NOT NULL,
  device_id uuid NOT NULL,
  received int NOT NULL,
  accepted int NOT NULL,
  duplicates int NOT NULL,
  rejected int NOT NULL,
  errors jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, device_id) REFERENCES devices(org_id, id) ON DELETE CASCADE
);

-- ============================================================ row level security
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'roles','branches','branch_locations','departments','teams','shifts','attendance_policies','attendance_policy_versions',
    'employees','employee_history','shift_assignments','employee_devices','employee_documents','invitations','join_requests',
    'attendance_corrections','attendance_events','qr_nonce_uses','leave_types','leave_balances','leave_requests','leave_approvals',
    'subscriptions','payments','invoices','api_keys','webhook_endpoints','webhook_deliveries','sos_events','id_cards','certificates',
    'devices','device_user_map','device_sync_logs'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I TO samay_app USING (org_id = app_org()) WITH CHECK (org_id = app_org())', t);
    EXECUTE format('CREATE POLICY platform_all ON %I TO samay_platform USING (true) WITH CHECK (true)', t);
  END LOOP;
END $$;

-- organizations: visible when it is the active org, or the user is a member, or the user created it (needed during creation).
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
-- Cross-org visibility (org switcher) applies ONLY when no org is active, so in-org queries can never see another tenant.
CREATE POLICY org_member_read ON organizations FOR SELECT TO samay_app
  USING (id = app_org() OR (app_org() IS NULL AND (created_by = app_user() OR id IN (SELECT org_id FROM memberships WHERE user_id = app_user() AND status = 'active'))));
CREATE POLICY org_create ON organizations FOR INSERT TO samay_app WITH CHECK (created_by = app_user());
CREATE POLICY org_update ON organizations FOR UPDATE TO samay_app USING (id = app_org()) WITH CHECK (id = app_org());
CREATE POLICY platform_all ON organizations TO samay_platform USING (true) WITH CHECK (true);

-- memberships: tenant rows + the user's own memberships across orgs (organization switcher).
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships FORCE ROW LEVEL SECURITY;
CREATE POLICY membership_tenant ON memberships TO samay_app USING (org_id = app_org()) WITH CHECK (org_id = app_org());
CREATE POLICY membership_self_read ON memberships FOR SELECT TO samay_app USING (app_org() IS NULL AND user_id = app_user());
CREATE POLICY platform_all ON memberships TO samay_platform USING (true) WITH CHECK (true);

-- roles: also readable for the user's own memberships (to show role names in the switcher).
CREATE POLICY roles_self_read ON roles FOR SELECT TO samay_app USING (app_org() IS NULL AND id IN (SELECT role_id FROM memberships WHERE user_id = app_user()));

-- holidays: tenant rows + platform catalogue (read-only).
ALTER TABLE holidays ENABLE ROW LEVEL SECURITY;
ALTER TABLE holidays FORCE ROW LEVEL SECURITY;
CREATE POLICY holidays_tenant ON holidays TO samay_app USING (org_id = app_org()) WITH CHECK (org_id = app_org());
CREATE POLICY holidays_catalog_read ON holidays FOR SELECT TO samay_app USING (org_id IS NULL AND status = 'published');
CREATE POLICY platform_all ON holidays TO samay_platform USING (true) WITH CHECK (true);

-- notifications: per user.
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications FORCE ROW LEVEL SECURITY;
-- Recipients read/update their own notifications; services may create notifications for other members of the active org.
CREATE POLICY notifications_read ON notifications FOR SELECT TO samay_app USING (user_id = app_user());
CREATE POLICY notifications_update ON notifications FOR UPDATE TO samay_app USING (user_id = app_user()) WITH CHECK (user_id = app_user());
CREATE POLICY notifications_insert ON notifications FOR INSERT TO samay_app WITH CHECK (org_id IS NULL OR org_id = app_org());
CREATE POLICY platform_all ON notifications TO samay_platform USING (true) WITH CHECK (true);

-- audit logs: tenants may insert for their org and read their own org's log; never update/delete.
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs FORCE ROW LEVEL SECURITY;
CREATE POLICY audit_tenant_read ON audit_logs FOR SELECT TO samay_app USING (org_id = app_org());
CREATE POLICY audit_tenant_insert ON audit_logs FOR INSERT TO samay_app WITH CHECK (org_id IS NULL OR org_id = app_org());
CREATE POLICY platform_all ON audit_logs TO samay_platform USING (true) WITH CHECK (true);

-- support tickets: per org / own.
ALTER TABLE support_tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE support_tickets FORCE ROW LEVEL SECURITY;
CREATE POLICY tickets_own ON support_tickets TO samay_app USING (org_id = app_org() OR (app_org() IS NULL AND user_id = app_user())) WITH CHECK (user_id = app_user() AND (org_id IS NULL OR org_id = app_org()));
CREATE POLICY platform_all ON support_tickets TO samay_platform USING (true) WITH CHECK (true);

-- ============================================================ grants
GRANT USAGE ON SCHEMA public TO samay_app, samay_platform;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO samay_app, samay_platform;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO samay_app, samay_platform;
-- The request-path role never touches the platform catalogue/admin tables directly.
REVOKE INSERT, UPDATE, DELETE ON plans, plan_features, calendar_years, feature_flags, system_settings, app_versions, jobs FROM samay_app;
REVOKE DELETE ON audit_logs FROM samay_app, samay_platform;
REVOKE UPDATE ON audit_logs FROM samay_app, samay_platform;
GRANT INSERT ON jobs TO samay_app;
