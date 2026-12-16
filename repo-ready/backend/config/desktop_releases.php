<?php

$allowedHosts = array_map(
    static fn (string $host): string => strtolower(trim($host)),
    explode(',', (string) env('BRATHAMATU_RELEASE_ALLOWED_HOSTS', 'communitygroup.co.ke')),
);
$downloadHost = strtolower(trim((string) env('BRATHAMATU_DOWNLOAD_HOST', 'communitygroup.co.ke')));

return [
    'allowed_hosts' => array_values(array_filter($allowedHosts)),
    'download_host' => $downloadHost,
];
