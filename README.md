# WinLEW (Mole-Guard)

The source behind **[winlew.co](https://winlew.co)**: the website, the Node.js backend, the Discord bots and the Android app of the WinLEW community. Published by [Oxyon LLC](https://github.com/OxyonLLC).

The code is public so anyone can read how WinLEW works: how votes are counted, how rewards are worked out, and what the bots do. It is **not** licensed for reuse; see [License](#license).

## What's in this repository

| Path | What it is |
|---|---|
| `src/public/` | The static website served at winlew.co: games, governance, HODL, XL1 pages and more |
| `src/` | The backend and the Discord bots (Mole-Guard, faucet, quiz), run with Node.js |
| `mobile/` | The WinLEW mobile app (Capacitor; Android and iOS projects) |
| `shared-host/` | Small PHP proxies used on the web host |
| `test/` | Automated tests. CI runs them, plus a secret scan and browser tests, on every push to `main` |
| `docs/` | Design notes, reports and procedures |
| [`CHANGELOG.md`](CHANGELOG.md) | What changed, and why |

## Running it locally

You need Node.js 24 (the version CI uses) and npm.

```bash
npm ci
cp .env.example .env      # then fill in your own values; never commit .env
npm test                  # unit and integration tests
npm run dev               # backend in development mode
```

`.env.example` documents every setting. Production runs under pm2 (`ecosystem.config.cjs`). A `Dockerfile` and `docker-compose.yml` are included; see [DOCKER_README.md](DOCKER_README.md).

## Checking our claims

Where WinLEW makes a public promise (rewards, airdrops, governance rules), the rules live in this repository and the results are published on winlew.co so they can be compared. If you find a mismatch between what the site says and what the code does, please open an issue.

## Security

Please report vulnerabilities **privately**: use **Report a vulnerability** on this repository's Security tab, or email **security@oxyon.io**. See the [security policy](https://github.com/OxyonLLC/.github/blob/main/SECURITY.md). WinLEW and Oxyon will never ask for your seed phrase or private keys.

## Support and community

- Website: [winlew.co](https://winlew.co)
- Discord: [the WinLEW Discord](https://discord.gg/PSCrBzqdbE)
- Email: support@oxyon.io

## License

Copyright © 2026 Oxyon LLC. All rights reserved. The source is published for transparency. It is not licensed for copying or reuse; see [LICENSE](LICENSE). Third-party components keep their own licenses.

<sub>WinLEW and Oxyon LLC are independent: not affiliated with, endorsed by or supported by XYO Network.</sub>
