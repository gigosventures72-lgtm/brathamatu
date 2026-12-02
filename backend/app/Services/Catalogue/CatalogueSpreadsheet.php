<?php

namespace App\Services\Catalogue;

use RuntimeException;
use Throwable;
use ZipArchive;
use Symfony\Component\HttpFoundation\StreamedResponse;

final class CatalogueSpreadsheet
{
    /**
     * @param  array<int, string>  $headers
     * @param  iterable<array<int, scalar|null>>  $rows
     */
    public function createWorkbook(string $sheetName, array $headers, iterable $rows): string
    {
        $path = tempnam(sys_get_temp_dir(), 'brathamatu-catalogue-');
        if ($path === false) {
            throw new RuntimeException('Unable to allocate a temporary catalogue workbook.');
        }

        if (! chmod($path, 0600)) {
            unlink($path);
            throw new RuntimeException('Unable to secure the temporary catalogue workbook.');
        }
        $archive = new ZipArchive;
        if ($archive->open($path, ZipArchive::CREATE | ZipArchive::OVERWRITE) !== true) {
            unlink($path);
            throw new RuntimeException('Unable to create the catalogue workbook archive.');
        }

        try {
            $sheetRows = [$this->rowXml(1, $headers)];
            $rowNumber = 2;
            foreach ($rows as $row) {
                $sheetRows[] = $this->rowXml($rowNumber, array_values($row));
                $rowNumber++;
            }

            $files = [
                '[Content_Types].xml' => $this->contentTypesXml(),
                '_rels/.rels' => $this->rootRelationshipsXml(),
                'xl/workbook.xml' => $this->workbookXml($sheetName),
                'xl/_rels/workbook.xml.rels' => $this->workbookRelationshipsXml(),
                'xl/worksheets/sheet1.xml' => $this->worksheetXml($sheetRows),
            ];

            foreach ($files as $name => $contents) {
                if (! $archive->addFromString($name, $contents)) {
                    throw new RuntimeException('Unable to write the catalogue workbook.');
                }
            }

            if (! $archive->close()) {
                throw new RuntimeException('Unable to finalize the catalogue workbook.');
            }
        } catch (Throwable $exception) {
            $archive->close();
            if (is_file($path)) {
                unlink($path);
            }

            throw $exception;
        }

        return $path;
    }

    public function download(string $path, string $filename): StreamedResponse
    {
        $size = filesize($path);
        if ($size === false) {
            throw new RuntimeException('Unable to determine the generated catalogue workbook size.');
        }

        $response = response()->streamDownload(
            static function () use ($path, $size): void {
                $stream = fopen($path, 'rb');
                if ($stream === false) {
                    throw new RuntimeException('Unable to open the generated catalogue workbook.');
                }

                try {
                    $sent = fpassthru($stream);
                    if ($sent !== $size) {
                        throw new RuntimeException('The catalogue workbook download was incomplete.');
                    }
                } finally {
                    fclose($stream);
                    if (is_file($path) && ! unlink($path)) {
                        logger()->error('Unable to remove a temporary catalogue workbook after download.');
                    }
                }
            },
            $filename,
            [
                'Cache-Control' => 'private, no-store',
                'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            ],
        );
        $response->headers->set('Content-Length', (string) $size);

        return $response;
    }

    /**
     * @param  array<int, mixed>  $values
     */
    private function rowXml(int $rowNumber, array $values): string
    {
        $cells = [];
        foreach (array_values($values) as $index => $value) {
            $reference = $this->columnName($index + 1).$rowNumber;
            $value = is_scalar($value) ? (string) $value : '';
            $value = preg_replace('/[\x00-\x08\x0B\x0C\x0E-\x1F]/u', '', $value) ?? '';
            $cells[] = '<c r="'.$reference.'" t="inlineStr"><is><t xml:space="preserve">'
                .$this->escape($value).'</t></is></c>';
        }

        return '<row r="'.$rowNumber.'">'.implode('', $cells).'</row>';
    }

    private function columnName(int $column): string
    {
        $name = '';
        while ($column > 0) {
            $remainder = ($column - 1) % 26;
            $name = chr(65 + $remainder).$name;
            $column = intdiv($column - 1, 26);
        }

        return $name;
    }

    private function escape(string $value): string
    {
        return htmlspecialchars($value, ENT_XML1 | ENT_QUOTES, 'UTF-8');
    }

    private function contentTypesXml(): string
    {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            .'<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
            .'<Default Extension="xml" ContentType="application/xml"/>'
            .'<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
            .'<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
            .'</Types>';
    }

    private function rootRelationshipsXml(): string
    {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            .'<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>'
            .'</Relationships>';
    }

    private function workbookXml(string $sheetName): string
    {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
            .'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
            .'<sheets><sheet name="'.$this->escape($sheetName).'" sheetId="1" r:id="rId1"/></sheets>'
            .'</workbook>';
    }

    private function workbookRelationshipsXml(): string
    {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
            .'<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
            .'</Relationships>';
    }

    /**
     * @param  array<int, string>  $rows
     */
    private function worksheetXml(array $rows): string
    {
        return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
            .'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            .'<sheetData>'.implode('', $rows).'</sheetData></worksheet>';
    }
}
