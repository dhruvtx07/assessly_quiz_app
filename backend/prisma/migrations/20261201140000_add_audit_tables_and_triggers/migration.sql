-- Audit tables + triggers (port of auth-service migrations 005–008).
-- The DB records old/new row values on UPDATE and DELETE; the app does NOTHING.
-- One audit table per protected entity: User, OAuthAccount, RefreshToken, EmailToken.

-- ── audit tables ─────────────────────────────────────────────────────────────
CREATE TABLE "users_audit" (
    "id" BIGSERIAL PRIMARY KEY,
    "record_id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "old_values" JSONB NOT NULL,
    "new_values" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "idx_users_audit_record" ON "users_audit"("record_id");

CREATE TABLE "oauth_accounts_audit" (
    "id" BIGSERIAL PRIMARY KEY,
    "record_id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "old_values" JSONB NOT NULL,
    "new_values" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "idx_oauth_accounts_audit_record" ON "oauth_accounts_audit"("record_id");

CREATE TABLE "refresh_tokens_audit" (
    "id" BIGSERIAL PRIMARY KEY,
    "record_id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "old_values" JSONB NOT NULL,
    "new_values" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "idx_refresh_tokens_audit_record" ON "refresh_tokens_audit"("record_id");

CREATE TABLE "email_tokens_audit" (
    "id" BIGSERIAL PRIMARY KEY,
    "record_id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "old_values" JSONB NOT NULL,
    "new_values" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "idx_email_tokens_audit_record" ON "email_tokens_audit"("record_id");

-- ── trigger functions (capture the full row) ────────────────────────────────
CREATE OR REPLACE FUNCTION users_audit_fn() RETURNS trigger AS $$
BEGIN
  IF (TG_OP = 'UPDATE') THEN
    INSERT INTO "users_audit" ("record_id", "action", "old_values", "new_values")
    VALUES (OLD."id", 'update', to_jsonb(OLD), to_jsonb(NEW));
    RETURN NEW;
  ELSIF (TG_OP = 'DELETE') THEN
    INSERT INTO "users_audit" ("record_id", "action", "old_values")
    VALUES (OLD."id", 'delete', to_jsonb(OLD));
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION oauth_accounts_audit_fn() RETURNS trigger AS $$
BEGIN
  IF (TG_OP = 'UPDATE') THEN
    INSERT INTO "oauth_accounts_audit" ("record_id", "action", "old_values", "new_values")
    VALUES (OLD."id", 'update', to_jsonb(OLD), to_jsonb(NEW));
    RETURN NEW;
  ELSIF (TG_OP = 'DELETE') THEN
    INSERT INTO "oauth_accounts_audit" ("record_id", "action", "old_values")
    VALUES (OLD."id", 'delete', to_jsonb(OLD));
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION refresh_tokens_audit_fn() RETURNS trigger AS $$
BEGIN
  IF (TG_OP = 'UPDATE') THEN
    INSERT INTO "refresh_tokens_audit" ("record_id", "action", "old_values", "new_values")
    VALUES (OLD."id", 'update', to_jsonb(OLD), to_jsonb(NEW));
    RETURN NEW;
  ELSIF (TG_OP = 'DELETE') THEN
    INSERT INTO "refresh_tokens_audit" ("record_id", "action", "old_values")
    VALUES (OLD."id", 'delete', to_jsonb(OLD));
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION email_tokens_audit_fn() RETURNS trigger AS $$
BEGIN
  IF (TG_OP = 'UPDATE') THEN
    INSERT INTO "email_tokens_audit" ("record_id", "action", "old_values", "new_values")
    VALUES (OLD."id", 'update', to_jsonb(OLD), to_jsonb(NEW));
    RETURN NEW;
  ELSIF (TG_OP = 'DELETE') THEN
    INSERT INTO "email_tokens_audit" ("record_id", "action", "old_values")
    VALUES (OLD."id", 'delete', to_jsonb(OLD));
    RETURN OLD;
  END IF;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

-- ── triggers ─────────────────────────────────────────────────────────────────
CREATE TRIGGER "users_audit_trigger"
AFTER UPDATE OR DELETE ON "User"
FOR EACH ROW EXECUTE FUNCTION users_audit_fn();

CREATE TRIGGER "oauth_accounts_audit_trigger"
AFTER UPDATE OR DELETE ON "OAuthAccount"
FOR EACH ROW EXECUTE FUNCTION oauth_accounts_audit_fn();

CREATE TRIGGER "refresh_tokens_audit_trigger"
AFTER UPDATE OR DELETE ON "RefreshToken"
FOR EACH ROW EXECUTE FUNCTION refresh_tokens_audit_fn();

CREATE TRIGGER "email_tokens_audit_trigger"
AFTER UPDATE OR DELETE ON "EmailToken"
FOR EACH ROW EXECUTE FUNCTION email_tokens_audit_fn();
