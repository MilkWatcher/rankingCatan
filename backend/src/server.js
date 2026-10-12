const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const db = require('./db');
const auth = require('./auth');
const { updateGameRatings } = require('./glicko');

// The site can live under a sub-path, e.g. BASE_PATH=/rankingcatan for sojumilk.ie/rankingcatan.
// Empty (the default) serves it from the root, as in local development.
const BASE_PATH = (process.env.BASE_PATH || '').replace(/\/+$/, '');

const UPLOADS_DIR = process.env.DATA_DIR
  ? path.join(process.env.DATA_DIR, 'uploads')
  : path.join(__dirname, '..', 'uploads');
const PLAYER_PHOTOS_DIR = path.join(UPLOADS_DIR, 'players');
const GAME_PHOTOS_DIR = path.join(UPLOADS_DIR, 'games');
// The design document lives in the project root; the Documentation page renders it
const DESIGN_DOC_PATH = path.join(__dirname, '..', '..', 'Ranking Catan v1.5 - Software Design Document - ___-1.pdf');

const server = express();
// Behind Fly's proxy (and Cloudflare), so req.secure reflects the visitor's https connection
server.set('trust proxy', true);

// Every route below is mounted at BASE_PATH
const app = express.Router();
app.use(cors());
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, '..', '..', 'frontend')));
app.use('/uploads', express.static(UPLOADS_DIR));
app.use(auth.attachUser);

// Used by Fly's health check
app.get('/healthz', (req, res) => res.json({ ok: true }));

app.get('/docs/design-document.pdf', (req, res) => {
  res.sendFile(DESIGN_DOC_PATH, (err) => {
    if (err && !res.headersSent) res.status(404).json({ error: 'The design document is missing' });
  });
});

// Photos arrive already cropped and re-encoded to JPEG by the browser (see frontend/common.js),
// so only JPEG data URLs are accepted. Returns a Buffer, or null if it isn't a JPEG.
function decodeJpegDataUrl(dataUrl) {
  const prefix = 'data:image/jpeg;base64,';
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith(prefix)) return null;
  const buffer = Buffer.from(dataUrl.slice(prefix.length), 'base64');
  if (buffer.length < 3 || buffer[0] !== 0xff || buffer[1] !== 0xd8 || buffer[2] !== 0xff) return null;
  return buffer;
}

function findPlayerByName(username) {
  return db.get(
    'SELECT id, username, password_hash FROM players WHERE username = ? COLLATE NOCASE',
    [username]
  );
}

function createPlayer({ username, pronouns, colorName, passwordHash = null }) {
  db.run(
    `INSERT INTO players (username, pronouns, color_name, password_hash)
     VALUES (?, ?, ?, ?)`,
    [username, pronouns || null, colorName || null, passwordHash]
  );
  const playerId = db.lastInsertId();
  db.run('INSERT INTO player_ratings (player_id) VALUES (?)', [playerId]);
  return playerId;
}

function cleanUsername(value) {
  return typeof value === 'string' ? value.trim() : '';
}

// ---------- AUTH ----------

app.post('/api/auth/signup', (req, res) => {
  const username = cleanUsername(req.body.username);
  const { password, pronouns, colorName } = req.body;

  if (!username) return res.status(400).json({ error: 'Pick a name to play under' });
  if (username.length > 24) return res.status(400).json({ error: 'Names can be at most 24 characters' });
  if (typeof password !== 'string' || password.length < auth.MIN_PASSWORD_LENGTH) {
    return res.status(400).json({ error: `Passwords need at least ${auth.MIN_PASSWORD_LENGTH} characters` });
  }

  const existing = findPlayerByName(username);
  let playerId;
  let claimed = false;

  if (existing && existing.password_hash) {
    return res.status(409).json({ error: 'That name already has an account. Sign in instead.' });
  } else if (existing) {
    // A guest added by someone else: signing up with the name takes it over, history included
    playerId = existing.id;
    claimed = true;
    db.run(
      `UPDATE players
       SET password_hash = ?,
           pronouns = COALESCE(?, pronouns),
           color_name = COALESCE(?, color_name)
       WHERE id = ?`,
      [auth.hashPassword(password), pronouns || null, colorName || null, playerId]
    );
  } else {
    playerId = createPlayer({ username, pronouns, colorName, passwordHash: auth.hashPassword(password) });
  }

  auth.startSession(req, res, playerId);
  const player = db.get('SELECT id, username FROM players WHERE id = ?', [playerId]);
  res.json({ user: player, claimed });
});

app.post('/api/auth/login', (req, res) => {
  const username = cleanUsername(req.body.username);
  const { password } = req.body;
  if (!username || typeof password !== 'string') {
    return res.status(400).json({ error: 'Enter your name and password' });
  }
  if (auth.isThrottled(username)) {
    return res.status(429).json({ error: 'Too many attempts. Try again in a few minutes.' });
  }

  const player = findPlayerByName(username);
  if (!player || !auth.verifyPassword(password, player.password_hash)) {
    auth.recordFailure(username);
    return res.status(401).json({ error: "That name and password don't match" });
  }

  auth.clearFailures(username);
  auth.startSession(req, res, player.id);
  res.json({ user: { id: player.id, username: player.username } });
});

app.post('/api/auth/logout', (req, res) => {
  auth.endSession(req, res);
  res.json({ ok: true });
});

app.get('/api/auth/me', (req, res) => {
  res.json({ user: req.user });
});

// ---------- PLAYERS ----------

// Guests: friends without an account, added by a signed-in member
app.post('/api/players', auth.requireAuth, (req, res) => {
  const username = cleanUsername(req.body.username);
  const { pronouns, colorName } = req.body;

  if (!username) return res.status(400).json({ error: 'Every player needs a name' });
  if (username.length > 24) return res.status(400).json({ error: 'Names can be at most 24 characters' });
  if (findPlayerByName(username)) return res.status(409).json({ error: 'That name is already taken' });

  const playerId = createPlayer({ username, pronouns, colorName });
  res.json({ playerId, username });
});

app.get('/api/players', (req, res) => {
  const players = db.all(
    `SELECT id, username, color_name, pronouns, profile_picture_url,
            password_hash IS NULL AS isGuest
     FROM players ORDER BY username COLLATE NOCASE`
  );
  res.json(players.map((p) => ({ ...p, isGuest: Boolean(p.isGuest) })));
});

// Members can change their own photo; any member can set a guest's photo
app.post('/api/players/:id/photo', auth.requireAuth, (req, res) => {
  const player = db.get(
    'SELECT id, profile_picture_url, password_hash FROM players WHERE id = ?',
    [req.params.id]
  );
  if (!player) return res.status(404).json({ error: 'Player not found' });
  if (player.password_hash && player.id !== req.user.id) {
    return res.status(403).json({ error: 'Only they can change their own photo' });
  }

  const buffer = decodeJpegDataUrl(req.body.dataUrl);
  if (!buffer) return res.status(400).json({ error: 'Photo must be a JPEG image' });

  fs.mkdirSync(PLAYER_PHOTOS_DIR, { recursive: true });
  const fileName = `${player.id}-${Date.now()}.jpg`;
  fs.writeFileSync(path.join(PLAYER_PHOTOS_DIR, fileName), buffer);

  // Remove the previous photo, but only if it lives in our uploads folder
  const old = player.profile_picture_url;
  if (old && old.startsWith('uploads/players/')) {
    fs.rm(path.join(PLAYER_PHOTOS_DIR, path.basename(old)), { force: true }, () => {});
  }

  const url = `uploads/players/${fileName}`;
  db.run('UPDATE players SET profile_picture_url = ? WHERE id = ?', [url, player.id]);
  res.json({ playerId: player.id, profilePictureUrl: url });
});

app.get('/api/players/:id', (req, res) => {
  const player = db.get(
    `SELECT p.id, p.username, p.pronouns, p.color_name, p.profile_picture_url,
            p.password_hash IS NULL AS isGuest,
            r.rating, r.rating_deviation, r.games_played, r.wins,
            r.total_vp, r.largest_army_wins, r.longest_road_wins
     FROM players p
     LEFT JOIN player_ratings r ON r.player_id = p.id
     WHERE p.id = ?`,
    [req.params.id]
  );

  if (!player) return res.status(404).json({ error: 'Player not found' });

  player.isGuest = Boolean(player.isGuest);
  player.winRate = player.games_played > 0 ? player.wins / player.games_played : 0;
  player.averageVp = player.games_played > 0 ? player.total_vp / player.games_played : 0;

  res.json(player);
});

// Every game a player was in, newest first, with the whole table's results
app.get('/api/players/:id/games', (req, res) => {
  const player = db.get('SELECT id FROM players WHERE id = ?', [req.params.id]);
  if (!player) return res.status(404).json({ error: 'Player not found' });

  const games = db.all(
    `SELECT g.id, g.created_at, g.board_difficulty, g.ptw, g.description, g.board_photo_url,
            lb.username AS logged_by_username,
            gr.placement, gr.final_vp, gr.largest_army, gr.longest_road,
            gr.rating_before, gr.rating_after
     FROM game_results gr
     JOIN games g ON g.id = gr.game_id
     LEFT JOIN players lb ON lb.id = g.logged_by
     WHERE gr.player_id = ?
     ORDER BY g.created_at DESC, g.id DESC`,
    [player.id]
  );

  res.json(games.map((game) => ({
    ...game,
    table: db.all(
      `SELECT p.id AS playerId, p.username, gr.placement, gr.final_vp
       FROM game_results gr JOIN players p ON p.id = gr.player_id
       WHERE gr.game_id = ?
       ORDER BY gr.placement`,
      [game.id]
    ),
  })));
});

// ---------- GAMES ----------

app.post('/api/games', auth.requireAuth, (req, res) => {
  const { boardDifficulty, ptw, description, results, boardPhoto } = req.body;

  if (!boardDifficulty || !ptw || !Array.isArray(results) || results.length < 2) {
    return res.status(400).json({ error: 'boardDifficulty, ptw, and at least 2 player results are required' });
  }
  if (boardDifficulty < 1 || boardDifficulty > 5) {
    return res.status(400).json({ error: 'boardDifficulty must be between 1 and 5' });
  }

  const photo = decodeJpegDataUrl(boardPhoto);
  if (!photo) return res.status(400).json({ error: 'A photo of the board is required' });

  // Check every player before writing anything
  const ids = results.map((r) => r.playerId);
  if (new Set(ids).size !== ids.length) {
    return res.status(400).json({ error: 'A player is listed twice' });
  }
  const ratingById = {};
  for (const id of ids) {
    const row = db.get('SELECT * FROM player_ratings WHERE player_id = ?', [id]);
    if (!row) return res.status(400).json({ error: `Unknown player ${id}` });
    ratingById[id] = row;
  }

  // Sort by VP descending to assign placements (Section 4.3.2: ties share placement/score)
  const sorted = [...results].sort((a, b) => b.finalVp - a.finalVp);

  db.run(
    'INSERT INTO games (board_difficulty, ptw, description, logged_by) VALUES (?, ?, ?, ?)',
    [boardDifficulty, ptw, description || null, req.user.id]
  );
  const gameId = db.lastInsertId();

  fs.mkdirSync(GAME_PHOTOS_DIR, { recursive: true });
  fs.writeFileSync(path.join(GAME_PHOTOS_DIR, `${gameId}.jpg`), photo);
  db.run('UPDATE games SET board_photo_url = ? WHERE id = ?', [`uploads/games/${gameId}.jpg`, gameId]);

  const glickoInput = sorted.map((r) => ({
    playerId: r.playerId,
    finalVp: r.finalVp,
    rating: ratingById[r.playerId].rating,
    ratingDeviation: ratingById[r.playerId].rating_deviation,
    volatility: ratingById[r.playerId].volatility,
  }));

  const updated = updateGameRatings(glickoInput, ptw);
  const updatedById = Object.fromEntries(updated.map((u) => [u.playerId, u]));

  sorted.forEach((r, i) => {
    const placement = i + 1;
    const u = updatedById[r.playerId];

    db.run(
      `INSERT INTO game_results
         (game_id, player_id, final_vp, placement, largest_army, longest_road, rating_before, rating_after)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [gameId, r.playerId, r.finalVp, placement, r.largestArmy ? 1 : 0, r.longestRoad ? 1 : 0,
       ratingById[r.playerId].rating, u.rating]
    );

    const isWin = placement === 1 ? 1 : 0;

    db.run(
      `UPDATE player_ratings
       SET rating = ?, rating_deviation = ?, volatility = ?,
           games_played = games_played + 1,
           wins = wins + ?,
           total_vp = total_vp + ?,
           largest_army_wins = largest_army_wins + ?,
           longest_road_wins = longest_road_wins + ?
       WHERE player_id = ?`,
      [u.rating, u.ratingDeviation, u.volatility, isWin, r.finalVp,
       r.largestArmy ? 1 : 0, r.longestRoad ? 1 : 0, r.playerId]
    );
  });

  res.json({ gameId, placements: sorted.map((r, i) => ({ playerId: r.playerId, placement: i + 1 })) });
});

app.get('/api/games', (req, res) => {
  const games = db.all('SELECT * FROM games ORDER BY created_at DESC');
  const withResults = games.map((game) => {
    const results = db.all(
      `SELECT gr.*, p.username FROM game_results gr
       JOIN players p ON p.id = gr.player_id
       WHERE gr.game_id = ?
       ORDER BY gr.placement`,
      [game.id]
    );
    return { ...game, results };
  });
  res.json(withResults);
});

// ---------- LEADERBOARD ----------

app.get('/api/leaderboard', (req, res) => {
  const rows = db.all(
    `SELECT p.id AS playerId, p.username, p.color_name, p.profile_picture_url,
            r.rating, r.rating_deviation, r.volatility,
            r.games_played, r.wins, r.total_vp,
            r.largest_army_wins, r.longest_road_wins
     FROM player_ratings r
     JOIN players p ON p.id = r.player_id
     ORDER BY r.rating DESC`
  );

  const leaderboard = rows.map((row) => ({
    ...row,
    winRate: row.games_played > 0 ? row.wins / row.games_played : 0,
    averageVp: row.games_played > 0 ? row.total_vp / row.games_played : 0,
  }));

  res.json(leaderboard);
});

// Body-parser errors (oversized or malformed JSON) as JSON instead of an HTML stack trace
app.use((err, req, res, next) => {
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'That upload is too large' });
  }
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON body' });
  }
  next(err);
});

// ---------- START ----------

const PORT = process.env.PORT || 5000;

if (BASE_PATH) {
  // "/rankingcatan" without the slash would break the pages' relative links
  server.use((req, res, next) => {
    if (req.path === BASE_PATH || req.path === '/') {
      const query = req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : '';
      return res.redirect(301, `${BASE_PATH}/${query}`);
    }
    next();
  });
}
server.use(BASE_PATH || '/', app);

db.init().then(() => {
  server.listen(PORT, () => {
    console.log(`Ranking Catan running on http://localhost:${PORT}${BASE_PATH}/`);
  });
});
