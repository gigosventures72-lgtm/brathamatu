# Tenant starter catalogues

`TenantStarterCatalogueSeeder` creates an industry-relevant starter catalogue for every active tenant.

## Reusable execution

```bash
php artisan db:seed --class=Database\\Seeders\\TenantStarterCatalogueSeeder --force
```

The seeder is idempotent:

- Existing products are preserved.
- Missing template products are first-or-created by tenant and product name.
- Missing variants are first-or-created by tenant and SKU.
- Missing tenant/tenant-barcode combinations are preserved as unique records.
- Existing stock balances are preserved.
- `Main Till` is created only for tenants using `brathamatu_pos`.
- Other operating modes retain their catalogue without POS terminal creation.

## Templates

The seeder chooses templates by tenant industry/name:

- Restaurants, hotels, cafés and catering
- Pharmacies and healthcare
- Hardware and construction
- Bookshops and stationery
- Cosmetics and skincare
- Retail, supermarkets and FMCG
- Neutral general-retail starter items for unknown industries

Template entries are starter inventory, not verified supplier or real transaction data. Review costs, prices, units, SKUs and barcodes for each tenant before commercial use.
