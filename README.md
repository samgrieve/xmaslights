# 🎄 Christmas Lights Tour

A family web app for your yearly Christmas lights drive. Load in the houses from the local news list, then on the night everyone scores each display on their own phone (or passes one phone around), plays games between stops, and the app crowns the winners. Every year is saved, so you build up a family history of favourite houses, champions and photos.

Built to be used in a dark car on a phone: big buttons, a dark theme and very little typing.

![Screens from the app: next stop, secret scoring, the reveal, bingo and awards](docs/screenshots.jpg)

## What's in it

**On the route**
- **Next stop** card with one-tap directions (opens your maps app) and a "We're here!" button.
- **Map** of every stop, numbered in route order, with a "where am I" button.
- **Secret scoring.** Each person scores every display 1–10 for Sparkle, Creativity, Wow factor and Festive spirit (you can change the categories). Scores stay hidden until everyone has voted, then you hit **🥁 Reveal** for a drumroll-and-confetti reveal.
- **Golden Bauble ceremony 🏅**: everyone gets one Golden Bauble for the whole tour. Each person secretly gives it to their favourite house from the ones they scored, and can change their mind as often as they like. When everyone has picked, reveal them together: drumroll, then one by one "Ellie's Golden Bauble goes to…", and the house with the most is crowned **People's Choice**. A tie goes to whichever tied house got the higher average score from the judges (a stop's scores only count once they've been revealed there), and if those are level too, they share it. You can get to it from the home screen at any point, and it still works after the tour is marked finished, so you can do it over hot chocolate at home.
- **Photos** at each stop, saved to a yearly album. A grown-up can switch uploads off (**Admin → Settings**) to spare a small server; photos already taken stay viewable.

**Games and challenges**
- **Lights Bingo**: everyone gets their own random 5×5 card of things to spot (inflatable snowman, Santa stuck in a chimney…).
- **Stop challenges**: draw a silly task ("Do your best reindeer impression") or a **closest-guess** game ("How many inflatables?"). Guesses stay secret until someone enters the real answer.
- **Car trivia**: 58 Christmas questions for between stops.
- **Spotter**: tap every time you spot a reindeer, snowman, Santa, penguin…
- **Pull a cracker** (terrible jokes) and **Would you rather**.

**Points, awards and history**
- Everything earns points: scoring displays, bingo lines, challenges, trivia, plus **bonus points** grown-ups can hand out ("Best carol singing +5").
- End-of-night **awards**: Best Display, People's Choice, Tour Champion, Toughest Critic, Most Generous Judge, Hive Mind (the two judges who agreed most), Most Controversial, Guess Master, Trivia Whiz, Eagle Eye and more.
- **History & Hall of Fame** across years, a **profile and trophy cabinet** for each person, and each house remembers how it scored in earlier years ("↺ Seen before: 2025 — 8.4").

**Admin (grown-ups)**
- Create people with an emoji avatar and colour. Grown-ups always log in with a password. Kids just tap their face, unless you switch on **Needs a PIN** for them, then they type a 4–8 digit PIN too. Without a PIN, anyone who can open the app can log in as that child, so switch it on if the app is reachable from the internet and that matters to you.
- **📱 Pass the phone**: a grown-up can switch who they're playing as, so a child without a phone can still score and play.
- Create a tour each year, **paste the list** straight from the news site, **bring back last year's houses**, look up map pins automatically, and **reorder the stops into the shortest route**.
- Download a backup of everything.

## Running it

You need [Node.js](https://nodejs.org) 22.13 or newer. There's no database server to install: data is kept in a single SQLite file.

```bash
npm install
```

```bash
npm start
```

Open http://localhost:3000. The first screen asks you to create the grown-up (admin) account.

To use it from phones in the car, it has to be reachable from the internet. Some easy options:

- **A home server, NAS or Raspberry Pi** with Docker (below), exposed through something like [Cloudflare Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/) or [Tailscale Funnel](https://tailscale.com/kb/1223/funnel). Both give you HTTPS without opening ports.
- **A small cloud host** that supports Docker and a persistent volume (Fly.io, Railway, Render and similar). Mount the volume at `/data`.

Use **HTTPS**. Browsers only allow location ("📍 Me", "I'm standing here") and installing to the home screen on secure sites.

### Docker

The app runs as a non-root user (uid 1000) inside the container, so give it the data folder first. If Docker creates `./data` itself, it belongs to root and the app can't write its database.

```bash
mkdir -p data && sudo chown 1000:1000 data
```

```bash
docker compose up -d
```

This builds the image, serves the app on port 3000 and keeps the database and photos in `./data`.

### Deploying with deploy.sh

`deploy.sh` updates a server running the app in Docker: it pulls the latest code, builds a new image while the old container keeps serving, swaps the container, then clears out old images and build cache and shows the logs. The commit it deployed appears at the bottom of the **More** page.

First time, on the server:

```bash
git clone https://github.com/samgrieve/xmaslights /mnt/cache/appdata/xmaslights
```

```bash
bash /mnt/cache/appdata/xmaslights/deploy.sh
```

The first run creates `.env` from `.env.example` (it sets `TRUST_PROXY=1`, for running behind a reverse proxy) and the `data` folder for the database and photos. Both stay in the checkout, are never committed, and survive every deploy. Point your reverse proxy at port **8094**.

After that, run the same `deploy.sh` command whenever there's something new to deploy. It works from any folder, so it can also go in a scheduled or one-click script.

To put it somewhere else or on another port, set `APP_DIR` or `HOST_PORT` when you run it:

```bash
APP_DIR=/srv/xmaslights HOST_PORT=8080 bash /srv/xmaslights/deploy.sh
```

### Settings

| Variable | Default | What it does |
| --- | --- | --- |
| `PORT` | `3000` | Port to listen on |
| `DATA_DIR` | `./data` | Where the database (`lights.db`) and `uploads/` photos are stored |
| `TRUST_PROXY` | off | Set to `1` when running behind a reverse proxy or tunnel, so secure cookies and login rate-limiting work properly |

### Backups

Everything lives in `DATA_DIR`. Copy that folder to back up. **Admin → Backup** also downloads the tours, scores and games as a JSON file (without passwords or photos).

## Setting up a tour

1. **Admin → People**: add everyone. Switch on a PIN for any child who needs one.
2. **Admin → Tours → New tour** for this year. Paste the news article link if you like.
3. **📋 Paste a list**: copy the houses from the article, one per line. These all work:
   ```
   12 Holly St – 50,000 lights synced to music
   The Frost Family | 8 Snowy Lane | Giant inflatables
   3 Elf Road
   ```
   You can also paste columns from a spreadsheet (Name, Address, Description). Check the preview, then import.
4. In **Settings**, set **Town or area** (e.g. your town name) so address lookups find the right street. Then tap **📍 Find pins**. Fix any it can't find by opening the stop and tapping the map, or by standing outside on the night and tapping "I'm standing here".
5. **🧭 Best route order** reorders the stops into a short loop starting from your first stop.
6. On the night, set the tour status to **Tour night**. When you're done, set it to **Finished** to lock the scores.

Next year, create a new tour and use **⤵️ Last year's** to bring back the houses you want to see again. Their score history carries over automatically.

## How it's built

- **Server:** Node.js + Express 5, with SQLite through Node's built-in `node:sqlite`, so there are no native modules to compile. Sessions are cookie-based; PINs and passwords are hashed with scrypt; logins are rate-limited.
- **App:** a single-page app using Preact + htm straight from `node_modules`. There's no build step: edit a file and refresh.
- **Maps:** Leaflet with OpenStreetMap tiles. Address lookup uses OpenStreetMap's free Nominatim service, called from the admin's browser one address per second, as its usage policy asks.
- Installable to the home screen, with a small service worker so the app still opens if the signal drops.

```
server/            API, database and game logic
  content/         default categories, bingo squares, challenges, trivia, jokes
public/            the app (HTML, CSS, JS views)
test/              API and helper tests
```

Run the tests with:

```bash
npm test
```

Most of the content is easy to change: trivia, jokes and "would you rather" live in `server/content/trivia.js`, and bingo squares, challenges and point values live in `server/content/defaults.js`. Bingo squares and scoring categories can also be changed per tour from the admin screens.
