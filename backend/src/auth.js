// Accounts: scrypt password hashes (built into Node, no native build step) and
// cookie sessions stored as hashed tokens in the `sessions` table.
const crypto = require('crypto');
const db = require('./db');

const COOKIE_NAME = 'rc_session';
const SESSION_DAYS = 30;
const MIN_PASSWORD_LENGTH = 8;

// ---------- Passwords ----------

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `scrypt$${salt.toString('base64')}$${hash.toString('base64')}`;
}

function verifyPassword(password, stored) {
  if (typeof stored !== 'string') return false;
  const [scheme, saltB64, hashB64] = stored.split('$');
  if (scheme !== 'scrypt' || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = crypto.scryptSync(password, Buffer.from(saltB64, 'base64'), expected.length);
  return crypto.timingSafeEqual(actual, expected);
}

// ---------- Sessions ----------

const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');

function parseCookies(header = '') {
  const cookies = {};
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const name = part.slice(0, eq).trim();
    try {
      cookies[name] = decodeURIComponent(part.slice(eq + 1).trim());
    } catch {
      // ignore malformed cookie values
    }
  }
  return cookies;
}

// Scoped to the app's base path so the cookie never reaches the rest of the domain
const COOKIE_PATH = (process.env.BASE_PATH || '').replace(/\/+$/, '') || '/';

function cookieAttributes(req, maxAgeSeconds) {
  // req.secure honours X-Forwarded-Proto because the server trusts its proxy
  return `Path=${COOKIE_PATH}; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${req.secure ? '; Secure' : ''}`;
}

function startSession(req, res, playerId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  db.run(
    'INSERT INTO sessions (token_hash, player_id, expires_at) VALUES (?, ?, ?)',
    [sha256(token), playerId, expires.toISOString()]
  );
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=${token}; ${cookieAttributes(req, SESSION_DAYS * 24 * 60 * 60)}`);
}

function endSession(req, res) {
  const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
  if (token) db.run('DELETE FROM sessions WHERE token_hash = ?', [sha256(token)]);
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; ${cookieAttributes(req, 0)}`);
}

// Sets req.user = { id, username } when the request carries a valid session.
function attachUser(req, res, next) {
  req.user = null;
  const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
  if (token) {
    const row = db.get(
      `SELECT p.id, p.username, s.expires_at
       FROM sessions s JOIN players p ON p.id = s.player_id
       WHERE s.token_hash = ?`,
      [sha256(token)]
    );
    if (row && new Date(row.expires_at) > new Date()) {
      req.user = { id: row.id, username: row.username };
    }
  }
  next();
}

function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Sign in first' });
  next();
}

// ---------- Login throttle (per username, in memory) ----------

const FAILED_LIMIT = 10;
const FAILED_WINDOW_MS = 15 * 60 * 1000;
const failures = new Map();

function isThrottled(username) {
  const entry = failures.get(username.toLowerCase());
  if (!entry) return false;
  if (Date.now() - entry.first > FAILED_WINDOW_MS) {
    failures.delete(username.toLowerCase());
    return false;
  }
  return entry.count >= FAILED_LIMIT;
}

function recordFailure(username) {
  const key = username.toLowerCase();
  const entry = failures.get(key);
  if (!entry || Date.now() - entry.first > FAILED_WINDOW_MS) {
    failures.set(key, { first: Date.now(), count: 1 });
  } else {
    entry.count++;
  }
}

function clearFailures(username) {
  failures.delete(username.toLowerCase());
}

module.exports = {
  MIN_PASSWORD_LENGTH,
  hashPassword,
  verifyPassword,
  startSession,
  endSession,
  attachUser,
  requireAuth,
  isThrottled,
  recordFailure,
  clearFailures,
};
