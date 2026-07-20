<?php
declare(strict_types=1);

// Shared-host bridge: browser -> winlew.co/geohackers/api-proxy.php ->
// WinLEW's one reserved ngrok tunnel -> /geohackers-api -> GeoHackers API :8791.
$upstreamBase = getenv('GEOHACKERS_NGROK_API_BASE')
    ?: 'https://orthomorphic-laevorotatory-trista.ngrok-free.dev/geohackers-api';

$requestUri = $_SERVER['REQUEST_URI'] ?? '';
$marker = '/api-proxy.php';
$markerPosition = strpos($requestUri, $marker);
$suffix = $markerPosition === false ? '' : substr($requestUri, $markerPosition + strlen($marker));
$suffix = preg_replace('/[\r\n]/', '', $suffix ?? '') ?? '';
$targetUrl = rtrim($upstreamBase, '/') . ($suffix !== '' ? $suffix : '/');

$method = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
$requestBody = file_get_contents('php://input');
$forwardHeaders = [
    'Accept: ' . ($_SERVER['HTTP_ACCEPT'] ?? 'application/json'),
    'Content-Type: ' . ($_SERVER['CONTENT_TYPE'] ?? 'application/json'),
    'ngrok-skip-browser-warning: true',
];
if (!empty($_SERVER['HTTP_AUTHORIZATION'])) {
    $forwardHeaders[] = 'Authorization: ' . $_SERVER['HTTP_AUTHORIZATION'];
}

$curl = curl_init($targetUrl);
curl_setopt_array($curl, [
    CURLOPT_CUSTOMREQUEST => $method,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_FOLLOWLOCATION => false,
    CURLOPT_CONNECTTIMEOUT => 10,
    CURLOPT_TIMEOUT => 45,
    CURLOPT_HTTPHEADER => $forwardHeaders,
    CURLOPT_HEADERFUNCTION => static function ($curlHandle, string $headerLine): int {
        $length = strlen($headerLine);
        $parts = explode(':', $headerLine, 2);
        if (count($parts) !== 2) return $length;
        $name = strtolower(trim($parts[0]));
        if (in_array($name, ['content-type', 'cache-control', 'etag'], true)) {
            header(trim($parts[0]) . ': ' . trim($parts[1]));
        }
        return $length;
    },
]);
if (!in_array($method, ['GET', 'HEAD'], true) && $requestBody !== false) {
    curl_setopt($curl, CURLOPT_POSTFIELDS, $requestBody);
}

$responseBody = curl_exec($curl);
if ($responseBody === false) {
    http_response_code(502);
    header('Content-Type: application/json; charset=utf-8');
    echo json_encode(['ok' => false, 'error' => 'GeoHackers API bridge unavailable']);
    curl_close($curl);
    exit;
}

$status = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
curl_close($curl);
http_response_code($status > 0 ? $status : 502);
echo $responseBody;
