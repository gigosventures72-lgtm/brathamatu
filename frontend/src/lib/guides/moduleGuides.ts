/**
 * Contextual module guides.
 *
 * Each entry maps a set of route prefixes to a short module guide. Tips can be
 * narrowed by the viewer's permissions (`permissions`, any-of) and by the
 * tenant's industry categories (`categories`, matched against the tenant's
 * activity category slugs including their ancestors, so a tip tagged with a
 * root family like "pharmacy-health-retail" also applies to subcategories).
 */

export interface GuideTip {
  text: string;
  permissions?: string[];
  categories?: string[];
}

export interface ModuleGuide {
  id: string;
  title: string;
  summary: string;
  paths: string[];
  tips: GuideTip[];
}

function matches(pathname: string, paths: string[]): boolean {
  return paths.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

export const MODULE_GUIDES: ModuleGuide[] = [
  {
    id: "pos-terminal",
    title: "Point of sale terminal",
    summary: "The till — where sales happen.",
    paths: ["/pos/terminal"],
    tips: [
      {
        text: "Search by name or scan a barcode to add items. Arrow keys highlight products and Enter adds the highlighted one — a keyboard-only flow works well for fast selling.",
      },
      {
        text: "Use the section chips under the search bar to browse a whole category, and the Filters menu for brand or alphabetical browsing.",
      },
      {
        text: "Hold an order with the pause icon to serve the next customer, then resume it from the held-orders button in the cart header.",
      },
      {
        text: "Attach a customer on the cart before payment to build purchase history, enable loyalty points and allow credit sales.",
      },
      {
        text: "New order (cart header or toolbar) asks before discarding an unsent cart — use it to start a fresh sale cleanly.",
      },
      {
        text: "You can give discounts only within your limit — anything above it is sent to a manager for approval automatically.",
        permissions: ["pos.discount.create"],
      },
      {
        text: "If the till says POS is closed, sales are paused until opening time — browsing still works so you can prepare orders.",
        categories: ["restaurants-food-service", "hotels-hospitality"],
      },
      {
        text: "For dine-in orders set the table reference and order type before sending — it prints on the kitchen docket and receipt.",
        categories: ["restaurants-food-service"],
      },
      {
        text: "Check batch and expiry details on the product card before adding restricted or dated stock.",
        categories: ["pharmacy-health-retail", "retail-grocery", "food-production-bakery"],
      },
      {
        text: "Capture the customer reference and delivery mode on wholesale tickets so dispatch and credit stay accurate.",
        categories: ["wholesale-distribution"],
      },
    ],
  },
  {
    id: "pos-sales",
    title: "Sales history & credit",
    summary: "Every sale, receipt and outstanding balance.",
    paths: ["/pos/sales", "/pos/credit", "/pos/credit-customers"],
    tips: [
      {
        text: "Filter by date, cashier, terminal, payment mode, balance or discount to reconcile a trading day quickly.",
      },
      {
        text: "Click any sale for the itemised receipt: quantities, unit prices, line discounts, tax, payments and returns.",
      },
      {
        text: "The Discount filter isolates discounted sales — combine it with the Discounts given stat to review margin impact.",
        permissions: ["pos.manage", "report.view"],
      },
      {
        text: "Cost price, cost of goods and profit/loss only appear for managers and report viewers — cashiers see sale totals only.",
        permissions: ["pos.manage", "report.view"],
      },
      {
        text: "Credit sales keep an outstanding balance — collect payments from the sale detail or the customer's profile.",
      },
      {
        text: "Customer statements show every sale, payment and return for one account — use them for debt collection.",
      },
    ],
  },
  {
    id: "pos-discounts",
    title: "Discounts",
    summary: "Discount policies, limits and approvals.",
    paths: ["/pos/discounts"],
    tips: [
      {
        text: "Create policies to cap discounts by role, category or single product — add a validity window for promotions.",
        permissions: ["pos.manage"],
      },
      {
        text: "Pending requests land here for approval — approve or decline with a reason; every decision is audited.",
        permissions: ["pos.discount.approve", "pos.manage"],
      },
      {
        text: "Discounts given lists every discounted sale — use it to spot patterns and verify limits are respected.",
        permissions: ["pos.manage", "report.view"],
      },
      {
        text: "Discounts within your limit apply instantly at the till; larger ones wait for a manager automatically.",
        permissions: ["pos.discount.create"],
      },
      {
        text: "A product's own discount % auto-applies at the till and does not consume the cashier's allowance.",
        permissions: ["pos.manage"],
      },
    ],
  },
  {
    id: "pos-customers",
    title: "Customers",
    summary: "Customer profiles, credit accounts and purchase history.",
    paths: ["/pos/customers", "/pos/customers/$customerId"],
    tips: [
      {
        text: "Search customers by name or phone at the till — attaching one links the sale to their history and loyalty account.",
      },
      {
        text: "A customer profile shows sales history, outstanding credit, statements and loyalty balance in one place.",
      },
      {
        text: "Walk-in sales stay anonymous until a customer is attached — loyalty points are only earned on identified sales.",
      },
      {
        text: "Credit customers track balances automatically — set credit limits per customer to control exposure.",
        permissions: ["pos.manage"],
      },
    ],
  },
  {
    id: "pos-loyalty",
    title: "Loyalty",
    summary: "Points, rewards and member balances.",
    paths: ["/pos/loyalty"],
    tips: [
      {
        text: "Members earn points on paid sales and redeem them at checkout for an instant discount.",
      },
      {
        text: "Redemption has a minimum points threshold — the till shows the minimum and the value before you redeem.",
      },
      {
        text: "Earn and redeem rates, plus the minimum redemption, are configured in POS configuration.",
        permissions: ["pos.manage"],
      },
      {
        text: "Only identified customers earn points — attach a customer to every sale you want rewarded.",
      },
    ],
  },
  {
    id: "pos-stock-ops",
    title: "Purchases, suppliers & transfers",
    summary: "Stock coming in and moving between locations.",
    paths: ["/pos/purchases", "/pos/suppliers", "/pos/transfers"],
    tips: [
      {
        text: "Record supplier invoices when stock arrives — received quantities update inventory and cost prices.",
      },
      {
        text: "Cost prices captured on purchases feed the profit figures in sales reports — keep them accurate.",
        permissions: ["pos.manage", "report.view"],
      },
      {
        text: "Transfers move stock between branches — quantities update on both sides once the transfer is received.",
      },
      {
        text: "Keep supplier contacts and product links current so reordering stays fast during stockouts.",
      },
      {
        text: "Batch and expiry fields on purchase lines matter for perishables — capture them at receiving, not later.",
        categories: ["retail-grocery", "pharmacy-health-retail", "food-production-bakery"],
      },
    ],
  },
  {
    id: "pos-documents",
    title: "Documents",
    summary: "Quotations, invoices and formal documents.",
    paths: ["/pos/documents"],
    tips: [
      {
        text: "Generate quotations and invoices for customers who arrange payment later — they share the same product and pricing data as the till.",
      },
      {
        text: "Documents keep a paper trail for B2B customers — useful for schools, offices and contractor accounts.",
        categories: ["hardware-construction", "electronics-appliances", "wholesale-distribution"],
      },
    ],
  },
  {
    id: "pos-backoffice",
    title: "Back office",
    summary: "Shifts, cash reconciliation and oversight.",
    paths: [
      "/pos/back-office",
      "/pos/shifts",
      "/pos/daily-summary",
      "/pos/cash-differences",
      "/pos/fraud",
    ],
    tips: [
      {
        text: "Open a shift with a float before selling and close it with counted cash — the system logs the variance automatically.",
        permissions: ["pos.shift.open", "pos.shift.close", "pos.manage"],
      },
      {
        text: "Daily summary reconciles sales, refunds and cash movements per day per terminal.",
        permissions: ["pos.manage", "report.view"],
      },
      {
        text: "Cash differences lists every variance — each entry links to the shift and the cashier who closed it.",
        permissions: ["pos.manage"],
      },
      {
        text: "Suspicious activity flags voids, price overrides and unusual discounts for review — check it daily.",
        permissions: ["pos.manage"],
      },
      {
        text: "Only the cashier who opened a shift can close it — handovers need a manager or a fresh shift.",
      },
    ],
  },
  {
    id: "pos-terminals",
    title: "Terminals, configuration & devices",
    summary: "Tills, printer, scanner and module settings.",
    paths: ["/pos/terminals", "/pos/configuration", "/pos/devices"],
    tips: [
      {
        text: "Each terminal is a till — give each one a clear name and assign the activities it sells.",
        permissions: ["pos.manage"],
      },
      {
        text: "Devices & printing sets the receipt printer and barcode scanner once for every till and count screen in the business.",
        permissions: ["pos.manage", "tenant.update"],
      },
      {
        text: "Enable the phone scanner to let a second phone feed barcodes via QR — useful during busy periods and stocktakes.",
        permissions: ["pos.manage", "tenant.update"],
      },
      {
        text: "Operating hours on a terminal pause selling outside service times while still allowing browsing.",
        permissions: ["pos.manage"],
      },
      {
        text: "POS configuration covers tax, receipt branding, loyalty rates and discount defaults for the whole business.",
        permissions: ["pos.manage", "tenant.update"],
      },
    ],
  },
  {
    id: "pos-stocktake",
    title: "POS stocktake",
    summary: "Counting stock from the till.",
    paths: ["/pos/stocktake"],
    tips: [
      {
        text: "Run counts from the terminal — scan or search items and enter counted quantities section by section.",
      },
      {
        text: "Submitted counts go to review — managers approve variances before stock levels are adjusted.",
        permissions: ["stocktake.review", "stocktake.manage", "pos.manage"],
      },
      {
        text: "Use the phone scanner during counts so a second person can feed barcodes while you count.",
      },
      {
        text: "Count outside trading hours where possible — sales during a count create variances that need explaining.",
      },
    ],
  },
  {
    id: "catalogue",
    title: "Catalogue & imports",
    summary: "Products, prices, barcodes and bulk uploads.",
    paths: ["/business/catalogue", "/business/imports"],
    tips: [
      {
        text: "Every sellable product needs a name, unit and selling price — add barcodes so tills and counters can scan them.",
        permissions: ["catalogue.view", "catalogue.create", "catalogue.update"],
      },
      {
        text: "Product discount % auto-applies at the till; max staff discount % caps what cashiers can give on that item.",
        permissions: ["catalogue.update", "pos.manage"],
      },
      {
        text: "Use Edit on any product row to update price, cost, discounts, units and status without leaving the table.",
        permissions: ["catalogue.update"],
      },
      {
        text: "CSV/XLSX imports create or update products in bulk — map the columns once and reuse the template for restocks.",
        permissions: ["catalogue.import", "catalogue.create", "catalogue.update", "import.manage"],
      },
      {
        text: "Capture serial numbers, IMEI or warranty fields in product attributes for electronics stock.",
        categories: ["electronics-appliances", "automotive-spares"],
      },
      {
        text: "Size and colour variants keep fashion stock accurate — sell variants, not separate products.",
        categories: ["fashion-apparel"],
      },
      {
        text: "Keep pack sizes and units of measure consistent — they drive scale pricing and receiving quantities.",
        categories: ["retail-grocery", "hardware-construction", "wholesale-distribution"],
      },
    ],
  },
  {
    id: "inventory",
    title: "Inventory & alerts",
    summary: "Stock levels, reorder points and warnings.",
    paths: ["/business/inventory"],
    tips: [
      {
        text: "Each product has a reorder level — low-stock alerts fire when counts drop below it.",
      },
      {
        text: "Raise purchase orders directly from alerts so bestsellers never sit empty.",
        permissions: ["inventory.manage", "purchasing.manage", "pos.manage"],
      },
      {
        text: "Batch and expiry tracking keeps dated stock safe — review expiry alerts weekly for perishables.",
        categories: ["retail-grocery", "pharmacy-health-retail", "food-production-bakery"],
      },
      {
        text: "Serial-numbered items track individually — use them for phones, appliances and warranty stock.",
        categories: ["electronics-appliances", "automotive-spares"],
      },
    ],
  },
  {
    id: "stocktake",
    title: "Stocktaking",
    summary: "Count jobs, counters, reviews and schedules.",
    paths: ["/business/stocktaking", "/business/schedules"],
    tips: [
      {
        text: "Request a count with the sections and counters you need — BrathaMatu assigns a verified count profile to each job.",
        permissions: ["stocktake.request.create", "stocktake.schedule.manage"],
      },
      {
        text: "Counters only see their assigned sections — progress updates live so you can rebalance workloads.",
      },
      {
        text: "Review counts before approving — rejected variances go back to counters with notes; approved ones adjust stock.",
        permissions: ["stocktake.review", "stocktake.manage"],
      },
      {
        text: "Recurring schedules generate jobs automatically — set weekly, monthly or quarterly rhythms for routine counts.",
        permissions: ["stocktake.schedule.manage"],
      },
      {
        text: "Counting devices (scanner mode, phone QR scan) are configured once and shared by every count screen.",
        permissions: ["stocktake.schedule.manage", "tenant.update", "pos.manage"],
      },
      {
        text: "Schedule counts outside trading hours where possible — daytime sales create variances that slow review.",
      },
    ],
  },
  {
    id: "reports",
    title: "Reports",
    summary: "Sales, stock and business performance.",
    paths: ["/business/reports"],
    tips: [
      {
        text: "Filter reports by date range and branch — export for your accountant at month end.",
      },
      {
        text: "Gross margin figures depend on accurate cost prices — keep purchase costs and product costs up to date.",
        permissions: ["report.view", "pos.manage"],
      },
      {
        text: "Discount and void reports are the fastest way to spot leakage — review them weekly.",
        permissions: ["report.view", "pos.manage"],
      },
    ],
  },
  {
    id: "team",
    title: "Team, audit & locations",
    summary: "Staff access, branches and the activity log.",
    paths: ["/business/team", "/business/audit", "/business/locations"],
    tips: [
      {
        text: "Invite staff with roles and permissions — grant discount rights sparingly and set a per-member discount limit.",
        permissions: ["tenant.members.manage", "tenant.update"],
      },
      {
        text: "A member's discount limit can be set at invite and edited later — it can only tighten, never exceed, the business cap.",
        permissions: ["tenant.members.manage", "tenant.update"],
      },
      {
        text: "Audit log records sensitive actions — voids, price edits, discount approvals and access changes.",
        permissions: ["audit.view", "tenant.update"],
      },
      {
        text: "Branches scope terminals, stock and reports — assign staff to the branch they actually work in.",
        permissions: ["tenant.branches.manage", "tenant.update"],
      },
      {
        text: "Pending invitations can be edited or revoked before the invitee accepts — resend if details change.",
        permissions: ["tenant.members.manage", "tenant.update"],
      },
    ],
  },
  {
    id: "settings",
    title: "Settings & integrations",
    summary: "Business profile, payments, marketplace and referrals.",
    paths: [
      "/settings",
      "/business/integrations",
      "/business/marketplace",
      "/business/referrals",
      "/marketplace",
    ],
    tips: [
      {
        text: "Business profile, receipt branding, tax settings and module access live under Settings.",
        permissions: ["tenant.update"],
      },
      {
        text: "M-Pesa STK push needs Daraja credentials — configure them under Integrations or tills record M-Pesa sales without a prompt.",
        permissions: ["tenant.update", "settings.manage"],
      },
      {
        text: "Marketplace listings share your catalogue and stock — delist or price carefully since orders decrement inventory.",
        permissions: ["tenant.update", "marketplace.manage"],
      },
      {
        text: "Referral links earn credit when new businesses join — share yours from Referrals.",
      },
    ],
  },
  {
    id: "agents",
    title: "Agent workspace",
    summary: "Referrals, commissions and payouts.",
    paths: ["/agent", "/agents"],
    tips: [
      {
        text: "Share your referral link — you earn a commission when referred businesses activate their subscription.",
      },
      {
        text: "Track referrals, pending commissions and payout history here — requests are reviewed before payment.",
      },
      {
        text: "Keep your agent profile and payout details current so commissions are not held up.",
      },
    ],
  },
  {
    id: "workforce",
    title: "Workforce",
    summary: "Counting assignments and earnings.",
    paths: ["/workforce"],
    tips: [
      {
        text: "Your assignments show the stocktake sections allocated to you — open one to start counting.",
      },
      {
        text: "Scan barcodes with a phone or scanner to speed up counting; every scan is timestamped for review.",
      },
      {
        text: "Earnings accumulate per approved count — check your profile for rates and payout status.",
      },
    ],
  },
  {
    id: "account",
    title: "Account",
    summary: "Profile, notifications and support.",
    paths: ["/profile", "/notifications", "/support"],
    tips: [
      {
        text: "Keep your profile and password current — notifications flag stock alerts, approvals and security events.",
      },
      {
        text: "Support connects you to the BrathaMatu team — include the business name and page when reporting issues.",
      },
    ],
  },
];

export const FALLBACK_GUIDE: ModuleGuide = {
  id: "workspace",
  title: "Workspace",
  summary: "Your business hub.",
  paths: [],
  tips: [
    {
      text: "Use the sidebar to move between modules — each section groups related pages for your role.",
    },
    {
      text: "Ctrl/⌘ K opens quick search for any page in the workspace.",
    },
    {
      text: "Notifications flag approvals, stock alerts and security events that need your attention.",
    },
    {
      text: "The guide button in the top bar always shows tips for the page you are on.",
    },
  ],
};

export function findModuleGuide(pathname: string): ModuleGuide {
  return MODULE_GUIDES.find((guide) => matches(pathname, guide.paths)) ?? FALLBACK_GUIDE;
}

export function tipAllowed(tip: GuideTip, permissions: string[], categoryKeys: Set<string>): boolean {
  if (tip.permissions && tip.permissions.length > 0) {
    if (!tip.permissions.some((permission) => permissions.includes(permission))) return false;
  }
  if (tip.categories && tip.categories.length > 0) {
    if (!tip.categories.some((category) => categoryKeys.has(category))) return false;
  }
  return true;
}
