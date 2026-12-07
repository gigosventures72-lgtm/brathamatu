import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  Barcode,
  Building2,
  CalendarClock,
  ClipboardCheck,
  LineChart,
  PackageSearch,
  Receipt,
  ShieldCheck,
  Store,
  Truck,
  Users,
  Wallet,
  WifiOff,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import heroImage from "../../assets/home/hero.webp";
import insightsImage from "../../assets/home/insights.webp";
import inventoryImage from "../../assets/home/inventory.webp";
import marketplaceImage from "../../assets/home/marketplace.webp";
import posImage from "../../assets/home/pos.webp";
import stocktakingImage from "../../assets/home/stocktaking.webp";
import { cta } from "../home/cta";
import { SiteFooter } from "../home/SiteFooter";
import { SiteHeader } from "../home/SiteHeader";
import { useHasSession } from "../home/useHasSession";

/* ------------------------------------------------------------------ */

type LandingFeature = { icon: LucideIcon; title: string; body: string };
type LandingStep = { title: string; body: string };
type LandingLink = { label: string; body: string; to: string };

type LandingConfig = {
  eyebrow: string;
  title: string;
  description: string;
  heroImage: string;
  heroAlt: string;
  chips: string[];
  secondary?: { label: string; to: string };
  featuresEyebrow: string;
  featuresTitle: string;
  featuresIntro: string;
  features: LandingFeature[];
  bandImage: string;
  bandAlt: string;
  bandCaption: string;
  stepsEyebrow: string;
  stepsTitle: string;
  stepsIntro?: string;
  steps: LandingStep[];
  links?: { eyebrow: string; title: string; items: LandingLink[] };
  finalTitle: string;
  finalBody: string;
};

function LandingPage({ config }: { config: LandingConfig }) {
  const hasSession = useHasSession();
  return (
    <div className="min-h-screen bg-background text-foreground">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:text-primary-foreground"
      >
        Skip to content
      </a>
      <SiteHeader hasSession={hasSession} />
      <main id="main">
        <Hero config={config} hasSession={hasSession} />
        <FeatureGrid config={config} />
        <ImageBand config={config} />
        <Steps config={config} />
        {config.links && <LinkCards config={config} />}
        <FinalCta config={config} hasSession={hasSession} />
      </main>
      <SiteFooter />
    </div>
  );
}

/* ------------------------------------------------------------------ */

function Hero({ config, hasSession }: { config: LandingConfig; hasSession: boolean }) {
  return (
    <section aria-labelledby="landing-title" className="relative overflow-hidden">
      <div
        aria-hidden="true"
        className="grain-grid pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_at_top_left,black_20%,transparent_70%)]"
      />
      <div className="container-site relative grid items-center gap-16 pb-20 pt-12 sm:pt-16 lg:grid-cols-[1.02fr_1fr] lg:gap-12 lg:pb-28 lg:pt-20">
        <div className="max-w-xl">
          <p className="rise eyebrow inline-flex items-center gap-2 rounded-full border border-border bg-card px-3 py-1.5 shadow-soft">
            <span className="h-1.5 w-1.5 rounded-full bg-signal" />
            {config.eyebrow}
          </p>
          <h1
            id="landing-title"
            className="rise headline mt-6 text-[2.4rem] text-foreground [animation-delay:80ms] sm:text-5xl lg:text-[3.6rem]"
          >
            {config.title}
          </h1>
          <p className="rise mt-6 max-w-lg text-lg leading-relaxed text-muted-foreground [animation-delay:160ms]">
            {config.description}
          </p>
          <ul className="rise mt-6 flex flex-wrap gap-2 [animation-delay:200ms]">
            {config.chips.map((chip) => (
              <li
                key={chip}
                className="rounded-full border border-border bg-card px-3 py-1 text-xs font-medium text-muted-foreground"
              >
                {chip}
              </li>
            ))}
          </ul>
          <div className="rise mt-9 flex flex-col gap-3 [animation-delay:240ms] sm:flex-row">
            {hasSession ? (
              <Link to="/app" className={cta({ size: "lg" })}>
                Open your workspace <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              <Link to="/register" className={cta({ size: "lg" })}>
                Create your workspace <ArrowRight className="h-4 w-4" />
              </Link>
            )}
            {config.secondary && (
              <Link to={config.secondary.to} className={cta({ variant: "outline", size: "lg" })}>
                {config.secondary.label}
              </Link>
            )}
          </div>
          <p className="rise mt-6 text-sm text-muted-foreground [animation-delay:320ms]">
            New here?{" "}
            <Link
              to="/register"
              className="font-medium text-primary underline-offset-4 hover:underline"
            >
              Register your business
            </Link>{" "}
            — it takes a few minutes.
          </p>
        </div>

        <div className="rise relative mx-auto w-full max-w-xl [animation-delay:200ms] lg:max-w-none">
          <div className="relative aspect-[4/5] overflow-hidden rounded-3xl shadow-float sm:aspect-[5/4] lg:aspect-[4/5]">
            <img
              src={config.heroImage}
              alt={config.heroAlt}
              width={1800}
              height={1200}
              fetchPriority="high"
              decoding="async"
              className="h-full w-full object-cover"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-t from-night/45 via-transparent to-transparent"
            />
          </div>
        </div>
      </div>

      <div className="border-y border-border bg-paper">
        <div className="container-site flex flex-col gap-4 py-6 sm:flex-row sm:items-center sm:gap-10">
          <p className="shrink-0 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            Built for inventory-heavy businesses
          </p>
          <ul className="flex flex-wrap gap-x-8 gap-y-2 text-sm font-medium text-foreground/80">
            {[
              "Retail shops",
              "Supermarkets",
              "Pharmacies",
              "Wholesale",
              "Hardware",
              "Restaurants",
              "Multi-branch groups",
            ].map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */

function FeatureGrid({ config }: { config: LandingConfig }) {
  return (
    <section
      id="platform"
      aria-labelledby="landing-features-title"
      className="scroll-mt-20 py-24 sm:py-32"
    >
      <div className="container-site">
        <div className="reveal max-w-2xl">
          <p className="eyebrow">{config.featuresEyebrow}</p>
          <h2
            id="landing-features-title"
            className="headline mt-4 text-3xl text-foreground sm:text-[2.6rem]"
          >
            {config.featuresTitle}
          </h2>
          <p className="mt-5 text-base leading-relaxed text-muted-foreground sm:text-lg">
            {config.featuresIntro}
          </p>
        </div>
        <ul className="mt-14 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {config.features.map(({ icon: Icon, title, body }) => (
            <li
              key={title}
              className="reveal rounded-2xl border border-border bg-card p-7 shadow-soft transition-all duration-300 hover:-translate-y-1 hover:shadow-card"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-background text-primary">
                <Icon className="h-5 w-5" strokeWidth={1.75} />
              </span>
              <h3 className="mt-5 font-display text-lg font-semibold tracking-tight text-foreground">
                {title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{body}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */

function ImageBand({ config }: { config: LandingConfig }) {
  return (
    <section className="bg-paper py-24 sm:py-32">
      <div className="container-site grid items-center gap-14 lg:grid-cols-2 lg:gap-20">
        <div className="reveal relative order-2 lg:order-1">
          <div className="overflow-hidden rounded-3xl shadow-card">
            <img
              src={config.bandImage}
              alt={config.bandAlt}
              width={1200}
              height={800}
              loading="lazy"
              decoding="async"
              className="aspect-[5/4] w-full object-cover"
            />
          </div>
          <div className="absolute -right-3 -top-5 hidden rounded-2xl border border-border bg-card px-5 py-4 shadow-card sm:block">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
              One workspace
            </p>
            <p className="mt-1 font-display text-base font-semibold text-foreground">
              {config.bandCaption}
            </p>
          </div>
        </div>
        <div className="order-1 lg:order-2">
          <div className="reveal">
            <p className="eyebrow">Why BrathaMatu</p>
            <h2 className="headline mt-4 text-3xl text-foreground sm:text-[2.6rem]">
              Counts, sales and stock — reconciled automatically
            </h2>
            <p className="mt-5 text-base leading-relaxed text-muted-foreground sm:text-lg">
              Every count, sale and stock movement lands in the same record, so the numbers at the
              till match the numbers your stock takers verify — and variances are flagged before
              they become losses.
            </p>
          </div>
          <ul className="mt-8 space-y-3">
            {[
              "One catalogue shared by POS, stock-taking and inventory",
              "Variance reports that show exactly where stock moved",
              "Branch-level visibility for multi-location businesses",
            ].map((item) => (
              <li
                key={item}
                className="reveal flex items-start gap-3 text-sm text-foreground sm:text-base"
              >
                <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-primary" strokeWidth={1.75} />
                {item}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */

function Steps({ config }: { config: LandingConfig }) {
  return (
    <section
      id="how-it-works"
      aria-labelledby="landing-steps-title"
      className="scroll-mt-20 py-24 sm:py-32"
    >
      <div className="container-site">
        <div className="reveal max-w-2xl">
          <p className="eyebrow">{config.stepsEyebrow}</p>
          <h2
            id="landing-steps-title"
            className="headline mt-4 text-3xl text-foreground sm:text-[2.6rem]"
          >
            {config.stepsTitle}
          </h2>
          {config.stepsIntro && (
            <p className="mt-5 text-base leading-relaxed text-muted-foreground sm:text-lg">
              {config.stepsIntro}
            </p>
          )}
        </div>
        <ol className="relative mt-16 grid gap-10 md:grid-cols-4 md:gap-6">
          <span
            aria-hidden="true"
            className="absolute left-0 right-0 top-5 hidden h-px bg-border md:block"
          />
          {config.steps.map((step, index) => (
            <li key={step.title} className="reveal relative">
              <span className="relative flex h-10 w-10 items-center justify-center rounded-full border border-border bg-background font-display text-sm font-semibold text-primary shadow-soft">
                {String(index + 1).padStart(2, "0")}
              </span>
              <h3 className="mt-6 font-display text-lg font-semibold tracking-tight text-foreground">
                {step.title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{step.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */

function LinkCards({ config }: { config: LandingConfig }) {
  const links = config.links;
  if (!links) return null;
  return (
    <section className="bg-night py-24 text-night-foreground sm:py-32">
      <div className="night-grid pointer-events-none absolute inset-0" aria-hidden="true" />
      <div className="container-site relative">
        <div className="reveal max-w-2xl">
          <p className="eyebrow text-signal">{links.eyebrow}</p>
          <h2 className="headline mt-4 text-3xl text-night-foreground sm:text-[2.6rem]">
            {links.title}
          </h2>
        </div>
        <div className="mt-12 grid gap-6 md:grid-cols-3">
          {links.items.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="reveal group flex flex-col rounded-2xl border border-night-line bg-night-raised p-7 transition-all duration-300 hover:-translate-y-1 hover:border-signal/50"
            >
              <h3 className="font-display text-lg font-semibold tracking-tight text-night-foreground">
                {item.label}
              </h3>
              <p className="mt-2 flex-1 text-sm leading-relaxed text-night-muted">{item.body}</p>
              <span className="mt-6 inline-flex items-center gap-1.5 text-sm font-medium text-signal">
                Learn more
                <ArrowRight className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-0.5" />
              </span>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */

function FinalCta({ config, hasSession }: { config: LandingConfig; hasSession: boolean }) {
  return (
    <section className="py-24 sm:py-32">
      <div className="container-site">
        <div className="reveal relative overflow-hidden rounded-3xl bg-night px-8 py-16 text-center text-night-foreground sm:px-16">
          <div
            aria-hidden="true"
            className="night-grid pointer-events-none absolute inset-0 opacity-60"
          />
          <div className="relative">
            <h2 className="headline mx-auto max-w-2xl text-3xl text-night-foreground sm:text-[2.6rem]">
              {config.finalTitle}
            </h2>
            <p className="mx-auto mt-5 max-w-xl text-base leading-relaxed text-night-muted sm:text-lg">
              {config.finalBody}
            </p>
            <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
              {hasSession ? (
                <Link to="/app" className={cta({ variant: "signal", size: "lg" })}>
                  Open your workspace <ArrowRight className="h-4 w-4" />
                </Link>
              ) : (
                <Link to="/register" className={cta({ variant: "signal", size: "lg" })}>
                  Create your workspace <ArrowRight className="h-4 w-4" />
                </Link>
              )}
              <Link to="/login" className={cta({ variant: "nightOutline", size: "lg" })}>
                Sign in
              </Link>
            </div>
            <p className="mt-6 text-sm text-night-muted">
              Are you a stock taker?{" "}
              <Link
                to="/workforce/register"
                className="font-medium text-signal underline-offset-4 hover:underline"
              >
                Apply to join the workforce
              </Link>
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Page configurations                                                  */
/* ------------------------------------------------------------------ */

const stocktakingConfig: LandingConfig = {
  eyebrow: "BrathaMatu Stocktake",
  title: "Professional stock counts, without the guesswork",
  description:
    "Request a stock-take, approve the quote and follow every stage — counting, QA review and variance results — from one dashboard. Trained stock takers do the counting; you keep the record.",
  heroImage: stocktakingImage,
  heroAlt: "A stock taker scanning product barcodes along a warehouse aisle",
  chips: ["On-demand counts", "Scheduled stock-takes", "Multi-branch", "QA-reviewed results"],
  secondary: { label: "See POS & inventory", to: "/brathamatu-pos" },
  featuresEyebrow: "Stock-taking services",
  featuresTitle: "Counts your business can rely on",
  featuresIntro:
    "Whether you need a one-off audit before a promotion or a recurring count across every branch, BrathaMatu connects you with verified stock takers and tracks the job end to end.",
  features: [
    {
      icon: ClipboardCheck,
      title: "Request & approve",
      body: "Describe the scope, get a quote and approve it before any counting begins — no surprises on the invoice.",
    },
    {
      icon: Users,
      title: "Trained counters",
      body: "Jobs are assigned to registered stock takers from the BrathaMatu workforce, matched to your products and locations.",
    },
    {
      icon: WifiOff,
      title: "Offline-ready counting",
      body: "Counters download job packages and keep working when connectivity drops — results sync when they are back online.",
    },
    {
      icon: ShieldCheck,
      title: "QA review",
      body: "Counts pass through quality review before results reach you, so discrepancies are caught at source.",
    },
    {
      icon: LineChart,
      title: "Variance reports",
      body: "See exactly where counted stock differs from your records, branch by branch and product by product.",
    },
    {
      icon: CalendarClock,
      title: "Scheduled counts",
      body: "Set weekly, monthly or custom schedules so every location is counted on a rhythm, not on memory.",
    },
  ],
  bandImage: marketplaceImage,
  bandAlt: "A team of stock takers counting products together in a supermarket aisle",
  bandCaption: "Every job follows standard operating procedures",
  stepsEyebrow: "How it works",
  stepsTitle: "From request to verified stock in four steps",
  stepsIntro:
    "No hardware projects or long onboarding — start with what you have and add more as you grow.",
  steps: [
    {
      title: "Create your workspace",
      body: "Register your business and get a dedicated workspace for your team.",
    },
    {
      title: "Describe the count",
      body: "Pick the branch and products, request a stock-take and approve the quote.",
    },
    {
      title: "Counters do the work",
      body: "Assigned stock takers count on-site, offline-capable, following your procedures.",
    },
    {
      title: "Review & act",
      body: "QA-reviewed results land in your dashboard — investigate variances and restock with confidence.",
    },
  ],
  links: {
    eyebrow: "Explore the platform",
    title: "Pair stock counts with the rest of your operation",
    items: [
      {
        label: "BrathaMatu POS",
        body: "Sell at the till while stock-taking keeps your records honest — one workspace for both.",
        to: "/brathamatu-pos",
      },
      {
        label: "POS + stock-taking integration",
        body: "See how physical counts reconcile against POS sales records automatically.",
        to: "/brathamatu-pos/stocktaking-integration",
      },
      {
        label: "Full platform overview",
        body: "Catalogue, inventory, branches, reports and team tools in one place.",
        to: "/",
      },
    ],
  },
  finalTitle: "Ready for your first accurate count?",
  finalBody:
    "Create a free workspace, add your catalogue and request your first stock-take — most businesses are counting within the hour.",
};

const posConfig: LandingConfig = {
  eyebrow: "BrathaMatu POS",
  title: "A till that knows what is on your shelves",
  description:
    "Sell from registered terminals with shift opening, closing and reconciliation. Take cash, M-Pesa, card or mixed payments — every sale updates your stock record instantly.",
  heroImage: posImage,
  heroAlt: "A retail checkout counter with a point-of-sale terminal and barcode scanner",
  chips: ["Barcode scanning", "M-Pesa & card", "Shift management", "Real-time stock"],
  secondary: {
    label: "How stock-taking integrates",
    to: "/brathamatu-pos/stocktaking-integration",
  },
  featuresEyebrow: "Point of sale",
  featuresTitle: "Everything a busy checkout needs",
  featuresIntro:
    "Built for retail, wholesale, pharmacies and restaurants — fast enough for the rush hour, complete enough for month-end.",
  features: [
    {
      icon: Store,
      title: "Fast checkout",
      body: "Barcode-driven selling with held sales, returns and customer accounts built in.",
    },
    {
      icon: Wallet,
      title: "Every payment type",
      body: "Cash, M-Pesa, card and mixed tenders — each receipt records exactly how it was paid.",
    },
    {
      icon: Receipt,
      title: "Shift control",
      body: "Open and close shifts per terminal, reconcile totals and keep cashiers accountable.",
    },
    {
      icon: Barcode,
      title: "Shared catalogue",
      body: "Products, units, SKUs and barcodes live in one catalogue used by POS, stock-taking and inventory.",
    },
    {
      icon: Truck,
      title: "Stock movements",
      body: "Transfers between branches, purchase receiving and stock adjustments stay in the same record.",
    },
    {
      icon: Building2,
      title: "Multi-branch ready",
      body: "Run several locations from one workspace with branch-level sales and stock visibility.",
    },
  ],
  bandImage: inventoryImage,
  bandAlt: "A store manager checking stock levels on a tablet in a well-organised storeroom",
  bandCaption: "Sales and counts share one record",
  stepsEyebrow: "Getting started",
  stepsTitle: "From sign-up to first sale in four steps",
  steps: [
    {
      title: "Create your workspace",
      body: "Register your business and choose POS as your operating mode.",
    },
    {
      title: "Set up catalogue & branches",
      body: "Import products with barcodes and add every location you sell from.",
    },
    {
      title: "Register a terminal",
      body: "Pair each till or tablet, assign cashiers and open your first shift.",
    },
    {
      title: "Start selling",
      body: "Take payments, close shifts and watch stock update in real time.",
    },
  ],
  links: {
    eyebrow: "The bigger picture",
    title: "POS is stronger with stock-taking",
    items: [
      {
        label: "Stock-taking services",
        body: "Request physical counts and let trained counters verify what the till cannot see.",
        to: "/stock-taking",
      },
      {
        label: "POS + stock-taking integration",
        body: "How counts reconcile against POS sales so variances surface automatically.",
        to: "/brathamatu-pos/stocktaking-integration",
      },
      {
        label: "Full platform overview",
        body: "Inventory control, reports, team tools and integrations in one workspace.",
        to: "/",
      },
    ],
  },
  finalTitle: "Ready to modernise your checkout?",
  finalBody:
    "Create a free workspace, add your catalogue and register your first terminal — your team can be selling today.",
};

const integrationConfig: LandingConfig = {
  eyebrow: "POS + Stock-taking",
  title: "Physical counts that reconcile with your till",
  description:
    "BrathaMatu POS records every sale; BrathaMatu stock-taking verifies what is physically on the shelf. Together they turn stock discrepancies into answers, not arguments.",
  heroImage: inventoryImage,
  heroAlt: "A store manager checking stock levels on a tablet beside stocked shelves",
  chips: ["Automatic reconciliation", "One catalogue", "Variance detection", "One workspace"],
  secondary: { label: "Explore BrathaMatu POS", to: "/brathamatu-pos" },
  featuresEyebrow: "How they work together",
  featuresTitle: "Two modules, one source of truth",
  featuresIntro:
    "Choose both modules at registration — or start with one and upgrade later. Either way, counts and sales always land in the same stock record.",
  features: [
    {
      icon: PackageSearch,
      title: "One shared catalogue",
      body: "The products, barcodes and units your POS sells are the same ones stock takers count — no duplicate lists to maintain.",
    },
    {
      icon: LineChart,
      title: "Sales-aware stock levels",
      body: "Every POS sale deducts from inventory, so your counts are compared against what should be there — not last month\u2019s guess.",
    },
    {
      icon: ClipboardCheck,
      title: "Count-to-sale reconciliation",
      body: "After a physical count, BrathaMatu reconciles counted quantities against POS sales and movements to isolate real variances.",
    },
    {
      icon: ShieldCheck,
      title: "Shrinkage detection",
      body: "Recurring variances at a branch or product line surface early, while the evidence is still fresh.",
    },
    {
      icon: CalendarClock,
      title: "Counts on a schedule",
      body: "Schedule stock-takes per branch so high-velocity locations are verified more often than slow movers.",
    },
    {
      icon: Building2,
      title: "Branch-level control",
      body: "Each location gets its own terminals, counters and reports — consolidated or separated as you prefer.",
    },
  ],
  bandImage: heroImage,
  bandAlt: "A stock taker scanning product barcodes along a warehouse aisle",
  bandCaption: "Counts verified against real sales data",
  stepsEyebrow: "The workflow",
  stepsTitle: "How a reconciled count happens",
  steps: [
    {
      title: "Sell as usual",
      body: "POS terminals record every sale and payment against your live stock levels.",
    },
    {
      title: "Request the count",
      body: "Pick the branch and scope, approve the quote and counters are assigned.",
    },
    {
      title: "Counters verify",
      body: "Stock takers count on-site with offline support; QA reviews the results.",
    },
    {
      title: "Variances explained",
      body: "Counted stock is reconciled with POS sales and movements — losses, damages and errors become visible.",
    },
  ],
  links: {
    eyebrow: "The modules",
    title: "Start with one, add the other anytime",
    items: [
      {
        label: "BrathaMatu POS",
        body: "Terminals, payments, shifts and real-time inventory for your checkout.",
        to: "/brathamatu-pos",
      },
      {
        label: "Stock-taking services",
        body: "On-demand and scheduled counts by trained counters, QA-reviewed.",
        to: "/stock-taking",
      },
      {
        label: "Full platform overview",
        body: "Catalogue, inventory, reports and integrations in one workspace.",
        to: "/",
      },
    ],
  },
  finalTitle: "Want counts that match your till?",
  finalBody:
    "Register once and choose both modules — POS keeps selling while stock-taking keeps your records honest.",
};

/* ------------------------------------------------------------------ */

export function StocktakingLandingPage() {
  return <LandingPage config={stocktakingConfig} />;
}

export function PosLandingPage() {
  return <LandingPage config={posConfig} />;
}

export function PosStocktakingIntegrationPage() {
  return <LandingPage config={integrationConfig} />;
}
