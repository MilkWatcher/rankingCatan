# Deploying to sojumilk.ie/rankingcatan

The app runs on **Fly.io**. **Cloudflare** sits in front of sojumilk.ie and sends anything under `/rankingcatan` to the app. Everything else still goes to the GitHub Pages site.

```
visitor ──> Cloudflare (sojumilk.ie)
              ├── /rankingcatan/*  ──> Worker ──> rankingcatan.fly.dev  (this app)
              └── everything else  ──> GitHub Pages                    (main site)
```

You need a Fly.io account with a card on file (billing is pay-as-you-go) and a free Cloudflare account. The domain stays registered at Register365. Only its nameservers change.

The files used are already in the repo: [`Dockerfile`](Dockerfile), [`fly.toml`](fly.toml) and [`cloudflare/worker.js`](cloudflare/worker.js).

---

## 1. Put the app on Fly.io

1. **Install the Fly CLI.** In PowerShell:

   ```powershell
   iwr https://fly.io/install.ps1 -useb | iex
   ```

   Open a new terminal afterwards, then sign up or log in:

   ```powershell
   fly auth signup   # or: fly auth login
   ```
2. **Create the app.** App names are global on Fly. If `rankingcatan` is taken, choose another name and change it in three places: `fly.toml` (`app = ...`), the commands below, and `APP_ORIGIN` in `cloudflare/worker.js`.

   ```powershell
   cd C:\Users\iphon\OneDrive\Desktop\rankingCatan
   fly apps create rankingcatan
   ```
3. **Create the disk** for the database and photos (1 GB is plenty):

   ```powershell
   fly volumes create rankingcatan_data --app rankingcatan --region lhr --size 1
   ```
4. **Deploy.** `--ha=false` keeps it to one machine. That matters because the disk belongs to a single machine, and two machines would each have their own separate database.

   ```powershell
   fly deploy --ha=false
   ```
5. **Check it** at [https://rankingcatan.fly.dev/rankingcatan/](https://rankingcatan.fly.dev/rankingcatan/). You should see the standings page. Sign up to create the first account.

### Optional: bring your current database across

Only do this before anyone uses the live site. The app keeps the database in memory and rewrites the file on every change, so you must restart it straight after copying.

```powershell
fly ssh sftp shell --app rankingcatan
» put backend/data/rankingcatan.sqlite /data/rankingcatan.sqlite
» (Ctrl+C to leave)
fly apps restart rankingcatan
```

Photos in `backend/uploads` can be copied the same way, one file at a time, into `/data/uploads/players/` and `/data/uploads/games/`. Starting fresh is usually simpler.

---

## 2. Move the domain's DNS to Cloudflare

1. At [https://dash.cloudflare.com](https://dash.cloudflare.com), choose **Add a domain**, enter `sojumilk.ie`, and pick the **Free** plan.
2. **Check the DNS records Cloudflare imported** before going further. There should be:

   - four `A` records for `sojumilk.ie` pointing at GitHub Pages: `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
   - a `CNAME` for `www` pointing at your `<username>.github.io`, if you use www
   - any `MX`/`TXT` records for email on this domain. If Register365 handles your email, make sure these came across, or email will stop.

   Set the `A` and `www` records to **Proxied** (orange cloud). The app's route only works on proxied records.
3. **Change the nameservers at Register365.** In your Register365 control panel, open the domain's nameserver settings and replace them with the two Cloudflare shows you (e.g. `xxx.ns.cloudflare.com`). The switch can take a few hours. Cloudflare emails you when the domain is active.
4. **Set the SSL mode.** In Cloudflare, go to **SSL/TLS → Overview** and set the mode to **Full**. Under **SSL/TLS → Edge Certificates**, turn on **Always Use HTTPS**.

   Use *Full*, not *Full (strict)*. GitHub Pages sometimes can't renew its own certificate while Cloudflare is in front, and *Full* keeps the main site working either way.

---

## 3. Route /rankingcatan to the app

1. In Cloudflare, go to **Workers & Pages → Create → Create Worker**. Name it `rankingcatan-proxy` and click **Deploy**.
2. Click **Edit code**, replace everything with the contents of [`cloudflare/worker.js`](cloudflare/worker.js), check `APP_ORIGIN` matches your Fly app, and **Deploy**.
3. In the Worker's **Settings → Domains & Routes**, choose **Add → Route**:

   - Zone: `sojumilk.ie`
   - Route: `sojumilk.ie/rankingcatan*`

   If people use `www.sojumilk.ie`, add a second route, `www.sojumilk.ie/rankingcatan*`.
4. Open **[https://sojumilk.ie/rankingcatan](https://sojumilk.ie/rankingcatan)**. It should redirect to `/rankingcatan/` and show the standings. The rest of sojumilk.ie should look exactly as before.

---

## Day to day

| Task                              | Command                                                                                  |
| --------------------------------- | ---------------------------------------------------------------------------------------- |
| Deploy a new version              | `fly deploy --ha=false`                                                                |
| See live logs                     | `fly logs --app rankingcatan`                                                          |
| Download a copy of the database   | `fly ssh sftp get /data/rankingcatan.sqlite --app rankingcatan`                        |
| List the automatic disk snapshots | `fly volumes list --app rankingcatan`, then `fly volumes snapshots list <volume id>` |

**Sleeping:** the app sleeps when nobody is using it. The first visit after a quiet spell takes a second or two while it wakes up.

**Cost:** on Fly, a small machine that sleeps when idle plus a 1 GB volume should come to a few dollars a month at most (check [https://fly.io/pricing](https://fly.io/pricing) for current rates). Cloudflare's free plan covers the DNS and the Worker.

**Running locally is unchanged:** `cd backend` then `npm run dev`, and open [http://localhost:5000](http://localhost:5000). The sub-path is only switched on by `BASE_PATH` in `fly.toml`.
