<?php

namespace App\Services\Imports;

/**
 * Registry of tenant data types that can be bulk-imported from a CSV/XLSX
 * file. Each type declares its permission, canonical fields (with header
 * aliases for auto-mapping), dedupe priority and sample template rows.
 */
final class ImportTypeRegistry
{
    /**
     * @return array<string, array{
     *     label: string,
     *     description: string,
     *     permission: string,
     *     fields: array<string, array{label: string, required?: bool, max?: int, aliases?: list<string>, format?: string}>,
     *     dedupe: list<string>,
     *     samples: list<list<string>>
     * }>
     */
    public function types(): array
    {
        return [
            'suppliers' => [
                'label' => 'Suppliers',
                'description' => 'Import your supplier directory — names, contacts, phones, emails, addresses and tax PINs used on purchases.',
                'permission' => 'pos.manage',
                'dedupe' => ['name'],
                'fields' => [
                    'name' => ['label' => 'Supplier name', 'required' => true, 'max' => 200, 'aliases' => ['supplier', 'supplier name', 'company', 'company name', 'vendor', 'vendor name', 'business name', 'organisation', 'organization']],
                    'contact_person' => ['label' => 'Contact person', 'max' => 200, 'aliases' => ['contact', 'contact name', 'person', 'attn', 'attention']],
                    'phone' => ['label' => 'Phone', 'max' => 50, 'aliases' => ['phone number', 'tel', 'telephone', 'mobile', 'contact phone', 'phone no']],
                    'email' => ['label' => 'Email', 'max' => 200, 'format' => 'email', 'aliases' => ['e-mail', 'email address', 'mail']],
                    'address' => ['label' => 'Address', 'max' => 500, 'aliases' => ['physical address', 'location', 'street']],
                    'tax_pin' => ['label' => 'Tax PIN', 'max' => 50, 'aliases' => ['kra pin', 'pin', 'tax id', 'tin', 'vat number']],
                    'notes' => ['label' => 'Notes', 'max' => 1000, 'aliases' => ['comments', 'remarks', 'description']],
                ],
                'samples' => [
                    ['Nairobi Wholesale Ltd', 'Grace Wanjiku', '+254712345678', 'orders@nairobiwholesale.co.ke', 'Enterprise Road, Industrial Area, Nairobi', 'P051234567X', 'Delivers twice weekly'],
                    ['Mombasa Fresh Foods', 'Omar Hassan', '+254722987654', 'sales@mombasafresh.co.ke', 'Mama Ngina Street, Mombasa', '', ''],
                ],
            ],
            'customers' => [
                'label' => 'Customers',
                'description' => 'Import your customer directory — names, phones, emails and loyalty IDs for POS sales and receipts.',
                'permission' => 'pos.sales.create',
                'dedupe' => ['phone', 'name'],
                'fields' => [
                    'name' => ['label' => 'Customer name', 'required' => true, 'max' => 200, 'aliases' => ['customer', 'customer name', 'client', 'client name', 'buyer', 'full name']],
                    'phone' => ['label' => 'Phone', 'max' => 50, 'aliases' => ['phone number', 'tel', 'telephone', 'mobile', 'msisdn', 'phone no']],
                    'email' => ['label' => 'Email', 'max' => 200, 'format' => 'email', 'aliases' => ['e-mail', 'email address', 'mail']],
                    'loyalty_id' => ['label' => 'Loyalty ID', 'max' => 100, 'aliases' => ['loyalty', 'loyalty number', 'member id', 'member number', 'card number']],
                    'reward_member' => ['label' => 'Reward scheme member', 'max' => 10, 'aliases' => ['reward', 'reward member', 'reward scheme', 'scheme member', 'loyalty member']],
                    'notes' => ['label' => 'Notes', 'max' => 1000, 'aliases' => ['comments', 'remarks', 'description']],
                ],
                'samples' => [
                    ['Jane Muthoni', '+254733123456', 'jane.muthoni@example.com', 'LOY-1001', 'Regular customer'],
                    ['Baraka Stores', '+254720555666', 'purchases@barakastores.co.ke', 'LOY-2044', ''],
                ],
            ],
            'staff' => [
                'label' => 'Staff invitations',
                'description' => 'Invite staff in bulk — each row creates an invitation email with a role. Staff set their own first password on acceptance.',
                'permission' => 'tenant.users.manage',
                'dedupe' => ['email'],
                'fields' => [
                    'email' => ['label' => 'Email', 'required' => true, 'max' => 255, 'format' => 'email', 'aliases' => ['e-mail', 'email address', 'work email', 'staff email']],
                    'name' => ['label' => 'Full name', 'max' => 200, 'aliases' => ['full name', 'staff name', 'employee name', 'employee', 'member name']],
                    'role' => ['label' => 'Role', 'required' => true, 'max' => 120, 'aliases' => ['job title', 'position', 'staff role', 'user role', 'access role']],
                    'branch' => ['label' => 'Branch', 'max' => 160, 'aliases' => ['branch name', 'location', 'site', 'store']],
                ],
                'samples' => [
                    ['amina@example.com', 'Amina Sheikh', 'pos-cashier', 'Main'],
                    ['brian@example.com', 'Brian Otieno', 'pos-manager', 'Branch 2'],
                ],
            ],
            'branches' => [
                'label' => 'Branches',
                'description' => 'Import your business locations — each branch can hold its own tills, stock locations and staff.',
                'permission' => 'branch.create',
                'dedupe' => ['name'],
                'fields' => [
                    'name' => ['label' => 'Branch name', 'required' => true, 'max' => 160, 'aliases' => ['branch', 'location', 'store', 'outlet', 'site', 'branch name']],
                    'code' => ['label' => 'Code', 'max' => 40, 'aliases' => ['branch code', 'location code', 'short code']],
                    'address' => ['label' => 'Address', 'max' => 255, 'aliases' => ['physical address', 'street']],
                    'city' => ['label' => 'City', 'max' => 120, 'aliases' => ['town', 'region']],
                    'phone' => ['label' => 'Phone', 'max' => 40, 'aliases' => ['phone number', 'tel', 'telephone', 'mobile']],
                    'email' => ['label' => 'Email', 'max' => 255, 'format' => 'email', 'aliases' => ['e-mail', 'email address', 'branch email']],
                    'status' => ['label' => 'Status', 'max' => 20, 'aliases' => ['state']],
                ],
                'samples' => [
                    ['Westlands Branch', 'WES', 'Mpaka Road, Westlands', 'Nairobi', '+254700111222', 'westlands@shop.co.ke', 'active'],
                    ['Mombasa Branch', 'MBA', 'Nkurumah Road, Nyali', 'Mombasa', '+254700333444', 'mombasa@shop.co.ke', 'active'],
                ],
            ],
            'pos_sales' => [
                'label' => 'POS sales history',
                'description' => 'Import sales from a previous POS system. Each row is one item line — rows sharing the same receipt/reference become a single sale. Stock levels are not affected.',
                'permission' => 'pos.manage',
                'dedupe' => [],
                'fields' => [
                    'reference' => ['label' => 'Receipt / sale reference', 'max' => 60, 'aliases' => ['receipt', 'receipt number', 'sale ref', 'sale reference', 'invoice', 'invoice number', 'order', 'order number', 'transaction', 'transaction id', 'sale number', 'bill number', 'receipt no']],
                    'sold_at' => ['label' => 'Sale date & time', 'max' => 40, 'format' => 'datetime', 'aliases' => ['date', 'sale date', 'datetime', 'timestamp', 'sold', 'created', 'transaction date', 'bill date']],
                    'product_name' => ['label' => 'Item name', 'required' => true, 'max' => 250, 'aliases' => ['item', 'product', 'description', 'item name', 'product name', 'goods', 'item description', 'product description']],
                    'sku' => ['label' => 'SKU / item code', 'max' => 100, 'aliases' => ['code', 'item code', 'product code', 'item sku', 'product sku', 'stock code']],
                    'barcode' => ['label' => 'Barcode', 'max' => 100, 'aliases' => ['bar code', 'ean', 'upc', 'scan code']],
                    'quantity' => ['label' => 'Quantity', 'required' => true, 'max' => 30, 'format' => 'number', 'aliases' => ['qty', 'units', 'amount sold', 'qty sold', 'no of items']],
                    'unit_price' => ['label' => 'Unit price', 'required' => true, 'max' => 30, 'format' => 'number', 'aliases' => ['price', 'unit price', 'rate', 'sell price', 'selling price', 'unit cost']],
                    'line_total' => ['label' => 'Line total', 'max' => 30, 'format' => 'number', 'aliases' => ['total', 'amount', 'line total', 'extended price', 'line amount', 'value']],
                    'tax_amount' => ['label' => 'Tax amount', 'max' => 30, 'format' => 'number', 'aliases' => ['tax', 'vat', 'tax amount', 'tax value']],
                    'discount_amount' => ['label' => 'Discount amount', 'max' => 30, 'format' => 'number', 'aliases' => ['discount', 'less discount', 'discount value']],
                    'payment_method' => ['label' => 'Payment method', 'max' => 40, 'aliases' => ['payment', 'pay method', 'mode of payment', 'tender', 'payment type', 'paid by']],
                    'amount_tendered' => ['label' => 'Amount tendered', 'max' => 30, 'format' => 'number', 'aliases' => ['tendered', 'cash tendered', 'amount paid', 'cash paid', 'paid amount']],
                    'customer_name' => ['label' => 'Customer name', 'max' => 200, 'aliases' => ['customer', 'client', 'buyer', 'customer name', 'member']],
                    'customer_phone' => ['label' => 'Customer phone', 'max' => 50, 'aliases' => ['customer phone', 'phone', 'mobile', 'msisdn', 'customer mobile', 'tel']],
                    'cashier' => ['label' => 'Cashier / seller', 'max' => 200, 'aliases' => ['seller', 'attendant', 'staff', 'cashier name', 'served by', 'sold by', 'operator']],
                    'branch' => ['label' => 'Branch', 'max' => 160, 'aliases' => ['branch name', 'location', 'store', 'outlet', 'site', 'branch name']],
                    'notes' => ['label' => 'Notes', 'max' => 1000, 'aliases' => ['comments', 'remarks', 'description notes']],
                ],
                'samples' => [
                    ['RCPT-1001', '2025-11-03 09:14', 'Coca-Cola 500ml', 'COLA500', '6161234567890', '2', '120.00', '240.00', '28.80', '0', 'cash', '500.00', 'Jane Muthoni', '+254733123456', 'Amina', 'Main', ''],
                    ['RCPT-1001', '2025-11-03 09:14', 'Bath Soap 125g', 'SOAP125', '', '1', '80.00', '80.00', '9.60', '0', 'cash', '', 'Jane Muthoni', '+254733123456', 'Amina', 'Main', ''],
                    ['RCPT-1002', '2025-11-03 09:31', 'Sugar 1kg', 'SUG1KG', '1234567890123', '1', '210.00', '210.00', '25.20', '10.00', 'mpesa', '210.00', '', '', 'Brian', 'Main', ''],
                ],
            ],
            'pos_purchases' => [
                'label' => 'Purchase history',
                'description' => 'Import goods received / supplier invoices from a previous POS. Each row is one item line — rows sharing the same reference become a single purchase. Imported purchases do not change stock levels.',
                'permission' => 'pos.manage',
                'dedupe' => [],
                'fields' => [
                    'reference' => ['label' => 'Invoice / GRN reference', 'max' => 60, 'aliases' => ['invoice', 'invoice number', 'grn', 'grn number', 'delivery note', 'purchase ref', 'purchase reference', 'order', 'order number', 'bill number', 'reference no']],
                    'purchase_date' => ['label' => 'Purchase date', 'max' => 40, 'format' => 'datetime', 'aliases' => ['date', 'purchase date', 'datetime', 'timestamp', 'received date', 'delivery date', 'invoice date', 'created']],
                    'supplier' => ['label' => 'Supplier name', 'required' => true, 'max' => 200, 'aliases' => ['supplier', 'vendor', 'supplier name', 'vendor name', 'company', 'company name', 'from', 'sold by']],
                    'product_name' => ['label' => 'Item name', 'required' => true, 'max' => 250, 'aliases' => ['item', 'product', 'description', 'item name', 'product name', 'goods', 'item description']],
                    'sku' => ['label' => 'SKU / item code', 'max' => 100, 'aliases' => ['code', 'item code', 'product code', 'item sku', 'product sku', 'stock code']],
                    'quantity' => ['label' => 'Quantity', 'required' => true, 'max' => 30, 'format' => 'number', 'aliases' => ['qty', 'units', 'quantity received', 'qty received', 'amount']],
                    'unit_cost' => ['label' => 'Unit cost', 'required' => true, 'max' => 30, 'format' => 'number', 'aliases' => ['cost', 'unit cost', 'price', 'unit price', 'rate', 'cost price', 'buying price']],
                    'line_total' => ['label' => 'Line total', 'max' => 30, 'format' => 'number', 'aliases' => ['total', 'amount', 'line total', 'extended price', 'line amount', 'value']],
                    'tax_amount' => ['label' => 'Tax amount', 'max' => 30, 'format' => 'number', 'aliases' => ['tax', 'vat', 'tax amount', 'tax value']],
                    'branch' => ['label' => 'Branch', 'max' => 160, 'aliases' => ['branch name', 'location', 'store', 'outlet', 'site', 'delivered to']],
                    'cashier' => ['label' => 'Received by', 'max' => 200, 'aliases' => ['received by', 'purchaser', 'buyer', 'clerk', 'staff', 'ordered by']],
                    'notes' => ['label' => 'Notes', 'max' => 1000, 'aliases' => ['comments', 'remarks', 'description notes']],
                ],
                'samples' => [
                    ['GRN-5001', '2025-11-02', 'Nairobi Wholesale Ltd', 'Coca-Cola 500ml (carton)', 'COLA-CTN', '10', '2400.00', '24000.00', '2880.00', 'Main', 'Amina', ''],
                    ['GRN-5001', '2025-11-02', 'Nairobi Wholesale Ltd', 'Bath Soap 125g (carton)', 'SOAP-CTN', '5', '1800.00', '9000.00', '1080.00', 'Main', 'Amina', ''],
                    ['INV-8812', '2025-11-04', 'Mombasa Fresh Foods', 'Fresh Milk 500ml', 'MILK500', '24', '54.00', '1296.00', '0', 'Main', 'Brian', ''],
                ],
            ],
            'stock_locations' => [
                'label' => 'Stock locations',
                'description' => 'Import warehouses, shops, shelves and bins where stock is kept — optionally assigned to a branch by name.',
                'permission' => 'branch.create',
                'dedupe' => ['name'],
                'fields' => [
                    'name' => ['label' => 'Location name', 'required' => true, 'max' => 160, 'aliases' => ['location', 'warehouse', 'store', 'shop', 'bin', 'shelf', 'aisle', 'name']],
                    'code' => ['label' => 'Code', 'max' => 40, 'aliases' => ['location code', 'short code', 'reference']],
                    'branch' => ['label' => 'Branch', 'max' => 160, 'aliases' => ['branch name', 'branch']],
                    'type' => ['label' => 'Type', 'max' => 20, 'aliases' => ['kind', 'location type']],
                    'status' => ['label' => 'Status', 'max' => 20, 'aliases' => ['state']],
                ],
                'samples' => [
                    ['Main Store', 'MAIN', 'Main', 'zone', 'active'],
                    ['Shelf A1', 'A1', 'Main', 'shelf', 'active'],
                    ['Cold Room', 'COLD', 'Main', 'zone', 'active'],
                ],
            ],
        ];
    }

    /**
     * @return array<string, array<string, mixed>>|null
     */
    public function definition(string $type): ?array
    {
        return $this->types()[$type] ?? null;
    }

    public function permission(string $type): ?string
    {
        return $this->definition($type)['permission'] ?? null;
    }

    /**
     * Canonical field => column header auto-mapping. Headers and aliases are
     * normalised (lowercase, punctuation collapsed) before comparison.
     *
     * @param  list<string>  $headers
     * @param  array<string, array<string, mixed>>  $fields
     * @return array<string, string>
     */
    public function autoMap(array $headers, array $fields): array
    {
        $mapping = [];
        $used = [];

        foreach ($fields as $field => $spec) {
            $candidates = array_merge(
                [$spec['label'] ?? $field],
                $spec['aliases'] ?? [],
                [$field],
            );
            $normalisedCandidates = array_map(
                fn (string $value): string => $this->normalise($value),
                $candidates,
            );

            foreach ($headers as $header) {
                if (isset($used[$header])) {
                    continue;
                }
                if (in_array($this->normalise($header), $normalisedCandidates, true)) {
                    $mapping[$field] = $header;
                    $used[$header] = true;
                    break;
                }
            }
        }

        return $mapping;
    }

    public function normalise(string $value): string
    {
        $value = mb_strtolower(trim($value));
        $value = (string) preg_replace('/[^a-z0-9]+/', ' ', $value);

        return trim((string) preg_replace('/\s+/', ' ', $value));
    }

    /**
     * Staff role column may contain a slug (pos-cashier) or a display name
     * (POS Cashier / Cashier) — resolve to the slug.
     */
    public function resolveRoleSlug(string $value): string
    {
        $normalised = mb_strtolower(trim($value));

        return match (true) {
            str_contains($normalised, 'cashier') => 'pos-cashier',
            str_contains($normalised, 'manager') => 'pos-manager',
            str_contains($normalised, 'admin') => 'business-admin',
            str_contains($normalised, 'owner') => 'business-owner',
            default => str_replace(' ', '-', $normalised),
        };
    }

    /**
     * Field names that must be mapped before an import can be validated.
     *
     * @param  array<string, array<string, mixed>>  $fields
     * @return list<string>
     */
    public function requiredFields(array $fields): array
    {
        return array_keys(array_filter($fields, fn (array $spec): bool => (bool) ($spec['required'] ?? false)));
    }
}
