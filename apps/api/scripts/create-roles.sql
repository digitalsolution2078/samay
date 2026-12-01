-- Run once per cluster as a superuser (psql -v app_password=... -v platform_password=... -v owner_password=... -f create-roles.sql).
-- samay_owner owns the schema and runs migrations. samay_app and samay_platform never get BYPASSRLS.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'samay_owner') THEN CREATE ROLE samay_owner LOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'samay_app') THEN CREATE ROLE samay_app LOGIN NOBYPASSRLS; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'samay_platform') THEN CREATE ROLE samay_platform LOGIN NOBYPASSRLS; END IF;
END $$;
ALTER ROLE samay_owner PASSWORD :'owner_password';
ALTER ROLE samay_app PASSWORD :'app_password';
ALTER ROLE samay_platform PASSWORD :'platform_password';
