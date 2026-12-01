-- Global invoice numbering (gap-tolerant, never reused).
CREATE SEQUENCE IF NOT EXISTS invoice_number_seq START 1;
GRANT USAGE, SELECT ON SEQUENCE invoice_number_seq TO samay_app, samay_platform;
