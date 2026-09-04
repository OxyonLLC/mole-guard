# Watchdog heartbeats over Tailscale

Replaces the ngrok tunnel between the GeoHackers bot and this watchdog.

## What was wrong

The GeoHackers Discord bot runs on the **laptop**. The watchdog runs on **this**
machine. They reached each other through a free ngrok tunnel:

    WATCHDOG_URL=https://orthomorphic-laevorotatory-trista.ngrok-free.dev

Free ngrok hostnames are regenerated on every restart. That one died, and every
heartbeat since has returned 404. The bot logged the failure once a minute and
kept running — but nothing was watching it, which is the one job the watchdog
has. A monitor that cannot report is worse than no monitor, because the absence
of alerts reads as good news.

Nothing else was misconfigured. `WATCHDOG_HEARTBEAT_TOKEN` already matches on
both machines, and the bot posts exactly the body `POST /heartbeat` expects.
Only the address was wrong.

## Why a tunnel was needed at all

    WATCHDOG_HOST=127.0.0.1

Loopback only. Nothing off-box could reach it, so a tunnel was the workaround.
Put both machines on the tailnet and the workaround is unnecessary.

## Steps

**1. On this machine (the watchdog host)**

Install Tailscale and join the same tailnet as `xl1pi` and `lewsales-laptop`,
then verify the CLI returns an address:

```bash
tailscale ip -4          # e.g. <WATCHDOG-TAILNET-IP>
```

**2. Let the watchdog listen on every interface**

In `.env` on this machine:

```
WATCHDOG_HOST=0.0.0.0
WATCHDOG_PORT=8790
```

Not the tailnet address, and this is a correction of earlier advice in this
document. `listen(port, host)` binds exactly ONE address. Binding the tailnet IP
does let other machines in — and silently locks out every sender on this machine,
because Mole-Guard's own services heartbeat to `http://localhost:8790`. Loopback
stops answering, ngrok forwards to loopback and gets refused, and the result is
`502` on every local heartbeat while the remote one still fails for its own
reasons. Two broken things at once, from one setting.

`0.0.0.0` serves loopback and the tailnet together. It also listens on the LAN,
which is what the firewall rule below is for — the heartbeat route already
requires a bearer token, so the exposure is a port that answers `401`, but there
is no reason to offer it to the coffee shop.

Restart the watchdog:

```bash
node src/runner.js watchdog     # expect: Watchdog web on http://0.0.0.0:8790
```

**2b. Allow the port in, on the Tailscale interface only**

Windows drops inbound connections to a new port by default. From an elevated
PowerShell on this machine:

```powershell
New-NetFirewallRule -DisplayName "Watchdog heartbeat (Tailscale)" `
  -Direction Inbound -Protocol TCP -LocalPort 8790 -Action Allow `
  -InterfaceAlias (Get-NetAdapter | Where-Object { $_.InterfaceDescription -like '*Tailscale*' }).Name
```

Dropped packets look like a hang, not a refusal — so from the other machine a
missing firewall rule is indistinguishable from the service being down. If you
are unsure which you have, check `netstat -an | findstr 8790` here first.

**3. On the laptop (the GeoHackers bot)**

In the GeoHackers `.env`, either name works — the bot reads
`WATCHDOG_GEOHACKER_URL` first, then `WATCHDOG_URL`:

```
WATCHDOG_GEOHACKER_URL=http://<WATCHDOG-TAILNET-IP>:8790
```

No path on the end. The old tunnel URL ended in `/watchdog` because ngrok routed
that prefix to the service; a direct address serves `/heartbeat` at its root, so
a leftover `/watchdog` would post to `/watchdog/heartbeat` and 404 exactly like
before.

Leave `WATCHDOG_HEARTBEAT_TOKEN` alone — it already matches. Then:

```bash
docker compose up -d bot
```

## Confirm it worked

From the laptop, before restarting anything:

```bash
curl -s -o /dev/null -w '%{http_code}\n' http://<WATCHDOG-TAILNET-IP>:8790/heartbeat
# 401 is the RIGHT answer here: the port is reachable and the route exists,
# it is simply refusing an unauthenticated request. 000 means unreachable —
# WATCHDOG_HOST is still loopback, or the machine is not on the tailnet.
```

Then in the bot's logs:

```bash
docker logs geohackers-bot-1 --tail 20 | grep -i watchdog
# the "Watchdog heartbeat failed: HTTP 404" line should stop appearing
```

A silent watchdog is the failure this is meant to prevent, so check the logs go
quiet rather than assuming they did.

## Why not keep a tunnel

A paid ngrok domain would also work. The tailnet is preferable because it is
already carrying the Pi's dashboard and publisher traffic, it needs no third
party in the path for two machines that both belong to you, and the address does
not change when a process restarts — which is the specific failure that took the
monitoring down.
