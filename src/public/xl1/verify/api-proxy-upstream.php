<?php

// Where the GeoHackers verification server is reachable from THIS host.
// Same shape as ../../verify/api-proxy-secret.php: a file returning a string,
// because this host cannot set per-directory environment variables.
//
// A PLAIN (non-Funnel) *.ts.net address is unreachable from here -- this host
// is not joined to the tailnet, so it cannot resolve/dial one, which is why
// the previous value routed through WinLEW's ngrok tunnel + Mole-Guard's
// /geohackers-verify relay instead. A Tailscale FUNNEL is different: it
// exposes the service to the open internet over plain HTTPS, no tailnet
// membership required, so this host can reach it directly. Verified live
// 2026-09-13: https://lewsales-laptop-1.tailc3695.ts.net/health -> 200 from
// this exact host, no tailnet involved.
//
// The "-1" is a Tailscale name-collision suffix (another device already held
// "lewsales-laptop"), not a version marker -- don't drop it.
//
// No trailing path here (unlike the old ngrok value): the funnel exposes the
// GeoHackers bot's own port (8793) directly, so api-proxy.php's appended
// request path lands on the bot itself with nothing to strip.
//
// tailscale funnel --bg 8793 is NOT boot-persistent on that machine -- it
// needs restarting if Tailscale restarts there. If this starts failing again,
// check that funnel is still up before assuming this hostname changed again.
return 'https://lewsales-laptop-1.tailc3695.ts.net';
