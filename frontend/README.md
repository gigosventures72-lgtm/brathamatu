# BrathaMatu Premium

clone https://github.com/muindumonica-svg/frontend1.gitBRATHAMATU PREMIUM HOMEPAGE ADD-ON FOR LOVABLE

Transform the existing BrathaMatu homepage into a world-class premium SaaS experience. Use beautiful, high-quality, appropriately licensed images relevant to stocktaking, retail, warehouses, barcode scanning, inventory management and POS. Create a stunning responsive hero with strong headline, concise value proposition, working CTAs connected to existing routes, and a polished product preview. Add elegant feature cards for Smart Stocktaking, Powerful POS, Inventory Control and Business Insights, each with consistent image treatments, refined typography, subtle hover effects and working links to existing pages. Include platform capabilities, how it works, stocktaking marketplace, POS and inventory showcase, business benefits, a strong CTA and professional footer. Use a cohesive premium colour palette, excellent typography, balanced whitespace, subtle animations, refined shadows, consistent radii and polished responsive layouts. Avoid generic templates, clutter, cartoon illustrations and excessive gradients. Do not invent testimonials, customer logos, statistics, partnerships or claims. Use real existing data where applicable. Optimise images, lazy-load below-the-fold content, preserve SEO and accessibility. CRITICAL: transform the existing homepage and code only; do not rebuild the app. Preserve all existing routes, authentication, React architecture, API integrations, Laravel API contract, permissions and functionality. Do not modify the backend or introduce mock data. Every CTA and navigation link must work. Ensure the homepage design matches the premium dashboards, sidebar, forms and POS terminal. The final result must look like an expensive, polished international SaaS platform.

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/91f51116-9ee6-4722-9807-43cc59807230).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```

## Local full-stack (frontend + Laravel API)

This repo also contains the Laravel backend in `backend/` (PHP 8.4, MySQL/MariaDB, Redis).

```sh
./scripts/setup.sh   # one-time: composer install, .env, npm install, migrate --seed
./scripts/dev.sh     # starts the API on :8000 and the frontend dev server
```

Demo logins (password `Password1!`): `superadmin@brathamatu.test` (platform super admin),
`owner@demosupermarket.test` (tenant owner), `cashier@demosupermarket.test` (POS).
