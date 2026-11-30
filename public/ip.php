<?php
// Returns the visitor's IP address, so the lead written to the sheet can
// say where it came from. The browser cannot know its own public IP, and
// Apps Script is not told the caller's, so it has to be read here — on
// the one server the visitor is already talking to.
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store');

// Hostinger sits behind a proxy, so REMOTE_ADDR is the proxy and the real
// client is at the front of the forwarded list. Taking the first entry is
// the convention; it is also client-supplied, so it is worth knowing that
// a determined visitor can put anything there.
$ip = $_SERVER['REMOTE_ADDR'] ?? '';
foreach (['HTTP_CF_CONNECTING_IP', 'HTTP_X_REAL_IP', 'HTTP_X_FORWARDED_FOR'] as $header) {
    if (empty($_SERVER[$header])) {
        continue;
    }
    $candidate = trim(explode(',', $_SERVER[$header])[0]);
    if (filter_var($candidate, FILTER_VALIDATE_IP)) {
        $ip = $candidate;
        break;
    }
}

echo json_encode(['ip' => $ip]);
