const initSqlJs = require('sql.js');
const fs = require('fs');
const path = require('path');

// DATA_DIR points at persistent storage in production (a Fly volume); locally it's backend/data
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const DB_PATH = path.join(DATA_DIR, 'rankingcatan.sqlite');

let SQL = null;
let db = null;
let lastId = null;

function save() {
  const data = db.export();
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  fs.writeFileSync(DB_PATH, Buffer.from(data));
}

async function init() {
  SQL = await initSqlJs();

  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    db = new SQL.Database(fileBuffer);
  } else {
    db = new SQL.Database();
  }

  db.run(`
    CREATE TABLE IF NOT EXISTS players (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      email TEXT UNIQUE,
      password_hash TEXT,
      pronouns TEXT,
      birthday TEXT,
      color_name TEXT,
      profile_picture_url TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS player_ratings (
      player_id INTEGER PRIMARY KEY,
      rating REAL NOT NULL DEFAULT 1500,
      rating_deviation REAL NOT NULL DEFAULT 350,
      volatility REAL NOT NULL DEFAULT 0.06,
      games_played INTEGER NOT NULL DEFAULT 0,
      wins INTEGER NOT NULL DEFAULT 0,
      total_vp INTEGER NOT NULL DEFAULT 0,
      largest_army_wins INTEGER NOT NULL DEFAULT 0,
      longest_road_wins INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (player_id) REFERENCES players(id)
    );

    CREATE TABLE IF NOT EXISTS games (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      board_difficulty INTEGER NOT NULL,
      ptw INTEGER NOT NULL,
      description TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS game_results (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      game_id INTEGER NOT NULL,
      player_id INTEGER NOT NULL,
      final_vp INTEGER NOT NULL,
      placement INTEGER NOT NULL,
      largest_army INTEGER NOT NULL DEFAULT 0,
      longest_road INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (game_id) REFERENCES games(id),
      FOREIGN KEY (player_id) REFERENCES players(id)
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      player_id INTEGER NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      expires_at TEXT NOT NULL,
      FOREIGN KEY (player_id) REFERENCES players(id)
    );
  `);

  // Columns added after the first release; existing databases are upgraded in place
  addColumnIfMissing('games', 'board_photo_url', 'TEXT');
  addColumnIfMissing('games', 'logged_by', 'INTEGER');
  addColumnIfMissing('game_results', 'rating_before', 'REAL');
  addColumnIfMissing('game_results', 'rating_after', 'REAL');

  // Photo addresses are stored relative ("uploads/..."), so the site works under any base path
  db.run("UPDATE players SET profile_picture_url = substr(profile_picture_url, 2) WHERE profile_picture_url LIKE '/uploads/%'");
  db.run("UPDATE games SET board_photo_url = substr(board_photo_url, 2) WHERE board_photo_url LIKE '/uploads/%'");

  save();
}

// SQLite has no "ADD COLUMN IF NOT EXISTS"
function addColumnIfMissing(table, column, type) {
  const columns = all(`PRAGMA table_info(${table})`).map((c) => c.name);
  if (!columns.includes(column)) {
    db.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }
}

// Run a write statement (INSERT/UPDATE/DELETE). Saves to disk after.
function run(sql, params = []) {
  db.run(sql, params);
  const stmt = db.prepare('SELECT last_insert_rowid() AS id');
  stmt.step();
  lastId = stmt.getAsObject().id;
  stmt.free();
  save();
}

// Get a single row
function get(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  let result = null;
  if (stmt.step()) {
    result = stmt.getAsObject();
  }
  stmt.free();
  return result;
}

// Get all matching rows
function all(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) {
    rows.push(stmt.getAsObject());
  }
  stmt.free();
  return rows;
}

// Get the last inserted row id (captured immediately after the last run(), before save() could reset it)
function lastInsertId() {
  return lastId;
}

module.exports = { init, run, get, all, lastInsertId };
