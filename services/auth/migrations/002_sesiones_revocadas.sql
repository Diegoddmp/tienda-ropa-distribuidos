CREATE TABLE sesiones_revocadas (
    id UUID PRIMARY KEY,
    expira_en TIMESTAMPTZ NOT NULL
);
CREATE INDEX idx_sesiones_revocadas_expiracion ON sesiones_revocadas (expira_en);
