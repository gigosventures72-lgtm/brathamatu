<?php

return [
    /*
    | Maximum number of products a single tenant may hold across every
    | catalogue version. Applies to manual creation, spreadsheet imports
    | and integration syncs — no tenant can exceed this catalogue size.
    */
    'max_products_per_tenant' => (int) env('CATALOGUE_MAX_PRODUCTS_PER_TENANT', 30000),
];
