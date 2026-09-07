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

**2. Leave the watchdog on loopback**

```
WATCHDOG_HOST=127.0.0.1
WATCHDOG_PORT=8790
```

Unchanged from how it was, and that is the point. Nothing off-box needs to reach
this port: every client runs on this machine, and services elsewhere are polled
outbound instead of pushing in.

An earlier version of this document said `0.0.0.0` plus an inbound firewall
rule. That was in service of the GeoHackers bot heartbeating in, which never
worked -- every inbound port on this machine is filtered -- and which polling
made unnecessary. Opening a port to solve a problem, then solving it another
way, leaves an open port nobody needs.

**2b. Poll the other machine instead**

```
WATCHDOG_PROBES=geohackers-api=http://100.113.183.126:8791/health
```

Outbound, over the tailnet, so no firewall rule and no restart of the watched
service. A probe that answers writes the same `last_ts` a heartbeat does, so the
offline sweep and Discord alerts treat both kinds of service identically.

Restart the watchdog:

```bash
node src/runner.js watchdog
# expect: Watchdog web on http://127.0.0.1:8790
#         Probing 1 service(s): geohackers-api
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
