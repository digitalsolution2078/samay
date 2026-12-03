-- Organization branding (paid feature "branding"): brand colour, logo, ID card template.

ALTER TABLE organizations
  ADD COLUMN IF NOT EXISTS brand_color text CHECK (brand_color ~ '^#[0-9A-F]{6}$'),
  ADD COLUMN IF NOT EXISTS id_card_template text NOT NULL DEFAULT 'classic'
    CHECK (id_card_template IN ('classic', 'modern', 'minimal', 'bold', 'wave', 'sidebar', 'himalaya', 'corporate', 'split', 'elegant'));

-- Logos are small images kept in the database so every deployment (VPS, serverless) can serve them without object storage.
CREATE TABLE IF NOT EXISTS org_logos (
  org_id uuid PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  content_type text NOT NULL CHECK (content_type IN ('image/png', 'image/jpeg', 'image/webp')),
  data bytea NOT NULL CHECK (octet_length(data) <= 262144),
  sha256 text NOT NULL,
  updated_by uuid REFERENCES users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE org_logos ENABLE ROW LEVEL SECURITY;
ALTER TABLE org_logos FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON org_logos;
CREATE POLICY tenant_isolation ON org_logos TO samay_app USING (org_id = app_org()) WITH CHECK (org_id = app_org());
DROP POLICY IF EXISTS platform_all ON org_logos;
CREATE POLICY platform_all ON org_logos TO samay_platform USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON org_logos TO samay_app, samay_platform;

INSERT INTO plan_features (plan_id, feature)
  SELECT id, 'branding' FROM plans WHERE code IN ('business', 'enterprise')
  ON CONFLICT DO NOTHING;
