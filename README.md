# Ranking Catan

A leaderboard and rating system for Catan* game nights with my friends, using the [Glicko-2](https://en.wikipedia.org/wiki/Glicko_rating_system) rating algorithm to rank players across multiple games.

*Note: The Catan is being played with house rules, and may not follow the standard regulations of Catan.

## Features

- Log games with board difficulty, points-to-win, and per-player results (final VP, largest army, longest road)
- Glicko-2 ratings automatically recalculated after each game
- Player profiles with win rate, average VP, and rating history
- Leaderboard ranked by current rating

## Stack

- **Backend**: Node.js, Express, [sql.js](https://github.com/sql-js/sql.js) (SQLite compiled to WebAssembly, persisted to a file on disk)
- **Frontend**: Static HTML/JS, served directly by Express

## Getting Started

### Prerequisites

- Node.js 18+

### Install & Run

```bash
cd backend
npm install
npm start
```

The server starts on `http://localhost:5000` and serves the frontend from the same origin. Open `http://localhost:5000` in your browser.

The database file is created automatically at `backend/data/rankingcatan.sqlite` on first run.

## API

| Method | Endpoint             | Description                      |
| ------ | -------------------- | -------------------------------- |
| POST   | `/api/players`     | Create a player                  |
| GET    | `/api/players`     | List all players                 |
| GET    | `/api/players/:id` | Get a player's profile and stats |
| POST   | `/api/games`       | Log a game and update ratings    |
| GET    | `/api/games`       | List all games with results      |
| GET    | `/api/leaderboard` | Get players ranked by rating     |

## Status

This is a personal/in-development project. Authentication has intentionally been left out for now while core features are being built and tested — do not deploy this publicly without adding it.

## License

[MIT](LICENSE)
