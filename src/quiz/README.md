
# Crypto Quiz Discord Bot — Full (Sponsored + Medium/Hard)

Features:
- `/startquiz [easy|medium|hard]` — 15s MCQ with auto-scoring
- `/leaderboard`, `/mypoints`, `/redeem <amount>`
- **Sponsored Area**: `/sponsorquiz sponsor:<xyo|winlew>`, `/sponsorboard sponsor:<key>`
- Points: Easy=BASE_POINTS, Medium=×1.5, Hard=×2.25; Sponsored uses `SPONSOR_BASE_POINTS`
- Persistence: `data/db.json`

## Setup
```bash
cp .env.example .env
# fill DISCORD_TOKEN, CLIENT_ID, GUILD_ID (optional)
npm install
npm run register
npm run dev
```

## Pools
- Easy: 20 Qs (general crypto)
- Medium: **15 Qs** (added)
- Hard: **25 Qs** (added)
- Sponsored: **XYO (50)**, **WinLEW (large)**

Edit pools in `questions.js` and `sponsor.js`.

## Redemption Notes
`/redeem` logs a pending entry in `data/db.json`. Handle payouts off-chain or extend with your own on-chain flow.
