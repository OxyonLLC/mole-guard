<?php

// Where the GeoHackers verification server is reachable from THIS host.
// Same shape as ../../verify/api-proxy-secret.php: a file returning a string,
// because this host cannot set per-directory environment variables.
//
// Not the Tailscale funnel directly. The funnel answers 200 from the open
// internet but this host cannot open a connection to *.ts.net, so requests
// died as proxy_request_failed. WinLEW's ngrok tunnel is reachable from here
// and already publishes /geohackers-verify, so we ride that instead. The
// trailing path is kept -- api-proxy.php appends the request path to this
// base, and Mole-Guard strips /geohackers-verify before forwarding.
//
// Change this one line if the ngrok hostname changes.
return 'https://orthomorphic-laevorotatory-trista.ngrok-free.dev/geohackers-verify';
