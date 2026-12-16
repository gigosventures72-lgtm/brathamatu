<?php

namespace App\Services\Tenancy\Contracts;

interface DomainDnsResolver
{
    /**
     * @return list<string>
     */
    public function txtRecords(string $name): array;
}
