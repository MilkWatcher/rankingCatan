// Glicko-2 rating engine, implementing Ranking Catan v1.5 Section 4.
// Reference: Glickman, "The Glicko-2 System for Rating Players in Head-to-Head Competition"

const SCALE = 173.7178;
const TAU = 0.5; // System constant (Section 4.2.2)

// Player-count scaling factor K (Section 4.3.1)
const K_FACTOR = { 3: 0.67, 4: 1.0, 5: 1.33, 6: 1.67 };

function g(phi) {
  return 1 / Math.sqrt(1 + (3 * phi * phi) / (Math.PI * Math.PI));
}

function expectation(mu, opponentMu, gPhi) {
  return 1 / (1 + Math.exp(-gPhi * (mu - opponentMu)));
}

// Margin-normalized pairwise score (Section 4.4)
// s_ij = clamp(0.5 + 0.5 * (score_i - score_j) / PTW, 0, 1)
function marginNormalizedScore(scoreI, scoreJ, ptw) {
  const s = 0.5 + 0.5 * ((scoreI - scoreJ) / ptw);
  return Math.max(0, Math.min(1, s));
}

// Solve for updated volatility via Illinois algorithm (Section 4.2.3, Step 3)
function updateVolatility(sigma, delta, phi, v) {
  const a = Math.log(sigma * sigma);
  const deltaSq = delta * delta;
  const phiSq = phi * phi;

  function f(x) {
    const ex = Math.exp(x);
    const num = ex * (deltaSq - phiSq - v - ex);
    const den = 2 * Math.pow(phiSq + v + ex, 2);
    return num / den - (x - a) / (TAU * TAU);
  }

  let A = a;
  let B;
  if (deltaSq > phiSq + v) {
    B = Math.log(deltaSq - phiSq - v);
  } else {
    let k = 1;
    while (f(a - k * TAU) < 0) k++;
    B = a - k * TAU;
  }

  let fA = f(A);
  let fB = f(B);

  const EPSILON = 1e-6;
  while (Math.abs(B - A) > EPSILON) {
    const C = A + ((A - B) * fA) / (fB - fA);
    const fC = f(C);

    if (fC * fB <= 0) {
      A = B;
      fA = fB;
    } else {
      fA = fA / 2;
    }
    B = C;
    fB = fC;
  }

  return Math.exp(A / 2);
}

/**
 * Update ratings for all players in a single game.
 *
 * @param {Array} players - [{ playerId, finalVp, rating, ratingDeviation, volatility }]
 * @param {number} ptw - Points to win for this game
 * @returns {Array} - [{ playerId, rating, ratingDeviation, volatility }]
 */
function updateGameRatings(players, ptw) {
  const n = players.length;
  const kFactor = K_FACTOR[n] || 1.0;

  return players.map((player) => {
    const mu = (player.rating - 1500) / SCALE;
    const phi = player.ratingDeviation / SCALE;

    let vInverse = 0;
    let deltaSum = 0;

    for (const opponent of players) {
      if (opponent.playerId === player.playerId) continue;

      const opponentMu = (opponent.rating - 1500) / SCALE;
      const opponentPhi = opponent.ratingDeviation / SCALE;
      const gPhi = g(opponentPhi);
      const e = expectation(mu, opponentMu, gPhi);
      const s = marginNormalizedScore(player.finalVp, opponent.finalVp, ptw);

      vInverse += gPhi * gPhi * e * (1 - e);
      deltaSum += gPhi * (s - e);
    }

    // Catan-specific tuning: scale variance by player count K (Section 4.3.1)
    // and by 0.5x weight scaling since one game = multiple virtual matches (Section 4.2.4)
    const v = 1 / (vInverse * kFactor * 0.5);
    const delta = v * deltaSum;

    const newVolatility = updateVolatility(player.volatility, delta, phi, v);

    const phiStar = Math.sqrt(phi * phi + newVolatility * newVolatility);
    const newPhi = 1 / Math.sqrt(1 / (phiStar * phiStar) + 1 / v);
    const newMu = mu + newPhi * newPhi * deltaSum;

    return {
      playerId: player.playerId,
      rating: newMu * SCALE + 1500,
      ratingDeviation: newPhi * SCALE,
      volatility: newVolatility,
    };
  });
}

module.exports = { updateGameRatings, marginNormalizedScore };
