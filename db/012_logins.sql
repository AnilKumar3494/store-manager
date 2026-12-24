-- Logins and roles (dev-logins, 2026-12-24).
-- users: the old prototype's table is reused (id, username, password_hash, name, role, active, created_at); this adds
-- what the new sign-in needs. Roles: admin (sees everything, approves changes, manages users) | manager (limited).
-- Passwords are stored as "scrypt$<salt>$<hash>" (Node's crypto, no extra package); the old prototype's one user
-- ("store", an old-style hash that cannot sign in here) is made inactive and kept.
CREATE TABLE IF NOT EXISTS users (
  id            serial PRIMARY KEY,
  username      text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  name          text,
  role          text NOT NULL DEFAULT 'manager',
  active        boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone        text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_at timestamptz; -- the last request from any of the user's devices
ALTER TABLE users ADD COLUMN IF NOT EXISTS created_by   int;
ALTER TABLE users ALTER COLUMN role SET DEFAULT 'manager';
UPDATE users SET role = 'manager' WHERE role = 'store_manager';
UPDATE users SET role = 'admin' WHERE role = 'super_admin';
UPDATE users SET active = false WHERE password_hash NOT LIKE 'scrypt$%' AND active;
-- usernames are matched without regard to capitals
CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower ON users (lower(username));

-- One row per signed-in device. The app keeps the token; only its SHA-256 is stored, so a copy of the database
-- cannot be used to sign in. Signing out (or an admin resetting the password / making the user inactive) revokes it.
CREATE TABLE IF NOT EXISTS sessions (
  id           serial PRIMARY KEY,
  user_id      int NOT NULL REFERENCES users(id),
  token_hash   text NOT NULL UNIQUE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  revoked_at   timestamptz,
  ip           text,
  user_agent   text
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions(user_id);

-- Every sign-in try, right or wrong (who is using the app, from where; wrong passwords show up here too).
CREATE TABLE IF NOT EXISTS login_events (
  id         serial PRIMARY KEY,
  ts         timestamptz NOT NULL DEFAULT now(),
  username   text,
  user_id    int,
  ok         boolean NOT NULL,
  ip         text,
  user_agent text
);
CREATE INDEX IF NOT EXISTS login_events_user_idx ON login_events(user_id);

-- who made each change: audit_log.user_id already exists; an index for "Saved by" lookups
CREATE INDEX IF NOT EXISTS audit_log_entity_idx ON audit_log(entity, entity_id);
