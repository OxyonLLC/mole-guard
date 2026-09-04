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

**2. Bind the watchdog to that address**

In `.env` on this machine:

```
WATCHDOG_HOST=tailscale        # resolves this machine's tailnet IPv4 at startup
WATCHDOG_PORT=8790
```

If you prefer hardcoding the address, `WATCHDOG_HOST=<WATCHDOG-TAILNET-IP>`
still works.
> `<WATCHDOG-TAILNET-IP>` is a placeholder. Substitute the address the command
> above actually printed on that machine. Tailnet addresses all look alike —
> `100.x.y.z` — so an example copied verbatim will be accepted everywhere and
> reach nothing.

The tailnet address rather than `0.0.0.0`: same result for anything on the
tailnet, without also listening on the LAN and every other interface the box
has. `WATCHDOG_HOST=tailscale` fails closed on startup if the CLI is missing or
returns no IPv4, instead of quietly binding the wrong interface.

If you hardcode an address the machine does not actually have, Node exits with
`EADDRNOTAVAIL` and the watchdog never starts. From another machine that looks
identical to a firewall blocking the port, so check the service is actually
running before hunting for firewall rules:

```bash
tailscale ip -4                 # must match WATCHDOG_HOST exactly, unless WATCHDOG_HOST=tailscale
node src/runner.js watchdog     # should print "Watchdog web on http://100.x.y.z:8790"
```

Then restart the watchdog:

```bash
node src/runner.js watchdog
```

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
