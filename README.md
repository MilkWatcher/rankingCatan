# Ranking Catan

A leaderboard and rating system for Catan* game nights with my friends, using the [Glicko-2](https://en.wikipedia.org/wiki/Glicko_rating_system) rating algorithm to rank players across multiple games.

*Note: The Catan is being played with house rules, and may not follow the standard regulations of Catan.

## Features

- Accounts: sign up, sign in, and add guest players for friends without an account (a guest's name can be claimed later by signing up with it)
- Log games with board difficulty, points-to-win, per-player results (final VP, largest army, longest road) and a required photo of the board
- Glicko-2 ratings recalculated after each game
- Player profiles with stats and a feed of every game played, including the board photo and rating change
- Standings ranked by current rating, with the top three as instax-style photos
- The software design document, viewable on the Documentation page

## Stack

- **Backend**: Node.js, Express, [sql.js](https://github.com/sql-js/sql.js) (SQLite compiled to WebAssembly, persisted to a file on disk). Passwords are hashed with Node's built-in scrypt; sessions are HttpOnly cookies.
- **Frontend**: Static HTML/CSS/JS served by Express, no build step. The Documentation page uses [pdf.js](https://mozilla.github.io/pdf.js/) from a CDN.

## Getting Started

### Prerequisites

- Node.js 18+

### Install & Run

```bash
cd backend
npm install
npm run dev
```

`npm run dev` restarts the server whenever a backend file changes. Use `npm start` to run it without that.

The server starts on `http://localhost:5000` and serves the frontend from the same origin.

The database is created automatically at `backend/data/rankingcatan.sqlite` on first run, and uploaded photos are stored in `backend/uploads/`.

### Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `5000` | Port to listen on |
| `BASE_PATH` | *(empty)* | Serve the site under a sub-path, e.g. `/rankingcatan` |
| `DATA_DIR` | `backend/data` | Folder for the database and uploads (a persistent volume in production) |

## Deployment

The live site runs at **sojumilk.ie/rankingcatan** on Fly.io behind Cloudflare. See [DEPLOY.md](DEPLOY.md).

## API

| Method | Endpoint | Description |
| --- | --- | --- |
| POST | `/api/auth/signup` | Create an account (or claim a guest's name) |
| POST | `/api/auth/login` | Sign in |
| POST | `/api/auth/logout` | Sign out |
| GET | `/api/auth/me` | The signed-in player, or `null` |
| POST | `/api/players` | Add a guest player *(signed in)* |
| GET | `/api/players` | List all players |
| GET | `/api/players/:id` | A player's profile and stats |
| GET | `/api/players/:id/games` | Every game a player was in, newest first |
| POST | `/api/players/:id/photo` | Set a profile photo *(yourself, or a guest)* |
| POST | `/api/games` | Log a game with its board photo and update ratings *(signed in)* |
| GET | `/api/games` | List all games with results |
| GET | `/api/leaderboard` | Players ranked by rating |

## License

[MIT](LICENSE)
