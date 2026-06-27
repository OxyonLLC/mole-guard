<?php
/**
 * WinLEW shared-host API proxy
 *
 * Deploy this file at: /verify/api-proxy.php
 * Then set your verify page to:
 *   <html data-api-base="/verify/api-proxy.php">
 *
 * This keeps browser requests same-origin on winlew.co while forwarding
 * verification API calls to your live Mole Guard backend (ngrok or future API domain).
 */

$WINLEW_API_BASE = getenv('WINLEW_API_BASE') ?: 'https://orthomorphic-laevorotatory-trista.ngrok-free.dev';

$pathInfo = $_SERVER['PATH_INFO'] ?? '';
$requestUri = $_SERVER['REQUEST_URI'] ?? '';
if ($pathInfo === '' && strpos($requestUri, 'api-proxy.php/') !== false) {
    $parts = explode('api-proxy.php', $requestUri, 2);
    $pathInfo = $parts[1] ?? '';
}
if ($pathInfo === '' && isset($_GET['path'])) {
    $pathInfo = $_GET['path'];
}
if ($pathInfo === '' || $pathInfo === '/') {
    http_response_code(400);
    header('Content-Type: application/json');
    echo json_encode([
        'ok' => false,
        'error' => 'Missing proxied API path. Expected /api/wallet/challenge or /api/wallet/link'
    ]);
    exit;
}

$pathInfo = '/' . ltrim(parse_url($pathInfo, PHP_URL_PATH) ?: '', '/');
if (!preg_match('#^/(?:api|health)(?:/|$)#', $pathInfo)) {
    http_response_code(400);
    header('Content-Type: application/json');
    echo json_encode(['ok' => false, 'error' => 'invalid_proxy_path']);
    exit;
}

$target = rtrim($WINLEW_API_BASE, '/') . $pathInfo;
$forwardQuery = $_GET;
unset($forwardQuery['path']);
if (!empty($forwardQuery)) {
    $target .= '?' . http_build_query($forwardQuery);
}

$method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
$body = file_get_contents('php://input');

$headers = [
    'Content-Type: application/json',
    'Accept: application/json',
];

$ch = curl_init($target);
curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
curl_setopt($ch, CURLOPT_CUSTOMREQUEST, $method);
curl_setopt($ch, CURLOPT_HTTPHEADER, $headers);
curl_setopt($ch, CURLOPT_HEADER, true);
curl_setopt($ch, CURLOPT_FOLLOWLOCATION, false);
curl_setopt($ch, CURLOPT_TIMEOUT, 25);
if ($method !== 'GET' && $method !== 'HEAD') {
    curl_setopt($ch, CURLOPT_POSTFIELDS, $body);
}

$response = curl_exec($ch);
if ($response === false) {
    http_response_code(502);
    header('Content-Type: application/json');
    echo json_encode([
        'ok' => false,
        'error' => 'proxy_request_failed',
        'detail' => curl_error($ch),
    ]);
    curl_close($ch);
    exit;
}

$headerSize = curl_getinfo($ch, CURLINFO_HEADER_SIZE);
$statusCode = curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
$rawHeaders = substr($response, 0, $headerSize);
$responseBody = substr($response, $headerSize);
curl_close($ch);

http_response_code($statusCode ?: 200);
header('Content-Type: application/json');
header('Cache-Control: no-store');
echo $responseBody;
