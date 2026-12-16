<?php

namespace App\Services\Tenancy;

use App\Services\Tenancy\Contracts\DomainDnsResolver;

final class SystemDomainDnsResolver implements DomainDnsResolver
{
    public function txtRecords(string $name): array
    {
        $records = @dns_get_record($name, DNS_TXT);

        if (! is_array($records)) {
            return [];
        }

        $values = [];

        foreach ($records as $record) {
            if (isset($record['txt']) && is_string($record['txt'])) {
                $values[] = $record['txt'];
            }

            foreach ((array) ($record['entries'] ?? []) as $entry) {
                if (is_string($entry)) {
                    $values[] = $entry;
                }
            }
        }

        return array_values(array_unique($values));
    }
}
