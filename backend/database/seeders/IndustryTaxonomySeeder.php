<?php

namespace Database\Seeders;

use App\Models\BusinessCapability;
use App\Models\CapabilityEntitlement;
use App\Models\ConfigurationPack;
use App\Models\ConfigurationPackVersion;
use App\Models\ConfigurationRule;
use App\Models\IndustryCategory;
use App\Models\IndustryTaxonomyVersion;
use Illuminate\Database\Seeder;
use Illuminate\Support\Str;

class IndustryTaxonomySeeder extends Seeder
{
    /**
     * The category names and child names are the initial directory from the master
     * implementation specification. Capabilities are recommendations, not grants.
     */
    private const FAMILIES = [
        'retail-grocery' => [
            'name' => 'Grocery, supermarkets and convenience retail',
            'capabilities' => ['pos.barcode', 'pos.weighing', 'inventory.batch', 'inventory.expiry', 'inventory.transfers', 'purchasing.suppliers'],
            'attributes' => ['barcode', 'pack_size', 'unit_of_measure', 'batch_number', 'expiry_date', 'weight'],
            'questions' => ['Do you use barcode scanners?', 'Do you sell products by weight?', 'Do you track batches or expiry dates?'],
            'children' => ['Supermarkets and hypermarkets', 'Mini-markets and corner shops', 'Grocery stores and greengrocers', 'Butcheries and fishmongers', 'Bakeries and pastry shops', 'Dairy and frozen-food shops', 'Beverage and water shops', 'Health food stores', 'General stores and kiosks'],
        ],
        'fashion-apparel' => [
            'name' => 'Fashion, clothing and accessories',
            'capabilities' => ['pos.product-variants', 'pos.reservations', 'pos.returns', 'pos.promotions'],
            'attributes' => ['size', 'colour', 'material', 'collection', 'season'],
            'questions' => ['Do products use size and colour variants?', 'Do you offer alterations or reservations?'],
            'children' => ['Clothing boutiques', "Men's fashion", "Women's fashion", "Children's clothing", 'Shoes and footwear', 'Bags and leather goods', 'Jewellery and watches', 'Uniforms and workwear', 'Sportswear', 'Tailoring and alterations'],
        ],
        'electronics-appliances' => [
            'name' => 'Electronics and technology retail',
            'capabilities' => ['inventory.serial-numbers', 'pos.warranty', 'pos.bundles', 'service.jobs'],
            'attributes' => ['brand', 'model', 'serial_number', 'imei', 'warranty_period'],
            'questions' => ['Do you track serial numbers or IMEI?', 'Do you manage warranties or repairs?'],
            'children' => ['Mobile phone shops', 'Computer and laptop shops', 'Television and home electronics', 'Accessories and peripherals', 'Gaming shops', 'Appliance retailers', 'Camera and photography shops', 'Networking equipment suppliers', 'Solar and electrical electronics'],
        ],
        'hardware-construction' => [
            'name' => 'Hardware, construction and building materials',
            'capabilities' => ['inventory.multi-uom', 'sales.quotations', 'sales.delivery', 'sales.contractor-pricing'],
            'attributes' => ['unit_of_measure', 'length', 'area', 'volume', 'material', 'grade'],
            'questions' => ['Which units do you sell by: length, area, volume, weight or each?', 'Do you provide cutting or delivery?'],
            'children' => ['Hardware shops', 'Building material suppliers', 'Cement and aggregates', 'Plumbing suppliers', 'Electrical suppliers', 'Paint shops', 'Timber and lumber yards', 'Roofing and steel suppliers', 'Tiles and flooring', 'Tools and machinery', 'Glass and aluminium suppliers'],
        ],
        'automotive-spares' => [
            'name' => 'Automotive and spare parts',
            'capabilities' => ['catalogue.vehicle-fitment', 'inventory.serial-numbers', 'pos.warranty', 'service.jobs', 'service.staff-assignment'],
            'attributes' => ['part_number', 'vehicle_make', 'vehicle_model', 'vehicle_year', 'serial_number', 'warranty_period'],
            'questions' => ['Do you need vehicle make/model/year compatibility?', 'Do you provide repair or installation services?'],
            'children' => ['Motor vehicle spare parts', 'Motorcycle spare parts', 'Tyres and batteries', 'Lubricants and oils', 'Auto accessories', 'Vehicle dealerships', 'Car wash and detailing', 'Garage and repair shops', 'Auto body and paint shops', 'Agricultural machinery parts'],
        ],
        'pharmacy-health-retail' => [
            'name' => 'Pharmacy, medical and health retail',
            'risk' => 'high',
            'capabilities' => ['inventory.batch', 'inventory.expiry', 'inventory.recall', 'catalogue.restricted-products', 'health.authorised-dispensing'],
            'attributes' => ['batch_number', 'expiry_date', 'supplier', 'product_restriction', 'prescription_required'],
            'questions' => ['Do you manage batch and expiry information?', 'Which staff are authorised for restricted workflows?'],
            'children' => ['Community pharmacies', 'Hospital pharmacies', 'Medical supply shops', 'Medical equipment retailers', 'Optical shops', 'Orthopaedic suppliers', 'Laboratory supply shops', 'Veterinary pharmacies', 'Wellness and health-product shops'],
        ],
        'restaurants-food-service' => [
            'name' => 'Restaurants and food service',
            'capabilities' => ['pos.table-management', 'pos.kitchen-display', 'pos.modifiers', 'pos.split-bill', 'inventory.recipes', 'pos.delivery'],
            'attributes' => ['menu_category', 'modifier_group', 'recipe', 'allergen', 'service_channel'],
            'questions' => ['Do you serve dine-in, takeaway, delivery or a combination?', 'Do you use tables, kitchen tickets or recipes?'],
            'children' => ['Full-service restaurants', 'Fast-food outlets', 'Cafés and coffee shops', 'Pizzerias', 'Takeaways', 'Food courts', 'Food trucks', 'Catering companies', 'Cloud kitchens', 'Juice bars and smoothie shops', 'Bars and lounges'],
        ],
        'hotels-hospitality' => [
            'name' => 'Hotels, lodges and accommodation',
            'capabilities' => ['hospitality.rooms', 'hospitality.guest-accounts', 'pos.room-charges', 'hospitality.housekeeping'],
            'attributes' => ['room_type', 'occupancy', 'guest_account', 'minibar_item'],
            'questions' => ['Do you need room reservations and room charges?', 'Do you manage housekeeping or minibar stock?'],
            'children' => ['Hotels', 'Guest houses', 'Lodges', 'Resorts', 'Motels', 'Hostels', 'Serviced apartments', 'Bed and breakfasts', 'Campsites', 'Short-stay accommodation'],
        ],
        'food-production-bakery' => [
            'name' => 'Food production and catering operations',
            'capabilities' => ['manufacturing.bom', 'manufacturing.production', 'inventory.batch', 'inventory.expiry', 'inventory.yield'],
            'attributes' => ['recipe', 'ingredient', 'production_batch', 'yield', 'expiry_date', 'packaging'],
            'questions' => ['Do you produce finished goods from ingredients?', 'Do you track production batches, yield or wastage?'],
            'children' => ['Commercial bakeries', 'Meat processing', 'Food manufacturing', 'Dairy processing', 'Beverage production', 'Catering kitchens', 'Meal preparation businesses', 'Packaged food producers'],
        ],
        'beauty-salon-spa' => [
            'name' => 'Beauty, wellness and personal care',
            'capabilities' => ['service.catalogue', 'service.appointments', 'service.staff-calendars', 'service.commissions', 'inventory.consumables', 'pos.memberships'],
            'attributes' => ['service_duration', 'staff_member', 'appointment', 'consumable', 'membership'],
            'questions' => ['Do you take appointments?', 'Do you sell retail products or memberships?', 'Do you track staff commissions?'],
            'children' => ['Hair salons', 'Barbershops', 'Nail studios', 'Spas', 'Massage centres', 'Beauty clinics', 'Skincare shops', 'Cosmetics shops', 'Tattoo and piercing studios', 'Fitness and wellness studios'],
        ],
        'professional-personal-services' => [
            'name' => 'Professional and business services',
            'capabilities' => ['service.catalogue', 'service.jobs', 'service.staff-assignment', 'sales.quotations', 'finance.deposits'],
            'attributes' => ['service_type', 'billing_basis', 'job_status', 'assigned_staff', 'deposit'],
            'questions' => ['Do you bill hourly, by service or by fixed quotation?', 'Do you use job cards or assign staff?'],
            'children' => ['ICT and cyber cafés', 'Printing and photocopying', 'Graphic and web design', 'Repair and maintenance services', 'Consulting firms', 'Accounting and bookkeeping', 'Marketing agencies', 'Cleaning services', 'Security services', 'Equipment servicing'],
        ],
        'laundry-cleaning' => [
            'name' => 'Laundry and cleaning businesses',
            'capabilities' => ['service.jobs', 'service.item-tracking', 'service.delivery', 'inventory.consumables'],
            'attributes' => ['item_tag', 'weight', 'collection_date', 'delivery_date', 'job_status'],
            'questions' => ['Do you price by weight or by item?', 'Do you offer customer collection or delivery?'],
            'children' => ['Laundry shops', 'Dry cleaners', 'Linen services', 'Commercial laundries', 'Cleaning product retailers', 'Cleaning contractors'],
        ],
        'wholesale-distribution' => [
            'name' => 'Wholesale and distribution',
            'capabilities' => ['sales.price-tiers', 'sales.credit-controls', 'sales.order-fulfilment', 'sales.delivery', 'inventory.multi-warehouse', 'logistics.dispatch'],
            'attributes' => ['case_pack', 'pallet_quantity', 'price_tier', 'minimum_order_quantity', 'batch_number'],
            'questions' => ['Do customers have different price tiers or credit terms?', 'Do you dispatch deliveries or use multiple warehouses?'],
            'children' => ['General wholesalers', 'FMCG distributors', 'Food and beverage distributors', 'Pharmaceutical wholesalers', 'Electronics wholesalers', 'Agricultural input distributors', 'Importers and exporters', 'Cash-and-carry warehouses'],
        ],
        'manufacturing-assembly' => [
            'name' => 'Manufacturing and fabrication',
            'capabilities' => ['manufacturing.bom', 'manufacturing.production', 'manufacturing.work-in-progress', 'manufacturing.scrap', 'inventory.batch'],
            'attributes' => ['bill_of_materials', 'production_order', 'work_in_progress', 'yield', 'scrap', 'batch_number'],
            'questions' => ['Do you produce goods from raw materials?', 'Do you track work-in-progress, scrap or yield?'],
            'children' => ['General manufacturing', 'Furniture manufacturing', 'Metal fabrication', 'Textile and garment production', 'Plastic manufacturing', 'Chemical manufacturing', 'Packaging production', 'Construction product manufacturing', 'Workshop production'],
        ],
        'agriculture-agrovet' => [
            'name' => 'Agriculture and agribusiness',
            'risk' => 'high',
            'capabilities' => ['inventory.batch', 'inventory.expiry', 'inventory.traceability', 'agriculture.harvest-batches', 'inventory.multi-location'],
            'attributes' => ['lot_number', 'expiry_date', 'harvest_batch', 'season', 'weight', 'farm_location'],
            'questions' => ['Do you track farm inputs, harvest batches or expiry?', 'Do you need weight-based sales or multiple farm locations?'],
            'children' => ['Agrovet shops', 'Seed and fertilizer suppliers', 'Farm produce traders', 'Grain stores', 'Dairy farms', 'Poultry farms', 'Livestock businesses', 'Horticulture and flower farms', 'Agricultural equipment suppliers', 'Farm input distributors'],
        ],
        'furniture-home-goods' => [
            'name' => 'Furniture, home and lifestyle',
            'capabilities' => ['pos.product-variants', 'finance.deposits', 'sales.delivery', 'pos.warranty', 'inventory.multi-location'],
            'attributes' => ['dimensions', 'colour', 'material', 'made_to_order', 'warranty_period'],
            'questions' => ['Do you sell made-to-order or configurable products?', 'Do you schedule delivery or assembly?'],
            'children' => ['Furniture shops', 'Home décor', 'Mattress retailers', 'Home appliances', 'Kitchenware', 'Household goods', 'Lighting shops', 'Interior design suppliers', 'Home improvement retailers'],
        ],
        'fuel-energy-retail' => [
            'name' => 'Fuel and energy retail',
            'risk' => 'high',
            'capabilities' => ['pos.shift-management', 'inventory.tank-measurements', 'finance.reconciliation', 'inventory.batch', 'sales.price-controls'],
            'attributes' => ['tank_id', 'meter_reading', 'fuel_type', 'cylinder_deposit', 'delivery_reference'],
            'questions' => ['Do you need pump/nozzle or tank measurements?', 'Do you manage cylinder deposits or bulk deliveries?'],
            'children' => ['Petrol stations', 'LPG gas distributors', 'Cooking gas retailers', 'Solar equipment suppliers', 'Energy equipment and accessories', 'Lubricant and fuel distributors'],
        ],
        'education-institutional' => [
            'name' => 'Education and institutional operations',
            'capabilities' => ['catalogue.core', 'inventory.core', 'pos.sales', 'stocktaking.core', 'purchasing.suppliers'],
            'attributes' => ['institution', 'department', 'school_term', 'uniform_size'],
            'questions' => ['Do you operate a canteen or institutional store?', 'Do you sell uniforms or learning materials?'],
            'children' => ['Schools and colleges', 'Bookshops and stationery shops', 'Training centres', 'School canteens', 'Institutional stores', 'Uniform and learning-material suppliers'],
        ],
        'entertainment-events' => [
            'name' => 'Entertainment and recreation',
            'capabilities' => ['pos.ticketing', 'pos.event-management', 'rental.asset-tracking', 'pos.sales'],
            'attributes' => ['event', 'ticket_type', 'session', 'equipment_asset'],
            'questions' => ['Do you sell tickets, manage events or hire equipment?', 'Do you need session or venue capacity controls?'],
            'children' => ['Cinemas', 'Event venues', 'Gaming centres', 'Sports facilities', 'Ticketing businesses', 'Recreation centres', 'Equipment hire'],
        ],
        'rental-hire' => [
            'name' => 'Rental and leasing',
            'capabilities' => ['rental.asset-tracking', 'rental.bookings', 'rental.returns', 'finance.deposits', 'service.jobs'],
            'attributes' => ['asset_tag', 'rental_period', 'condition_out', 'condition_returned', 'deposit'],
            'questions' => ['Which assets do you rent?', 'Do you need booking, return-condition or deposit tracking?'],
            'children' => ['Tool and equipment hire', 'Vehicle rentals', 'Event equipment rental', 'Furniture and appliance hire', 'Construction machinery rental', 'Party equipment rental'],
        ],
        'transport-logistics' => [
            'name' => 'Transport, logistics and delivery',
            'capabilities' => ['logistics.dispatch', 'logistics.fleet', 'inventory.multi-warehouse', 'sales.delivery', 'service.jobs'],
            'attributes' => ['consignment', 'route', 'vehicle', 'fleet_supply', 'delivery_status'],
            'questions' => ['Do you manage consignments, fleet supplies or delivery routes?', 'Do you operate multiple warehouses?'],
            'children' => ['Courier services', 'Logistics companies', 'Transport operators', 'Warehousing', 'Delivery businesses', 'Moving services', 'Fleet-related supply businesses'],
        ],
        'books-stationery-office' => [
            'name' => 'Bookshops, stationery and office supplies',
            'capabilities' => ['pos.barcode', 'pos.product-variants', 'inventory.multi-uom', 'purchasing.suppliers'],
            'attributes' => ['isbn', 'publisher', 'school_level', 'pack_size', 'paper_size'],
            'questions' => ['Do you need ISBN lookup or school-level classification?', 'Do you sell supplies in packs and individual units?'],
            'children' => ['Bookshops', 'School stationery', 'Office supplies', 'Art and craft supplies', 'Printing materials', 'Packaging supplies'],
        ],
        'gifts-specialist-retail' => [
            'name' => 'Florists, gifts and specialty retail',
            'capabilities' => ['pos.product-variants', 'pos.bundles', 'pos.promotions', 'inventory.multi-uom'],
            'attributes' => ['occasion', 'colour', 'custom_message', 'bundle', 'season'],
            'questions' => ['Do you create custom arrangements or gift bundles?', 'Do you track seasonal or occasion-based collections?'],
            'children' => ['Flower shops', 'Gift shops', 'Toys and games', 'Party supplies', 'Religious and specialty goods', 'Crafts and souvenirs'],
        ],
        'mixed-hybrid' => [
            'name' => 'Other and mixed businesses',
            'capabilities' => ['catalogue.core', 'inventory.core', 'pos.sales', 'stocktaking.core', 'analytics.advanced'],
            'attributes' => ['activity', 'business_model', 'service_type', 'unit_of_measure'],
            'questions' => ['Which other business activities do you operate?', 'Which optional modules do you want to configure?'],
            'children' => ['Multi-activity businesses', 'Pop-up shops', 'Market traders', 'Online-only retailers', 'Marketplaces', 'Custom businesses not yet represented in the directory'],
        ],
        'property-facilities' => [
            'name' => 'Property and facilities operations',
            'capabilities' => ['catalogue.core', 'inventory.core', 'service.jobs', 'purchasing.suppliers'],
            'attributes' => ['property', 'facility', 'maintenance_job', 'assigned_team'],
            'questions' => ['Do you manage property or facilities supplies?', 'Do you track maintenance jobs and assigned teams?'],
            'children' => [],
        ],
    ];

    private const CAPABILITIES = [
        'catalogue.core' => ['Product catalogue', 'Core product catalogue management.', 'low'],
        'inventory.core' => ['Inventory control', 'Core stock and inventory operations.', 'low'],
        'pos.sales' => ['Point of sale', 'Point-of-sale sales and checkout workflows.', 'low'],
        'stocktaking.core' => ['Stocktaking', 'Core stocktaking workflows.', 'low'],
        'analytics.advanced' => ['Advanced analytics', 'Advanced reporting and analytics.', 'low'],
        'offline.pos' => ['Offline point of sale', 'Offline POS operation and synchronization.', 'high'],
        'managed-stocktaking' => ['Managed stocktaking', 'Managed stocktaking marketplace workflows.', 'high'],
        'pos.barcode' => ['Barcode checkout', 'Barcode scanning and rapid product lookup.', 'low'],
        'pos.weighing' => ['Weight-based checkout', 'Selling products by measured weight.', 'medium'],
        'inventory.batch' => ['Batch and lot tracking', 'Track stock by supplier or production batch.', 'medium'],
        'inventory.expiry' => ['Expiry management', 'Track expiry dates and related alerts.', 'medium'],
        'inventory.transfers' => ['Stock transfers', 'Move stock between branches and locations.', 'low'],
        'purchasing.suppliers' => ['Supplier purchasing', 'Supplier records and purchase workflows.', 'low'],
        'pos.product-variants' => ['Product variants', 'Variant matrices such as size, colour and material.', 'low'],
        'pos.reservations' => ['Reservations and lay-by', 'Reserve products for customers.', 'medium'],
        'pos.returns' => ['Returns', 'Process product returns.', 'medium'],
        'pos.promotions' => ['Promotions', 'Configure approved sales promotions.', 'medium'],
        'inventory.serial-numbers' => ['Serial number tracking', 'Track serialised inventory items.', 'medium'],
        'pos.warranty' => ['Warranty records', 'Record product warranty information.', 'medium'],
        'pos.bundles' => ['Product bundles', 'Sell related products as bundles.', 'low'],
        'service.jobs' => ['Service jobs', 'Manage job cards and service status.', 'low'],
        'service.staff-assignment' => ['Service staff assignment', 'Assign service jobs to staff.', 'low'],
        'catalogue.vehicle-fitment' => ['Vehicle fitment', 'Associate parts with vehicle compatibility.', 'low'],
        'catalogue.restricted-products' => ['Restricted product controls', 'Apply restricted-product handling controls.', 'high'],
        'health.authorised-dispensing' => ['Authorised dispensing', 'Limit dispensing workflows to authorised roles.', 'high'],
        'inventory.recall' => ['Product recall management', 'Identify and manage recalled stock.', 'high'],
        'pos.table-management' => ['Table management', 'Manage restaurant tables and service.', 'low'],
        'pos.kitchen-display' => ['Kitchen display', 'Route orders to kitchen display workflows.', 'low'],
        'pos.modifiers' => ['Order modifiers', 'Configure order modifiers and add-ons.', 'low'],
        'pos.split-bill' => ['Split bills', 'Split restaurant bills across payment methods or guests.', 'low'],
        'inventory.recipes' => ['Recipes and ingredients', 'Track recipes and ingredient deductions.', 'medium'],
        'pos.delivery' => ['Delivery orders', 'Manage takeaway and delivery orders.', 'low'],
        'hospitality.rooms' => ['Room operations', 'Manage room reservations and occupancy workflows.', 'medium'],
        'hospitality.guest-accounts' => ['Guest accounts', 'Track guest accounts and charges.', 'medium'],
        'pos.room-charges' => ['Room charges', 'Post approved service charges to guest rooms.', 'medium'],
        'hospitality.housekeeping' => ['Housekeeping', 'Track housekeeping and room readiness.', 'low'],
        'manufacturing.bom' => ['Bills of materials', 'Define raw material requirements for products.', 'medium'],
        'manufacturing.production' => ['Production orders', 'Track production batches and orders.', 'medium'],
        'inventory.yield' => ['Production yield', 'Track production yields and wastage.', 'medium'],
        'service.catalogue' => ['Service catalogue', 'List service offerings and rates.', 'low'],
        'service.appointments' => ['Appointments', 'Schedule customer service appointments.', 'low'],
        'service.staff-calendars' => ['Staff calendars', 'Coordinate appointments against staff availability.', 'low'],
        'service.commissions' => ['Staff commissions', 'Calculate configured service commissions.', 'medium'],
        'inventory.consumables' => ['Consumables tracking', 'Track consumables used during services.', 'low'],
        'pos.memberships' => ['Memberships and packages', 'Sell and manage service memberships and packages.', 'medium'],
        'service.item-tracking' => ['Service item tracking', 'Track customer items through service workflows.', 'low'],
        'service.delivery' => ['Service collection and delivery', 'Track customer collection and service delivery.', 'low'],
        'sales.price-tiers' => ['Customer price tiers', 'Configure customer-specific or volume price tiers.', 'medium'],
        'sales.credit-controls' => ['Customer credit controls', 'Manage approved credit limits and payment terms.', 'high'],
        'sales.order-fulfilment' => ['Order fulfilment', 'Track wholesale order fulfilment.', 'low'],
        'sales.delivery' => ['Delivery orders', 'Manage stock and customer delivery workflows.', 'low'],
        'inventory.multi-warehouse' => ['Multi-warehouse inventory', 'Manage stock across multiple warehouses.', 'low'],
        'logistics.dispatch' => ['Dispatch and routes', 'Prepare dispatches and delivery routes.', 'low'],
        'manufacturing.work-in-progress' => ['Work in progress', 'Track work-in-progress inventory.', 'medium'],
        'manufacturing.scrap' => ['Production scrap', 'Record and report production scrap.', 'medium'],
        'agriculture.harvest-batches' => ['Harvest batches', 'Track harvest lots and farm batches.', 'medium'],
        'inventory.traceability' => ['Supply traceability', 'Trace products through suppliers and locations.', 'medium'],
        'pos.shift-management' => ['POS shift management', 'Manage controlled cashier and pump shifts.', 'medium'],
        'inventory.tank-measurements' => ['Tank measurements', 'Record tank readings and fuel reconciliation.', 'high'],
        'finance.reconciliation' => ['Financial reconciliation', 'Reconcile operational and financial records.', 'high'],
        'sales.price-controls' => ['Price controls', 'Manage controlled price updates.', 'high'],
        'pos.ticketing' => ['Ticketing', 'Manage admission and ticket sales.', 'low'],
        'pos.event-management' => ['Event management', 'Configure event sales and admission workflows.', 'low'],
        'rental.asset-tracking' => ['Rental asset tracking', 'Track hire assets and their condition.', 'medium'],
        'rental.bookings' => ['Rental bookings', 'Schedule asset availability and bookings.', 'medium'],
        'rental.returns' => ['Rental returns', 'Record returned assets and their condition.', 'medium'],
        'finance.deposits' => ['Deposits', 'Manage recorded customer deposits.', 'high'],
        'logistics.fleet' => ['Fleet operations', 'Track fleet-related operational records.', 'medium'],
        'inventory.multi-location' => ['Multi-location stock', 'Track stock across branches and locations.', 'low'],
        'sales.quotations' => ['Sales quotations', 'Create and manage customer quotations.', 'low'],
        'sales.contractor-pricing' => ['Contractor pricing', 'Apply approved contractor price lists.', 'medium'],
        'inventory.multi-uom' => ['Multiple units of measure', 'Support configured units and pack conversions.', 'medium'],
    ];

    public function run(): void
    {
        foreach (self::CAPABILITIES as $slug => [$name, $description, $riskLevel]) {
            $capability = BusinessCapability::query()->updateOrCreate(
                ['slug' => $slug],
                ['name' => $name, 'description' => $description, 'status' => 'active', 'risk_level' => $riskLevel],
            );
            CapabilityEntitlement::query()->updateOrCreate(
                ['business_capability_id' => $capability->id],
                ['key' => $slug, 'value_type' => 'boolean', 'description' => $description],
            );
        }

        ConfigurationRule::query()->updateOrCreate(
            ['key' => 'business.profile'],
            [
                'name' => 'Industry business profile',
                'value_type' => 'object',
                'allowed_scopes' => ['tenant', 'activity', 'branch'],
                'risk_level' => 'low',
                'auto_apply' => false,
                'validation' => null,
                'is_system' => true,
                'is_active' => true,
            ],
        );

        $version = IndustryTaxonomyVersion::query()
            ->where('status', 'active')
            ->latest('id')
            ->firstOrFail();

        foreach (self::FAMILIES as $rootSlug => $family) {
            $root = $this->saveCategory($version, $rootSlug, null, $family['name'], $family);
            $this->saveConfigurationPack($root, null, $family, $rootSlug);

            foreach ($family['children'] as $index => $childName) {
                $childSlug = $rootSlug.'-'.Str::slug($childName);
                $child = $this->saveCategory($version, $childSlug, $root, $childName, $family, $index + 1);
                $this->saveConfigurationPack($child, $root, $family, $childSlug);
            }
        }
    }

    private function saveCategory(
        IndustryTaxonomyVersion $version,
        string $slug,
        ?IndustryCategory $parent,
        string $name,
        array $family,
        int $childOrder = 0,
    ): IndustryCategory {
        $stableKey = $parent === null ? $slug : $parent->stable_key.'-'.Str::after($slug, $parent->slug.'-');
        $packSlug = $this->packSlug($slug, $parent === null);

        return IndustryCategory::query()->updateOrCreate(
            ['industry_taxonomy_version_id' => $version->id, 'slug' => $slug],
            [
                'stable_key' => $stableKey,
                'parent_id' => $parent?->id,
                'name' => $name,
                'description' => $parent === null
                    ? $family['name'].' business configuration.'
                    : $name.' configuration under '.$parent->name.'.',
                'status' => 'active',
                'suggested_capabilities' => array_values(array_unique(array_merge(
                    ['catalogue.core', 'inventory.core', 'stocktaking.core'],
                    $family['capabilities'],
                ))),
                'required_onboarding_questions' => $family['questions'],
                'configuration_pack_refs' => [$packSlug],
                'suggested_catalogue_attributes' => $family['attributes'],
                'risk_classification' => $family['risk'] ?? 'low',
                'sort_order' => $parent === null ? $this->rootOrder($slug) : $parent->sort_order * 100 + $childOrder,
            ],
        );
    }

    private function saveConfigurationPack(
        IndustryCategory $category,
        ?IndustryCategory $parent,
        array $family,
        string $categorySlug,
    ): void {
        $slug = $this->packSlug($categorySlug, $parent === null);
        $pack = ConfigurationPack::query()->updateOrCreate(
            ['slug' => $slug],
            [
                'name' => $category->name.' configuration',
                'description' => 'Reviewable starting configuration for '.$category->name.'. Recommendations do not enable paid capabilities or bypass tenant permissions.',
                'industry_category_key' => $category->stable_key,
                'status' => 'active',
            ],
        );
        $profile = [
            'category_slug' => $category->slug,
            'category_name' => $category->name,
            'parent_slug' => $parent?->slug,
            'suggested_capabilities' => $category->suggested_capabilities,
            'suggested_catalogue_attributes' => $family['attributes'],
            'onboarding_questions' => $family['questions'],
            'risk_classification' => $category->risk_classification,
        ];
        $packVersion = ConfigurationPackVersion::query()->updateOrCreate(
            ['configuration_pack_id' => $pack->id, 'version' => 1],
            [
                'status' => 'published',
                'configuration' => [
                    'business.profile' => $profile,
                    'pos.catalogue.sort_mode' => 'name_asc',
                ],
                'changelog' => 'Initial category-specific configuration recommendations.',
                'published_at' => now(),
            ],
        );
        $capabilityIds = BusinessCapability::query()
            ->whereIn('slug', $category->suggested_capabilities)
            ->pluck('id')
            ->mapWithKeys(fn (int $id): array => [$id => ['is_required' => false]])
            ->all();
        $packVersion->capabilities()->sync($capabilityIds);
    }

    private function packSlug(string $categorySlug, bool $isRoot): string
    {
        if ($isRoot && $categorySlug === 'retail-grocery') {
            return 'retail-baseline';
        }

        return 'industry-'.$categorySlug;
    }

    private function rootOrder(string $slug): int
    {
        return (int) array_search($slug, array_keys(self::FAMILIES), true) + 1;
    }
}
