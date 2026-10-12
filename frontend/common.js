// Shared helpers for every page. Plain script (no modules) so pages stay build-free.

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

async function api(path, options = {}) {
  let res;
  try {
    res = await fetch(path, options);
  } catch {
    throw new Error("Couldn't reach the server. Is it running?");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function postJson(path, body) {
  return api(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function setMessage(el, text, isError = false) {
  el.textContent = text;
  el.classList.toggle('is-error', isError);
}

// Catan piece colours first, then a few extras for bigger groups.
const PLAYER_COLORS = {
  red: '#b5372b',
  blue: '#2f5c9a',
  white: '#ebe4d2',
  orange: '#d9772a',
  green: '#4c7a39',
  brown: '#6e4628',
  black: '#2b2a2e',
  yellow: '#d6b23a',
  purple: '#6a4a8a',
  pink: '#d27a92',
  teal: '#2e7f7a',
};

function hashString(str) {
  let h = 2166136261;
  for (const ch of String(str)) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function playerColor(colorName, username) {
  const key = String(colorName || '').trim().toLowerCase();
  if (PLAYER_COLORS[key]) return PLAYER_COLORS[key];
  const palette = Object.values(PLAYER_COLORS);
  return palette[hashString(username) % palette.length];
}

function isLightColor(hex) {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.299 * r + 0.587 * g + 0.114 * b > 170;
}

function ordinal(n) {
  const suffixes = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (suffixes[(v - 20) % 10] || suffixes[v] || suffixes[0]);
}

function initialOf(name) {
  return [...String(name || '?').trim()][0]?.toUpperCase() || '?';
}

function profileUrl(playerId) {
  return `player.html?id=${encodeURIComponent(playerId)}`;
}

// ---------- Instax photos ----------

// An instax mini photo. `player` may be null for an empty, undeveloped slot.
function instaxMarkup(player, { caption = '', meta = '', label = '' } = {}) {
  let photo;
  if (!player) {
    photo = '';
  } else if (player.profile_picture_url) {
    photo = `<img src="${escapeHtml(player.profile_picture_url)}" alt="" loading="lazy" decoding="async">`;
  } else {
    const color = playerColor(player.color_name, player.username);
    const ink = isLightColor(color) ? 'rgba(40, 32, 24, 0.75)' : 'rgba(255, 250, 240, 0.85)';
    photo = `<span class="instax__blank" style="--pc:${color};--pc-ink:${ink}" aria-hidden="true">${escapeHtml(initialOf(player.username))}</span>`;
  }

  return `
    <figure class="instax${player ? '' : ' instax--empty'}"${label ? ` aria-label="${escapeHtml(label)}"` : ''}>
      <div class="instax__photo">
        ${photo}
        <span class="instax__film" aria-hidden="true"></span>
      </div>
      <figcaption class="instax__caption"${label ? ' aria-hidden="true"' : ''}>
        <span class="instax__name">${escapeHtml(caption)}</span>
        ${meta ? `<span class="instax__meta">${escapeHtml(meta)}</span>` : ''}
      </figcaption>
    </figure>`;
}

// Fades the "undeveloped film" off each photo once its image (if any) has loaded.
function developPhotos(root) {
  root.querySelectorAll('.instax:not(.instax--empty)').forEach((card) => {
    const img = card.querySelector('img');
    const reveal = () => requestAnimationFrame(() => card.classList.add('is-developed'));
    if (!img || img.complete) reveal();
    else {
      img.addEventListener('load', reveal, { once: true });
      img.addEventListener('error', reveal, { once: true });
    }
  });
}

// ---------- Images: everything is re-encoded to JPEG in the browser before upload ----------

async function decodeImage(file) {
  if (!file || !file.type.startsWith('image/')) {
    throw new Error("That file isn't an image.");
  }
  try {
    return await createImageBitmap(file);
  } catch {
    throw new Error("Couldn't read that image. Try a JPG or PNG.");
  }
}

// Centre-crops to instax-mini proportions (46:62)
const INSTAX_W = 600;
const INSTAX_H = Math.round((INSTAX_W * 62) / 46);

async function fileToInstaxJpeg(file) {
  const bitmap = await decodeImage(file);
  const target = INSTAX_W / INSTAX_H;
  let sw = bitmap.width;
  let sh = bitmap.height;
  if (sw / sh > target) sw = sh * target;
  else sh = sw / target;
  const sx = (bitmap.width - sw) / 2;
  const sy = (bitmap.height - sh) / 2;

  const canvas = document.createElement('canvas');
  canvas.width = INSTAX_W;
  canvas.height = INSTAX_H;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, INSTAX_W, INSTAX_H);
  bitmap.close?.();
  return canvas.toDataURL('image/jpeg', 0.82);
}

// Scales a photo down so its longest edge is at most maxEdge, keeping the whole frame
async function resizeImage(file, { maxEdge = 1600, quality = 0.8 } = {}) {
  const bitmap = await decodeImage(file);
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close?.();
  return canvas.toDataURL('image/jpeg', quality);
}

async function uploadPlayerPhoto(playerId, file) {
  const dataUrl = await fileToInstaxJpeg(file);
  return postJson(`api/players/${playerId}/photo`, { dataUrl });
}

// ---------- Account ----------

let userPromise = null;

// The signed-in player ({ id, username }) or null. Cached for the page's lifetime.
function currentUser() {
  if (!userPromise) {
    userPromise = api('api/auth/me').then((d) => d.user).catch(() => null);
  }
  return userPromise;
}

function signInUrl() {
  const here = location.pathname.split('/').pop() + location.search;
  return `signin.html?next=${encodeURIComponent(here || 'index.html')}`;
}

// ---------- Header ----------

const NAV_LINKS = [
  ['standings', 'index.html', 'Standings'],
  ['players', 'players.html', 'Players'],
  ['log', 'log-game.html', 'Log a game'],
  ['docs', 'docs.html', 'Documentation'],
];

const SPEAKER_ON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="fill" d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></svg>';
const SPEAKER_OFF = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="fill" d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></svg>';

// The Catan logo is supplied as assets/catan-logo.svg (or .png); the word is the fallback.
function logoFallback(img) {
  if (img.src.endsWith('.svg')) {
    img.src = 'assets/catan-logo.png';
  } else {
    const word = document.createElement('em');
    word.className = 'brand__word';
    word.textContent = 'Catan';
    img.replaceWith(word);
  }
}

function renderAccount(slot, user) {
  if (user) {
    slot.innerHTML = `
      <a href="${profileUrl(user.id)}" class="account__name">${escapeHtml(user.username)}</a>
      <button type="button" class="account__action" id="sign-out">Sign out</button>`;
    slot.querySelector('#sign-out').addEventListener('click', async () => {
      await postJson('api/auth/logout', {}).catch(() => {});
      location.href = 'index.html';
    });
  } else {
    slot.innerHTML = `<a href="${signInUrl()}" class="account__action">Sign in</a>`;
  }
}

function mountHeader() {
  const header = document.getElementById('site-header');
  if (!header) return;
  const active = header.dataset.active;

  header.innerHTML = `
    <a class="brand" href="index.html">
      <span class="brand__ranking">Ranking</span>
      <img class="brand__logo" src="assets/catan-logo.svg" alt="Catan">
    </a>
    <nav class="site-nav" aria-label="Main">
      <ul>
        ${NAV_LINKS.map(([key, href, label]) =>
          `<li><a href="${href}"${key === active ? ' aria-current="page"' : ''}>${label}</a></li>`).join('')}
      </ul>
    </nav>
    <div class="header-tools">
      <div class="account" id="account-slot"></div>
      <button type="button" class="sound-toggle" id="sound-toggle" aria-label="Sound effects"></button>
    </div>`;

  header.querySelector('.brand__logo').addEventListener('error', (e) => logoFallback(e.target));

  const toggle = header.querySelector('#sound-toggle');
  const paintToggle = () => {
    const on = window.sfx ? sfx.isEnabled() : false;
    toggle.setAttribute('aria-pressed', String(on));
    toggle.innerHTML = on ? SPEAKER_ON : SPEAKER_OFF;
    toggle.title = on ? 'Sound on' : 'Sound off';
  };
  toggle.addEventListener('click', () => {
    if (!window.sfx) return;
    sfx.setEnabled(!sfx.isEnabled());
    paintToggle();
    sfx.pencil();
  });
  paintToggle();

  currentUser().then((user) => renderAccount(header.querySelector('#account-slot'), user));
}

// ---------- The table: terrain tiles set into the hex lattice ----------

// Must match assets/table-hex.svg: flat-top hexes, circumradius 41, origin at the viewport's top-left
const HEX_R = 41;
const HEX_DX = 1.5 * HEX_R;
const HEX_DY = Math.sqrt(3) * HEX_R;

const TERRAIN = {
  forest: '#2e6b34',
  pasture: '#8dc057',
  fields: '#e6b532',
  hills: '#c2552b',
  mountains: '#8c9096',
  desert: '#d8c391',
  sea: '#2b74ad',
};

// Board fragments as [column offset, row offset, terrain]; anchored on even columns
const FRAGMENTS = [
  { corner: 'top-left', row: 3, tiles: [[-1, 0, 'sea'], [0, 0, 'forest'], [1, 0, 'pasture'], [-1, 1, 'sea'], [0, 1, 'fields'], [1, 1, 'hills'], [0, 2, 'mountains'], [1, 2, 'sea']] },
  { corner: 'top-right', row: 2, tiles: [[0, 0, 'pasture'], [1, 0, 'fields'], [2, 0, 'sea'], [-1, 1, 'forest'], [0, 1, 'mountains'], [1, 1, 'sea'], [0, 2, 'desert']] },
  { corner: 'bottom-left', row: -3, tiles: [[-1, 0, 'sea'], [0, 0, 'hills'], [1, -1, 'sea'], [1, 0, 'pasture'], [0, 1, 'forest'], [2, 0, 'fields']] },
  { corner: 'bottom-right', row: -3, tiles: [[-1, 0, 'fields'], [0, -1, 'pasture'], [0, 0, 'forest'], [1, -1, 'hills'], [1, 0, 'mountains'], [0, 1, 'sea'], [2, 0, 'sea']] },
];

function hexPoints(cx, cy, r) {
  const pts = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 3) * i;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(' ');
}

function paintTable() {
  let layer = document.getElementById('table-tiles');
  if (!layer) {
    layer = document.createElement('div');
    layer.id = 'table-tiles';
    layer.setAttribute('aria-hidden', 'true');
    document.body.prepend(layer);
  }

  const w = window.innerWidth;
  const h = window.innerHeight;
  const cols = Math.floor(w / HEX_DX);
  const rows = Math.floor(h / HEX_DY);
  // Keep the top fragments clear of the header, which wraps taller on narrow screens
  const headerBottom = document.getElementById('site-header')?.getBoundingClientRect().bottom || 0;
  // A tile reaches half a row above its centre
  const firstClearRow = Math.ceil(headerBottom / HEX_DY + 0.5);
  // Tiles only sit in the side margins, never behind content (so on phones there are none)
  const shell = document.querySelector('.page-shell');
  let contentLeft = 0;
  let contentRight = w;
  if (shell) {
    const box = shell.getBoundingClientRect();
    const style = getComputedStyle(shell);
    contentLeft = box.left + parseFloat(style.paddingLeft) - 8;
    contentRight = box.right - parseFloat(style.paddingRight) + 8;
  }
  const behindContent = (cx) => cx + HEX_R > contentLeft && cx - HEX_R < contentRight;
  // Right-hand fragments hug the screen edge, but never start inside the content column
  const edgeAnchor = 2 * Math.floor((cols - 1) / 2);
  const marginAnchor = 2 * Math.ceil(((contentRight + HEX_R) / HEX_DX + 1) / 2);
  const rightAnchor = Math.max(edgeAnchor, marginAnchor);

  let shapes = '';
  for (const fragment of FRAGMENTS) {
    const q0 = fragment.corner.endsWith('left') ? 0 : rightAnchor;
    const r0 = fragment.corner.startsWith('top')
      ? Math.max(fragment.row, firstClearRow)
      : rows + fragment.row;
    for (const [dq, dr, terrain] of fragment.tiles) {
      const q = q0 + dq;
      const cx = q * HEX_DX;
      if (behindContent(cx)) continue;
      const cy = (r0 + dr) * HEX_DY + (Math.abs(q) % 2 ? HEX_DY / 2 : 0);
      shapes += `<polygon points="${hexPoints(cx, cy, HEX_R - 2.5)}" fill="${TERRAIN[terrain]}"/>`;
    }
  }

  layer.innerHTML = `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${shapes}</svg>`;
}

// ---------- Shared bits of the player forms (sign-up and add-guest) ----------

function renderSwatches(container) {
  container.innerHTML = Object.entries(PLAYER_COLORS)
    .map(([name, hex]) => `
      <label class="swatch" title="${name}">
        <input type="radio" name="color" value="${name}" aria-label="${name}">
        <span style="--c:${hex}"></span>
      </label>`)
    .join('');
}

// Wires a name field, colour swatches and a photo picker to a live instax preview.
// Returns { color(), photo(), reset() }.
function bindPlayerForm(form, { nameInput, photoInput, clearButton, preview, onError }) {
  let photo = null;
  let previewUrl = null;
  const color = () => form.querySelector('input[name="color"]:checked')?.value || '';

  const render = () => {
    const name = nameInput.value.trim();
    preview.innerHTML = instaxMarkup(
      { username: name || '?', color_name: color(), profile_picture_url: previewUrl },
      { caption: name || 'you' }
    );
    preview.firstElementChild.classList.add('is-developed');
    preview.firstElementChild.setAttribute('aria-hidden', 'true');
  };

  const setPhoto = (file) => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    photo = file;
    previewUrl = file ? URL.createObjectURL(file) : null;
    clearButton.hidden = !file;
    render();
  };

  photoInput.addEventListener('change', () => {
    const file = photoInput.files[0];
    if (file && !file.type.startsWith('image/')) {
      onError("That file isn't an image.");
      photoInput.value = '';
      return;
    }
    if (file) window.sfx?.shutter();
    setPhoto(file || null);
  });
  clearButton.addEventListener('click', () => {
    photoInput.value = '';
    setPhoto(null);
  });
  nameInput.addEventListener('input', render);
  form.addEventListener('change', (e) => {
    if (e.target.name === 'color') render();
  });

  render();
  return {
    color,
    photo: () => photo,
    reset() {
      form.reset();
      photoInput.value = '';
      setPhoto(null);
    },
  };
}

// ---------- Text cursor for pencil fields ----------

// The browser's text cursor spans the whole line box, so it cuts through the field's writing line.
// The pencil fields hide it and draw a slim bar instead, from cap height down to the baseline,
// so it stays inside the field and above the line.
function setUpTextCaret() {
  const caret = document.createElement('span');
  caret.className = 'text-caret';
  caret.setAttribute('aria-hidden', 'true');
  caret.hidden = true;
  document.body.append(caret);
  document.documentElement.classList.add('has-text-caret');

  const measure = document.createElement('canvas').getContext('2d');
  const isField = (el) => el instanceof HTMLInputElement && el.classList.contains('pencil-input')
    && ['text', 'password', 'number', 'search', 'email'].includes(el.type);
  let active = null;
  let frame = 0;

  function place() {
    frame = 0;
    if (!active || document.activeElement !== active) {
      caret.hidden = true;
      return;
    }
    const value = active.type === 'password' ? '•'.repeat(active.value.length) : active.value;
    let start = active.selectionStart;
    let end = active.selectionEnd;
    if (start == null) start = end = value.length; // number fields don't expose the cursor position
    if (start !== end) {
      caret.hidden = true; // a highlighted selection shows instead
      return;
    }

    const cs = getComputedStyle(active);
    const fontSize = parseFloat(cs.fontSize);
    measure.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const metrics = measure.measureText('x');
    const rect = active.getBoundingClientRect();
    const left = parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth);
    const right = parseFloat(cs.paddingRight) + parseFloat(cs.borderRightWidth);
    const contentWidth = rect.width - left - right;

    let x = measure.measureText(value.slice(0, start)).width;
    if (cs.textAlign === 'center') x += (contentWidth - measure.measureText(value).width) / 2;
    x += rect.left + left - active.scrollLeft;

    // Inputs centre their text line, so the baseline sits half the ascent-descent gap below centre
    const baseline = rect.top + rect.height / 2
      + (metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent) / 2;
    const width = 2;
    const height = 0.66 * fontSize; // cap height plus a little, ending on the baseline
    x += 1; // a hair after the last letter

    if (x < rect.left || x + width > rect.right + 2) {
      caret.hidden = true;
      return;
    }
    caret.hidden = false;
    caret.style.width = `${width}px`;
    caret.style.height = `${height}px`;
    caret.style.transform = `translate(${x + window.scrollX}px, ${baseline - height + window.scrollY}px)`;
    // Restart the blink so the cursor is solid while typing
    caret.classList.remove('is-blinking');
    void caret.offsetWidth;
    caret.classList.add('is-blinking');
  }

  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(place);
  };

  document.addEventListener('focusin', (e) => {
    active = isField(e.target) ? e.target : null;
    schedule();
  });
  document.addEventListener('focusout', () => {
    active = null;
    schedule();
  });
  for (const type of ['selectionchange', 'input', 'keydown', 'keyup', 'pointerup']) {
    document.addEventListener(type, schedule);
  }
  window.addEventListener('scroll', schedule, true);
  window.addEventListener('resize', schedule);
  document.fonts?.ready.then(schedule);
}

// ---------- Click sounds ----------

const CLICKABLE = 'a[href], button, [role="tab"], label, summary, input[type="radio"], input[type="checkbox"]';
// These already make their own sound (pencil circles and ticks, the mute toggle)
const OWN_SOUND = '.tick, .circle-choice, .sound-toggle';
let lastClickSound = 0;

function playClickSound(e) {
  if (!window.sfx || e.defaultPrevented) return;
  const el = e.target.closest(CLICKABLE);
  if (!el || el.disabled || el.closest(OWN_SOUND)) return;

  // A click on a label also fires a click on its input; play once
  const now = performance.now();
  if (now - lastClickSound < 60) return;
  lastClickSound = now;

  if (el.matches('.stamp')) sfx.stamp();
  else if (el.matches('[role="tab"], .term') || el.closest('.site-nav')) sfx.tab();
  else if (el.closest('.swatch')) sfx.pencil();
  else sfx.tap();

  // Links to another page wait a moment so the sound isn't cut off by the navigation
  const isPlainNavigation = el.matches('a[href]') && !el.target && !el.hasAttribute('download')
    && e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey
    && el.origin === location.origin && el.href.split('#')[0] !== location.href.split('#')[0];
  if (isPlainNavigation && sfx.isEnabled()) {
    e.preventDefault();
    setTimeout(() => { location.href = el.href; }, 110);
  }
}

// ---------- Boot ----------

document.addEventListener('DOMContentLoaded', () => {
  mountHeader();
  setUpTextCaret();
  paintTable();
  document.fonts?.ready.then(paintTable);
  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(paintTable, 120);
  });
  document.addEventListener('click', playClickSound);
});
