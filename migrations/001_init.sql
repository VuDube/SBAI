-- SBAI Studio — D1 migration 001 (H.1)
-- Retention: expires_at = 90 d (clean) / 30 d (adult raw-text) — swept by /api/admin/health (C.6.4).

CREATE TABLE IF NOT EXISTS generations (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('safe','adult')),
  provider TEXT NOT NULL,
  model TEXT,
  prompt_hash TEXT NOT NULL,
  prompt_text TEXT,                      -- NULL unless AUDIT_RAW_TEXT=on (C.6.4)
  negative_prompt TEXT,
  seed INTEGER,
  nsfw INTEGER NOT NULL DEFAULT 0,
  consent INTEGER NOT NULL DEFAULT 1,
  ip_hash TEXT,
  output_hash TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  red_flag INTEGER NOT NULL DEFAULT 0,   -- firewall hit (tier id in error)
  error TEXT,
  expires_at TEXT                        -- 90d clean / 30d adult raw-text (C.6.4)
);
CREATE INDEX IF NOT EXISTS idx_gen_created ON generations(created_at);
CREATE INDEX IF NOT EXISTS idx_gen_expires ON generations(expires_at);

CREATE TABLE IF NOT EXISTS takedowns (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  reporter_email TEXT,
  target_ref TEXT,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'open',   -- open → flagged (cron M.3)
  due_at TEXT NOT NULL                   -- created_at + 48h (C.5)
);
CREATE INDEX IF NOT EXISTS idx_takedown_due ON takedowns(due_at);

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,                  -- ip_hash + bucket
  window_start INTEGER NOT NULL,
  count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS prompt_blocks (
  prompt_hash TEXT PRIMARY KEY,          -- operator-blocked prompt hashes (C.5.4)
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL
);
