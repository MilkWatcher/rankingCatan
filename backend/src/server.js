const express = require('express');
const cors = require('cors');
const path = require('path');
const db = require('./db');
const { updateGameRatings } = require('./glicko');

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '..', '..', 'frontend')));

// ---------- PLAYERS ----------

app.post('/api/players', (req, res) => {
  const { username, pronouns, birthday, colorName } = req.body;

  if (!username) {
    return res.status(400).json({ error: 'username is required' });
  }

  const existing = db.get('SELECT id FROM players WHERE username = ?', [username]);
  if (existing) {
    return res.status(409).json({ error: 'Username already in use' });
  }

  db.run(
    `INSERT INTO players (username, pronouns, birthday, color_name)
     VALUES (?, ?, ?, ?)`,
    [username, pronouns || null, birthday || null, colorName || null]
  );

  const playerId = db.lastInsertId();

  db.run(`INSERT INTO player_ratings (player_id) VALUES (?)`, [playerId]);

  res.json({ playerId, username });
});

app.get('/api/players', (req, res) => {
  const players = db.all('SELECT id, username, color_name, pronouns FROM players ORDER BY username');
  res.json(players);
});

app.get('/api/players/:id', (req, res) => {
  const player = db.get(
    `SELECT p.id, p.username, p.pronouns, p.birthday, p.color_name, p.profile_picture_url,
            r.rating, r.rating_deviation, r.volatility, r.games_played, r.wins,
            r.total_vp, r.largest_army_wins, r.longest_road_wins
     FROM players p
     LEFT JOIN player_ratings r ON r.player_id = p.id
     WHERE p.id = ?`,
    [req.params.id]
  );

  if (!player) return res.status(404).json({ error: 'Player not found' });

  player.winRate = player.games_played > 0 ? player.wins / player.games_played : 0;
  player.averageVp = player.games_played > 0 ? player.total_vp / player.games_played : 0;

  res.json(player);
});

// ---------- GAMES ----------

app.post('/api/games', (req, res) => {
  const { boardDifficulty, ptw, description, results } = req.body;

  if (!boardDifficulty || !ptw || !Array.isArray(results) || results.length < 2) {
    return res.status(400).json({ error: 'boardDifficulty, ptw, and at least 2 player results are required' });
  }
  if (boardDifficulty < 1 || boardDifficulty > 5) {
    return res.status(400).json({ error: 'boardDifficulty must be between 1 and 5' });
  }

  // Sort by VP descending to assign placements (Section 4.3.2: ties share placement/score)
  const sorted = [...results].sort((a, b) => b.finalVp - a.finalVp);

  db.run(
    `INSERT INTO games (board_difficulty, ptw, description) VALUES (?, ?, ?)`,
    [boardDifficulty, ptw, description || null]
  );
  const gameId = db.lastInsertId();

  // Fetch current ratings for all participating players
  const ratingRows = sorted.map((r) => {
    const row = db.get('SELECT * FROM player_ratings WHERE player_id = ?', [r.playerId]);
    if (!row) throw new Error(`Player ${r.playerId} has no rating record`);
    return row;
  });

  const glickoInput = sorted.map((r, i) => ({
    playerId: r.playerId,
    finalVp: r.finalVp,
    rating: ratingRows[i].rating,
    ratingDeviation: ratingRows[i].rating_deviation,
    volatility: ratingRows[i].volatility,
  }));

  const updated = updateGameRatings(glickoInput, ptw);
  const updatedById = Object.fromEntries(updated.map((u) => [u.playerId, u]));

  sorted.forEach((r, i) => {
    const placement = i + 1;

    db.run(
      `INSERT INTO game_results (game_id, player_id, final_vp, placement, largest_army, longest_road)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [gameId, r.playerId, r.finalVp, placement, r.largestArmy ? 1 : 0, r.longestRoad ? 1 : 0]
    );

    const u = updatedById[r.playerId];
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
    `SELECT p.id AS playerId, p.username, p.color_name,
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

// ---------- START ----------

const PORT = process.env.PORT || 5000;

db.init().then(() => {
  app.listen(PORT, () => {
    console.log(`Ranking Catan backend running on http://localhost:${PORT}`);
  });
});
