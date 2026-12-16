<?php

namespace App\Support;

/**
 * CSV export helpers. Cells beginning with =, +, -, @, tab or carriage
 * return are interpreted as formulas by Excel and Google Sheets, so any
 * user-controlled value must pass through Csv::cell() before writing.
 */
final class Csv
{
    private const FORMULA_PREFIXES = ['=', '+', '-', '@', "\t", "\r"];

    public static function cell(mixed $value): string
    {
        $value = (string) $value;

        if ($value !== '' && in_array($value[0], self::FORMULA_PREFIXES, true)) {
            return "'".$value;
        }

        return $value;
    }

    /**
     * @param  array<int, mixed>  $row
     * @return array<int, string>
     */
    public static function row(array $row): array
    {
        return array_map(self::cell(...), $row);
    }
}
