// Cloudflare Worker: serves sojumilk.ie/rankingcatan from the Fly app.
// Attach it to the route  sojumilk.ie/rankingcatan*  so every other page still comes from GitHub Pages.

const APP_ORIGIN = 'https://rankingcatan.fly.dev'; // your Fly app's address
const BASE_PATH = '/rankingcatan';

export default {
  async fetch(request) {
    const url = new URL(request.url);

    // Only handle the app's own paths; anything else passes straight through
    if (url.pathname !== BASE_PATH && !url.pathname.startsWith(`${BASE_PATH}/`)) {
      return fetch(request);
    }

    const target = new URL(url.pathname + url.search, APP_ORIGIN);
    const upstream = new Request(target, request);
    upstream.headers.set('X-Forwarded-Host', url.host);

    // Hand redirects back to the browser untouched; the app only redirects within /rankingcatan
    return fetch(upstream, { redirect: 'manual' });
  },
};
