-- Up Migration

-- Las cuentas las crea la distribuidora con una contraseña temporal: el usuario debe cambiarla al entrar.
ALTER TABLE usuarios ADD COLUMN debe_cambiar_password BOOLEAN NOT NULL DEFAULT FALSE;

-- Cada inicio de sesión abre una "familia" de refresh tokens. En cada renovación el token se rota
-- (el anterior queda revocado). Si alguien presenta un token ya rotado, se revoca toda la familia
-- (señal de robo de token). La familia tiene un vencimiento absoluto.
ALTER TABLE refresh_tokens
  ADD COLUMN familia UUID NOT NULL DEFAULT gen_random_uuid(),
  ADD COLUMN familia_expira_en TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '30 days';
CREATE INDEX refresh_tokens_familia_idx ON refresh_tokens (familia);

-- Down Migration

DROP INDEX refresh_tokens_familia_idx;
ALTER TABLE refresh_tokens DROP COLUMN familia_expira_en, DROP COLUMN familia;
ALTER TABLE usuarios DROP COLUMN debe_cambiar_password;
