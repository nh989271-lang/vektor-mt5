CREATE TABLE IF NOT EXISTS config (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS fixtures (
  uid TEXT PRIMARY KEY,
  json TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  user_id TEXT PRIMARY KEY,
  uid TEXT,
  state TEXT NOT NULL,
  reason TEXT,
  last_step TEXT,
  checked_at TEXT,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS tickets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  status TEXT NOT NULL,
  message TEXT NOT NULL,
  last_step TEXT,
  screenshot_mime TEXT,
  screenshot_b64 TEXT,
  created_at TEXT NOT NULL,
  accepted_at TEXT,
  replied_at TEXT,
  closed_at TEXT,
  replies_json TEXT NOT NULL DEFAULT '[]',
  follow_ups_json TEXT NOT NULL DEFAULT '[]'
);

CREATE INDEX IF NOT EXISTS idx_tickets_user_status ON tickets (user_id, status);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  ticket_id TEXT,
  type TEXT,
  text TEXT,
  return_step TEXT,
  created_at TEXT,
  read INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications (user_id, created_at);

INSERT OR IGNORE INTO config (id, json) VALUES (
  1,
  '{"requirePartnerCode":true,"partnerCode":"99230","requireDeposit":false,"minDepositUsd":null,"accessSummary":"Гайды, чек-листы и сопровождение для партнёров Bybit, зарегистрированных через Vektor MT5."}'
);

INSERT OR IGNORE INTO fixtures (uid, json) VALUES
  ('10000001', '{"label":"Тест: доступ открыт","partnerRegistered":true,"depositUsd":0,"forceState":"accessible"}'),
  ('10000002', '{"label":"Тест: условия не выполнены","partnerRegistered":false,"depositUsd":0,"forceState":"conditions_not_met"}'),
  ('10000003', '{"label":"Тест: на проверке","partnerRegistered":true,"depositUsd":0,"forceState":"under_review"}'),
  ('10000004', '{"label":"Тест: временно нельзя проверить","partnerRegistered":true,"depositUsd":0,"forceState":"unavailable"}');
