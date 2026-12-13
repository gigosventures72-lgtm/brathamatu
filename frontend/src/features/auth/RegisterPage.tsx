import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { z } from "zod";
import { Alert, Button, Field, Select } from "../../components/ui";
import { IndustryActivitySelector } from "../../components/IndustryActivitySelector";
import { ApiError, api, hasAuthSession, setStoredTenantId } from "../../lib/api/client";
import { lookupPublicReferral, referralDisplayName } from "../../lib/api/referrals";
import { industryTaxonomySchema, userSchema } from "../../lib/api/schemas";
import { useGoogleSignIn } from "../../lib/auth/hooks";
import { publicSiteUrl } from "../../lib/publicSite";
import { AuthLayout, GoogleIcon } from "./LoginPage";
import { ArrowUpRight, Check, ClipboardCheck, Globe, Layers, Loader2, Store } from "lucide-react";

const detailsBaseSchema = z.object({
  business_name: z.string().trim().min(2, "Business name must be at least 2 characters.").max(120),
  display_name: z.string().trim().max(120).optional(),
  primary_activity_slug: z.string().min(1, "Select your primary business activity."),
  additional_activity_slugs: z.array(z.string()),
  module_selection: z.enum(["pos", "stocktaking", "both"]),
  operating_mode: z.enum(["manual", "external", "brathamatu_pos"]),
  country: z.string().length(2, "Use a two-letter country code."),
  county: z.string().trim().max(100).optional(),
  owner_name: z.string().trim().min(2, "Enter the account owner’s full name.").max(120),
  owner_email: z.string().trim().email("Enter a valid email address.").max(255),
  owner_phone: z.string().trim().max(30).optional(),
});

const detailsSchema = detailsBaseSchema
  .extend({
    password: z
      .string()
      .min(8, "Use at least 8 characters.")
      .regex(/[a-z]/, "Include a lowercase letter.")
      .regex(/[A-Z]/, "Include an uppercase letter.")
      .regex(/[0-9]/, "Include a number.")
      .regex(/[^A-Za-z0-9]/, "Include a symbol."),
    password_confirmation: z.string(),
  })
  .refine((value) => value.password === value.password_confirmation, {
    message: "Passwords do not match.",
    path: ["password_confirmation"],
  });

const googleDetailsSchema = detailsBaseSchema.omit({ owner_email: true });

const registrationSchema = detailsSchema.extend({
  slug: z.string().min(2).max(63),
  domain_accepted: z.literal(true),
});

const googleRegistrationSchema = googleDetailsSchema.extend({
  slug: z.string().min(2).max(63),
  domain_accepted: z.literal(true),
});

const domainSuggestionSchema = z.object({
  slug: z.string(),
  subdomain: z.string(),
  url: z.string().optional(),
  available: z.boolean(),
});

const suggestionResponseSchema = z.object({
  suggestion: domainSuggestionSchema.nullable(),
  base_domain: z.string(),
});

const availabilityResponseSchema = z.object({
  available: z.boolean(),
  slug: z.string(),
  generated: z.boolean().nullable().optional(),
});

type FormValues = z.infer<typeof detailsSchema>;
type RegistrationStep = "details" | "domain" | "verification" | "complete";
type SlugStatus = "idle" | "checking" | "available" | "unavailable" | "not-generated" | "error";
type ModuleSelection = FormValues["module_selection"];

const MODULE_OPTIONS: Array<{
  value: ModuleSelection;
  title: string;
  description: string;
  features: string[];
  learnMore: { label: string; path: string };
  icon: typeof ClipboardCheck;
}> = [
  {
    value: "stocktaking",
    title: "Stock-taking only",
    description: "Professional stock counts by verified counters — no till required.",
    features: [
      "Request or schedule stock-takes",
      "Quote approval and job tracking",
      "Variance reports and reconciliation",
    ],
    learnMore: { label: "How stock-taking works", path: "/stock-taking" },
    icon: ClipboardCheck,
  },
  {
    value: "pos",
    title: "Point of sale (POS)",
    description: "Run your till, shifts and stock from one BrathaMatu workspace.",
    features: [
      "POS terminal with barcode scanning",
      "Shifts, cash-up and receipts",
      "Sales that update stock automatically",
    ],
    learnMore: { label: "Explore BrathaMatu POS", path: "/brathamatu-pos" },
    icon: Store,
  },
  {
    value: "both",
    title: "Stock-taking + POS",
    description: "Sell and count with one connected system.",
    features: [
      "Everything in stock-taking",
      "Everything in POS",
      "Till stock-takes between full counts",
    ],
    learnMore: {
      label: "See them working together",
      path: "/brathamatu-pos/stocktaking-integration",
    },
    icon: Layers,
  },
];

const initialValues: FormValues = {
  business_name: "",
  display_name: "",
  primary_activity_slug: "",
  additional_activity_slugs: [],
  module_selection: "stocktaking",
  operating_mode: "manual",
  country: "KE",
  county: "",
  owner_name: "",
  owner_email: "",
  owner_phone: "",
  password: "",
  password_confirmation: "",
};

function normalizeSlugInput(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, 63);
}

function StepIndicator({ current, google }: { current: 1 | 2 | 3; google?: boolean }) {
  const steps = google ? ["Details", "Address", "Done"] : ["Details", "Address", "Verify"];
  return (
    <div className="flex items-center gap-2" aria-label={`Step ${current} of 3`}>
      {steps.map((label, index) => {
        const stepNumber = index + 1;
        const done = stepNumber < current;
        const active = stepNumber === current;
        return (
          <div key={label} className="flex flex-1 items-center gap-2 last:flex-none">
            <span
              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold transition-colors ${
                done
                  ? "bg-ws-gold text-ws-gold-ink"
                  : active
                    ? "bg-ws-gold-soft text-ws-gold ring-1 ring-ws-gold/40"
                    : "bg-ws-sunken text-ws-faint"
              }`}
              aria-current={active ? "step" : undefined}
            >
              {done ? <Check className="h-3.5 w-3.5" /> : stepNumber}
            </span>
            <span className={`text-xs ${active ? "font-medium text-ws-text" : "text-ws-faint"}`}>
              {label}
            </span>
            {index < steps.length - 1 && (
              <span className={`h-px flex-1 ${done ? "bg-ws-gold/50" : "bg-ws-line"}`} />
            )}
          </div>
        );
      })}
    </div>
  );
}

export function RegisterPage() {
  const queryClient = useQueryClient();
  const googleSignIn = useGoogleSignIn("register");
  const [values, setValues] = useState(initialValues);
  const [googleMode, setGoogleMode] = useState(false);
  const [googleEmail, setGoogleEmail] = useState("");
  const googleHandoffChecked = useRef(false);
  const [step, setStep] = useState<RegistrationStep>("details");
  const [selectedCategorySlug, setSelectedCategorySlug] = useState("");
  const [slugInput, setSlugInput] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [slugStatus, setSlugStatus] = useState<SlugStatus>("idle");
  const [registeredAddress, setRegisteredAddress] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [attemptUuid, setAttemptUuid] = useState("");
  const [idempotencyKey] = useState(() => crypto.randomUUID());
  const [verificationExpiry, setVerificationExpiry] = useState("");
  const [resendAvailableAt, setResendAvailableAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [submitting, setSubmitting] = useState(false);
  const [referralCode] = useState(() => {
    if (typeof window === "undefined") return "";
    return new URLSearchParams(window.location.search).get("ref")?.trim() ?? "";
  });

  useEffect(() => {
    if (googleHandoffChecked.current) return;
    if (sessionStorage.getItem("brathamatu.google_register") !== "1" || !hasAuthSession()) return;
    googleHandoffChecked.current = true;
    sessionStorage.removeItem("brathamatu.google_register");

    api
      .get("/me")
      .then((me) => {
        const user = userSchema.parse(me);
        setGoogleEmail(user.email);
        setValues((current) => ({ ...current, owner_name: user.name, owner_email: user.email }));
        setGoogleMode(true);
        queryClient.setQueryData(["me"], user);
      })
      .catch(() => {
        setErrors({
          form: "Your Google session could not be verified. Please try signing in with Google again.",
        });
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const referralQuery = useQuery({
    queryKey: ["public-referral", referralCode],
    queryFn: () => lookupPublicReferral(referralCode),
    enabled: referralCode.length > 0,
    retry: false,
    staleTime: 300_000,
  });
  const referredBy = referralDisplayName(referralQuery.data);

  const taxonomyQuery = useQuery({
    queryKey: ["industry-taxonomy"],
    queryFn: async () => industryTaxonomySchema.parse(await api.get("/public/industry-taxonomy")),
    retry: false,
  });
  const categories = taxonomyQuery.data?.categories ?? [];
  const categoryNames = new Map(categories.map((category) => [category.slug, category.name]));
  const categoryLabels = new Map(
    categories.map((category) => [
      category.slug,
      category.parent_slug
        ? `${categoryNames.get(category.parent_slug)} / ${category.name}`
        : category.name,
    ]),
  );

  const suggestionParams = new URLSearchParams({ business_name: values.business_name });
  if (values.county) suggestionParams.set("location", values.county);

  const suggestionQuery = useQuery({
    queryKey: ["public-domain-suggestion", values.business_name, values.county],
    queryFn: async () =>
      suggestionResponseSchema.parse(
        await api.get(`/public/domains/suggestion?${suggestionParams.toString()}`),
      ),
    enabled: step === "domain" && values.business_name.trim().length >= 2,
    retry: false,
  });

  const autoSlug = suggestionQuery.data?.suggestion?.slug ?? "";

  const resendSeconds = Math.max(0, Math.ceil((resendAvailableAt - now) / 1000));
  const codeExpired = verificationExpiry !== "" && new Date(verificationExpiry).getTime() <= now;

  useEffect(() => {
    if (step === "domain" && autoSlug !== "" && !slugEdited) {
      setSlugInput(autoSlug);
    }
  }, [step, autoSlug, slugEdited]);

  useEffect(() => {
    if (step !== "domain") return;

    const slug = slugInput.trim();
    if (slug.length < 2) {
      setSlugStatus("idle");
      return;
    }
    if (autoSlug !== "" && slug === autoSlug) {
      setSlugStatus("available");
      return;
    }

    let cancelled = false;
    setSlugStatus("checking");
    const timer = window.setTimeout(() => {
      api
        .post("/public/domains/availability", {
          slug,
          business_name: values.business_name,
          ...(values.county ? { location: values.county } : {}),
        })
        .then((result) => {
          if (cancelled) return;
          const availability = availabilityResponseSchema.parse(result);
          if (!availability.available) {
            setSlugStatus("unavailable");
          } else if (availability.generated === false) {
            setSlugStatus("not-generated");
          } else {
            setSlugStatus("available");
          }
        })
        .catch(() => {
          if (!cancelled) setSlugStatus("error");
        });
    }, 450);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [slugInput, step, autoSlug, values.business_name, values.county]);

  useEffect(() => {
    if (step !== "verification") return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [step]);

  function updateValue(
    key:
      | "business_name"
      | "display_name"
      | "country"
      | "county"
      | "owner_name"
      | "owner_email"
      | "owner_phone"
      | "password"
      | "password_confirmation",
  ) {
    return (event: ChangeEvent<HTMLInputElement>) => {
      setValues((current) => ({ ...current, [key]: event.target.value }));
      setErrors((current) => ({ ...current, [key]: "" }));
      if (key === "business_name" || key === "county") {
        setSlugInput("");
        setSlugEdited(false);
        setSlugStatus("idle");
      }
    };
  }

  function updateOperatingMode(event: ChangeEvent<HTMLSelectElement>) {
    const operatingMode = event.target.value;
    if (
      operatingMode !== "manual" &&
      operatingMode !== "external" &&
      operatingMode !== "brathamatu_pos"
    ) {
      return;
    }

    setValues((current) => ({ ...current, operating_mode: operatingMode }));
    setErrors((current) => ({ ...current, operating_mode: "" }));
  }

  function updateModuleSelection(selection: ModuleSelection) {
    setValues((current) => ({
      ...current,
      module_selection: selection,
      operating_mode:
        selection === "stocktaking"
          ? current.operating_mode === "brathamatu_pos"
            ? "manual"
            : current.operating_mode
          : "brathamatu_pos",
    }));
    setErrors((current) => ({ ...current, module_selection: "", operating_mode: "" }));
  }

  function updatePrimaryActivity(event: ChangeEvent<HTMLSelectElement>) {
    const slug = event.target.value;
    setValues((current) => ({
      ...current,
      primary_activity_slug: slug,
      additional_activity_slugs: current.additional_activity_slugs.filter((item) => item !== slug),
    }));
    setErrors((current) => ({ ...current, primary_activity_slug: "" }));
  }

  function updatePrimaryCategory(slug: string) {
    const hasSubcategories = categories.some((category) => category.parent_slug === slug);
    setSelectedCategorySlug(slug);
    setValues((current) => ({
      ...current,
      primary_activity_slug: slug && !hasSubcategories ? slug : "",
      additional_activity_slugs: current.additional_activity_slugs.filter(
        (item) => item !== (slug && !hasSubcategories ? slug : ""),
      ),
    }));
    setErrors((current) => ({ ...current, business_category: "", primary_activity_slug: "" }));
  }

  function applyValidationErrors(error: z.ZodError) {
    const next: Record<string, string> = {};
    for (const issue of error.issues) {
      const field = String(issue.path[0] ?? "form");
      next[field] ??= issue.message;
    }
    setErrors(next);
  }

  function applyApiError(error: unknown) {
    if (!(error instanceof ApiError)) {
      setErrors({ form: "We could not reach the service. Please try again." });
      return;
    }

    const next: Record<string, string> = {};
    for (const [field, messages] of Object.entries(error.details)) {
      if (Array.isArray(messages) && typeof messages[0] === "string") {
        next[field] = messages[0];
      }
    }

    setErrors({ ...next, form: error.message });
  }

  function continueToDomains(event: FormEvent) {
    event.preventDefault();
    if (!selectedCategorySlug) {
      setErrors({ business_category: "Select your business category first." });
      return;
    }
    if (
      categories.some((category) => category.parent_slug === selectedCategorySlug) &&
      !values.primary_activity_slug
    ) {
      setErrors({ primary_activity_slug: "Select a subcategory for this business category." });
      return;
    }
    const parsed = (googleMode ? googleDetailsSchema : detailsSchema).safeParse(values);
    if (!parsed.success) {
      applyValidationErrors(parsed.error);
      return;
    }

    setErrors({});
    setSlugInput("");
    setSlugEdited(false);
    setSlugStatus("idle");
    setStep("domain");
  }

  function handleSlugChange(event: ChangeEvent<HTMLInputElement>) {
    setSlugInput(normalizeSlugInput(event.target.value));
    setSlugEdited(true);
    setErrors((current) => {
      const next = { ...current };
      delete next.slug;
      delete next.form;
      return next;
    });
  }

  async function submitRegistration(event: FormEvent) {
    event.preventDefault();

    if (slugInput.length < 2) {
      setErrors({ slug: "Choose a workspace address to continue." });
      return;
    }
    if (slugStatus !== "available") {
      setErrors({
        form: "Please wait for the address check to finish, or choose a different address.",
      });
      return;
    }

    const parsed = (googleMode ? googleRegistrationSchema : registrationSchema).safeParse({
      ...values,
      slug: slugInput,
      domain_accepted: true,
    });
    if (!parsed.success) {
      applyValidationErrors(parsed.error);
      return;
    }

    setSubmitting(true);
    setErrors({});
    try {
      const { primary_activity_slug, additional_activity_slugs, ...registration } = parsed.data;
      const primaryActivity = taxonomyQuery.data?.categories.find(
        (category) => category.slug === primary_activity_slug,
      );

      if (googleMode) {
        const googlePayload = { ...(registration as Record<string, unknown>) };
        delete googlePayload.owner_name;
        const result = await api.post<{
          completed: boolean;
          tenant_uuid: string;
          slug: string;
          url: string;
        }>("/workspace-registrations", {
          ...googlePayload,
          ...(referralCode ? { referral_code: referralCode } : {}),
          industry: primaryActivity?.name,
          activity_category_slugs: [primary_activity_slug, ...additional_activity_slugs],
        });
        setStoredTenantId(result.tenant_uuid);
        void queryClient.invalidateQueries({ queryKey: ["me"] });
        void queryClient.invalidateQueries({ queryKey: ["tenants"] });
        setRegisteredAddress(result.url);
        setStep("complete");
        return;
      }

      const result = await api.postWithHeaders<{
        attempt_uuid: string;
        slug?: string;
        subdomain?: string;
        url?: string;
        expires_at?: string | null;
        completed?: boolean;
      }>(
        "/public/registration",
        {
          ...registration,
          ...(referralCode ? { referral_code: referralCode } : {}),
          industry: primaryActivity?.name,
          activity_category_slugs: [primary_activity_slug, ...additional_activity_slugs],
        },
        { "Idempotency-Key": idempotencyKey },
      );
      setAttemptUuid(result.attempt_uuid);
      setVerificationExpiry(result.expires_at ?? "");
      setResendAvailableAt(Date.now() + 60_000);
      setRegisteredAddress(
        result.url ??
          (result.slug
            ? `${window.location.origin}/${result.slug}`
            : result.subdomain
              ? `https://${result.subdomain}`
              : ""),
      );
      setStep(result.completed ? "complete" : "verification");
    } catch (error) {
      if (error instanceof ApiError && error.code === "DOMAIN_CONFLICT") {
        setSlugEdited(false);
        const refreshed = await suggestionQuery.refetch();
        const nextSlug = refreshed.data?.suggestion?.slug;
        if (nextSlug) {
          setSlugInput(nextSlug);
          setSlugStatus("available");
        }
        setErrors({
          form: "That address was just taken, so we found you another available one. Please review it and continue.",
        });
        return;
      }
      applyApiError(error);
    } finally {
      setSubmitting(false);
    }
  }

  async function verifyEmail(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const code = String(formData.get("verification_code") ?? "").trim();
    if (!/^\d{6}$/.test(code)) {
      setErrors({ code: "Enter the six-digit code sent to your email." });
      return;
    }

    setSubmitting(true);
    setErrors({});
    try {
      const verified = await api.post<{ url?: string }>("/public/registration/verify", {
        attempt_uuid: attemptUuid,
        code,
      });
      if (verified.url) {
        setRegisteredAddress(verified.url);
      }
      setStep("complete");
    } catch (error) {
      applyApiError(error);
    } finally {
      setSubmitting(false);
    }
  }

  async function resendCode() {
    setSubmitting(true);
    setErrors({});
    try {
      const result = await api.post<{ expires_at?: string | null }>(
        "/public/registration/resend-code",
        {
          attempt_uuid: attemptUuid,
        },
      );
      setVerificationExpiry(result.expires_at ?? "");
      setResendAvailableAt(Date.now() + 60_000);
    } catch (error) {
      applyApiError(error);
    } finally {
      setSubmitting(false);
    }
  }

  if (step === "verification") {
    return (
      <AuthLayout
        title="Verify your email"
        subtitle="One last step to create your business workspace"
        wide
      >
        <StepIndicator current={3} />
        <form onSubmit={verifyEmail} className="mt-6 space-y-4" noValidate>
          {errors.form && <Alert kind="error">{errors.form}</Alert>}
          <p className="text-sm text-ws-muted">
            We sent a six-digit verification code to{" "}
            <strong className="text-ws-text">{values.owner_email}</strong>. The code is single-use
            and is not shown in this page.
          </p>
          {verificationExpiry && (
            <p className={`text-sm ${codeExpired ? "text-ws-danger" : "text-ws-faint"}`}>
              {codeExpired
                ? "This code has expired. Request a new code to continue."
                : `Code expires at ${new Date(verificationExpiry).toLocaleTimeString()}.`}
            </p>
          )}
          <Field
            label="Verification code"
            name="verification_code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            pattern="[0-9]{6}"
            required
            error={errors.code}
            onChange={(event) => {
              event.target.value = event.target.value.replace(/\D/g, "").slice(0, 6);
              setErrors((current) => ({ ...current, code: "" }));
            }}
          />
          <Button type="submit" loading={submitting} className="w-full">
            Verify and create workspace
          </Button>
          <Button
            type="button"
            variant="secondary"
            className="w-full"
            loading={submitting}
            disabled={resendSeconds > 0}
            onClick={resendCode}
          >
            {resendSeconds > 0 ? `Resend code in ${resendSeconds}s` : "Resend verification code"}
          </Button>
        </form>
      </AuthLayout>
    );
  }

  if (step === "complete") {
    return (
      <AuthLayout
        title="Your workspace is ready"
        subtitle="Your workspace address has been created"
        wide
      >
        <div className="space-y-4">
          <Alert kind="success">
            {googleMode
              ? `Workspace created for ${values.display_name || values.business_name}.`
              : `Email verified and workspace created for ${values.display_name || values.business_name}.`}
          </Alert>
          <div className="rounded-xl border border-ws-line bg-ws-sunken p-4">
            <p className="text-xs text-ws-muted">Your BrathaMatu workspace address</p>
            <p className="mt-1.5 flex items-center gap-2 break-all font-mono text-sm font-semibold text-ws-text">
              <Globe className="h-4 w-4 shrink-0 text-ws-gold" />
              {registeredAddress || "—"}
            </p>
          </div>
          <p className="text-sm text-ws-muted">
            {googleMode
              ? "You are signed in with Google. Open your workspace to finish onboarding."
              : "Sign in with the email and password you created. If your workspace address is not reachable yet, use the main sign-in page until it is activated."}
          </p>
          {googleMode ? (
            <Link
              to="/app"
              className="inline-flex w-full justify-center rounded-full bg-ws-gold px-4 py-2 text-sm font-medium text-ws-gold-ink transition-all hover:brightness-105"
            >
              Open your workspace
            </Link>
          ) : (
            <Link
              to="/login"
              className="inline-flex w-full justify-center rounded-full bg-ws-gold px-4 py-2 text-sm font-medium text-ws-gold-ink transition-all hover:brightness-105"
            >
              Go to sign in
            </Link>
          )}
        </div>
      </AuthLayout>
    );
  }

  if (step === "domain") {
    const registrable = slugInput.length >= 2 && slugStatus === "available";
    const fullAddress =
      slugInput.length >= 2 && typeof window !== "undefined"
        ? `${window.location.origin}/${slugInput}`
        : "";

    return (
      <AuthLayout
        title="Choose your workspace address"
        subtitle="This is the link your team will use to sign in"
        wide
      >
        <StepIndicator current={2} google={googleMode} />
        <form onSubmit={submitRegistration} className="mt-6 space-y-5" noValidate>
          {errors.form && <Alert kind="error">{errors.form}</Alert>}
          {errors.slug && <Alert kind="error">{errors.slug}</Alert>}

          {suggestionQuery.isPending && (
            <div className="flex items-center gap-2 rounded-xl border border-ws-line bg-ws-sunken px-4 py-3 text-sm text-ws-muted">
              <Loader2 className="h-4 w-4 animate-spin text-ws-gold" />
              Finding an available address for {values.business_name}…
            </div>
          )}
          {suggestionQuery.isError && (
            <Alert kind="warning">
              We could not load a suggested address. You can still enter one below — it will be
              checked automatically.
            </Alert>
          )}
          {suggestionQuery.isSuccess && suggestionQuery.data.suggestion === null && (
            <Alert kind="warning">
              We could not find an available address automatically. Please choose a different one
              below.
            </Alert>
          )}

          <div className="space-y-2">
            <label htmlFor="workspace-slug" className="block text-sm font-medium text-ws-text">
              Workspace address
            </label>
            <div
              className={`flex items-stretch overflow-hidden rounded-xl border bg-ws-sunken transition-colors focus-within:border-ws-gold/60 focus-within:ring-2 focus-within:ring-ws-gold/25 ${
                slugStatus === "unavailable" || slugStatus === "not-generated"
                  ? "border-ws-danger/60"
                  : slugStatus === "available"
                    ? "border-ws-success/50"
                    : "border-ws-line-strong"
              }`}
            >
              <input
                id="workspace-slug"
                name="workspace_slug"
                type="text"
                value={slugInput}
                onChange={handleSlugChange}
                placeholder="yourbusiness"
                autoComplete="off"
                spellCheck={false}
                aria-invalid={
                  slugStatus === "unavailable" || slugStatus === "not-generated" ? true : undefined
                }
                className="min-w-0 flex-1 bg-transparent px-4 py-3 text-sm text-ws-text placeholder:text-ws-faint focus:outline-none"
              />
              <span className="flex items-center border-l border-ws-line bg-ws-raised px-3 text-sm text-ws-muted">
                /
              </span>
            </div>

            <div className="flex min-h-5 items-center gap-1.5 text-xs" aria-live="polite">
              {slugStatus === "checking" && (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-ws-muted" />
                  <span className="text-ws-muted">Checking availability…</span>
                </>
              )}
              {slugStatus === "available" && (
                <>
                  <Check className="h-3.5 w-3.5 text-ws-success" />
                  <span className="text-ws-success">Available</span>
                </>
              )}
              {slugStatus === "unavailable" && (
                <span className="text-ws-danger">This address is already taken.</span>
              )}
              {slugStatus === "not-generated" && (
                <span className="text-ws-danger">
                  Addresses must be based on your business name.
                </span>
              )}
              {slugStatus === "error" && (
                <span className="text-ws-muted">
                  We could not check that address — you can still continue.
                </span>
              )}
              {slugStatus === "idle" && slugInput.length < 2 && (
                <span className="text-ws-faint">Letters and numbers only.</span>
              )}
            </div>
          </div>

          {fullAddress && (
            <div className="flex items-center gap-3 rounded-xl border border-ws-line bg-ws-sunken px-4 py-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-ws-gold-soft">
                <Globe className="h-4.5 w-4.5 text-ws-gold" />
              </div>
              <div className="min-w-0">
                <p className="text-xs text-ws-muted">Your workspace URL</p>
                <p className="truncate font-mono text-sm font-medium text-ws-text">{fullAddress}</p>
              </div>
            </div>
          )}

          <p className="text-xs leading-relaxed text-ws-faint">
            We suggest an address from your business name and check that it is available. You can
            edit it, but it must stay based on your business name.
          </p>

          <div className="flex gap-3">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setStep("details");
                setErrors({});
              }}
              className="flex-1"
            >
              Back
            </Button>
            <Button type="submit" loading={submitting} disabled={!registrable} className="flex-1">
              Reserve address &amp; continue
            </Button>
          </div>
        </form>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Create a business workspace"
      subtitle="Register your business and we will suggest a workspace address for you"
      wide
    >
      <StepIndicator current={1} google={googleMode} />
      <form onSubmit={continueToDomains} className="mt-6 space-y-4" noValidate>
        {errors.form && <Alert kind="error">{errors.form}</Alert>}
        {referredBy && (
          <Alert kind="info">
            You&apos;ve been referred by <span className="font-medium">{referredBy}</span> — welcome
            aboard!
          </Alert>
        )}
        {taxonomyQuery.isError && (
          <Alert kind="error">
            {taxonomyQuery.error instanceof ApiError
              ? taxonomyQuery.error.message
              : "Could not load the industry list. Please try again."}
          </Alert>
        )}

        {!googleMode && (
          <>
            <Button
              type="button"
              variant="secondary"
              loading={googleSignIn.isPending}
              onClick={() => googleSignIn.mutate()}
              className="h-11 w-full"
            >
              <GoogleIcon className="mr-2 h-4 w-4" />
              Continue with Google
            </Button>
            {googleSignIn.isError && (
              <p role="alert" className="text-center text-xs text-ws-danger">
                Google sign-up is unavailable right now. Use the form below or try again later.
              </p>
            )}
            <div className="flex items-center gap-3 py-1" aria-hidden="true">
              <span className="h-px flex-1 bg-ws-line" />
              <span className="text-[11px] uppercase tracking-[0.16em] text-ws-faint">or</span>
              <span className="h-px flex-1 bg-ws-line" />
            </div>
          </>
        )}

        {googleMode && (
          <div className="flex items-center gap-3 rounded-xl border border-ws-line bg-ws-sunken px-4 py-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-ws-gold-soft">
              <GoogleIcon className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="text-xs text-ws-muted">Continuing with Google</p>
              <p className="truncate text-sm font-medium text-ws-text">{googleEmail}</p>
            </div>
          </div>
        )}

        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ws-faint">
          Business details
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Business name"
            name="business_name"
            required
            autoComplete="organization"
            value={values.business_name}
            error={errors.business_name}
            onChange={updateValue("business_name")}
          />
          <Field
            label="Display name (optional)"
            name="display_name"
            autoComplete="organization"
            value={values.display_name}
            error={errors.display_name}
            onChange={updateValue("display_name")}
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <IndustryActivitySelector
            categories={categories}
            categorySlug={selectedCategorySlug}
            activitySlug={values.primary_activity_slug}
            categoryError={errors.business_category}
            activityError={errors.primary_activity_slug}
            disabled={taxonomyQuery.isPending || taxonomyQuery.isError}
            onCategoryChange={updatePrimaryCategory}
            onActivityChange={updatePrimaryActivity}
          />
        </div>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-ws-muted">
            Additional business activities (optional)
          </legend>
          <div className="grid max-h-40 gap-x-4 gap-y-2 overflow-y-auto rounded-xl border border-ws-line bg-ws-sunken p-3 sm:grid-cols-2">
            {categories
              .filter((category) => category.slug !== values.primary_activity_slug)
              .map((category) => (
                <label
                  key={category.slug}
                  className="flex items-center gap-2 text-sm text-ws-muted"
                >
                  <input
                    type="checkbox"
                    checked={values.additional_activity_slugs.includes(category.slug)}
                    onChange={(event) =>
                      setValues((current) => ({
                        ...current,
                        additional_activity_slugs: event.target.checked
                          ? [...current.additional_activity_slugs, category.slug]
                          : current.additional_activity_slugs.filter(
                              (slug) => slug !== category.slug,
                            ),
                      }))
                    }
                    className="h-4 w-4 rounded border-ws-line-strong text-ws-gold focus:ring-ws-gold/25"
                  />
                  {categoryLabels.get(category.slug)}
                </label>
              ))}
          </div>
        </fieldset>
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-ws-muted">
            What does your business need?
          </legend>
          <p className="text-xs text-ws-faint">
            Choose the modules to start with — you can add the other one later from settings.
          </p>
          <div className="grid gap-3 sm:grid-cols-3">
            {MODULE_OPTIONS.map((option) => {
              const selected = values.module_selection === option.value;
              const OptionIcon = option.icon;
              return (
                <label
                  key={option.value}
                  className={`relative flex cursor-pointer flex-col gap-2 rounded-2xl border p-4 transition-colors ${
                    selected
                      ? "border-ws-gold/60 bg-ws-gold-soft/40 ring-1 ring-ws-gold/40"
                      : "border-ws-line bg-ws-sunken hover:border-ws-line-strong"
                  }`}
                >
                  <input
                    type="radio"
                    name="module_selection"
                    value={option.value}
                    checked={selected}
                    onChange={() => updateModuleSelection(option.value)}
                    className="sr-only"
                    aria-label={option.title}
                  />
                  <span className="flex items-center gap-2">
                    <OptionIcon className="h-4 w-4 shrink-0 text-ws-gold" aria-hidden="true" />
                    <span className="text-sm font-semibold text-ws-text">{option.title}</span>
                    {selected && (
                      <Check className="ml-auto h-4 w-4 shrink-0 text-ws-gold" aria-hidden="true" />
                    )}
                  </span>
                  <span className="text-xs leading-relaxed text-ws-muted">
                    {option.description}
                  </span>
                  <ul className="space-y-1 text-xs text-ws-faint">
                    {option.features.map((feature) => (
                      <li key={feature} className="flex gap-1.5">
                        <Check
                          className="mt-0.5 h-3 w-3 shrink-0 text-ws-gold/70"
                          aria-hidden="true"
                        />
                        {feature}
                      </li>
                    ))}
                  </ul>
                  <a
                    href={publicSiteUrl(option.learnMore.path)}
                    target="_blank"
                    rel="noreferrer"
                    onClick={(event) => event.stopPropagation()}
                    className="mt-auto inline-flex items-center gap-1 pt-1 text-xs font-medium text-ws-gold underline-offset-4 hover:underline"
                  >
                    {option.learnMore.label}
                    <ArrowUpRight className="h-3 w-3" aria-hidden="true" />
                  </a>
                </label>
              );
            })}
          </div>
          {errors.module_selection && (
            <p role="alert" className="text-xs text-ws-danger">
              {errors.module_selection}
            </p>
          )}
        </fieldset>
        {values.module_selection === "stocktaking" ? (
          <Select
            label="Operating mode"
            name="operating_mode"
            value={values.operating_mode}
            error={errors.operating_mode}
            hint="This describes the sales and inventory system you run today. You can upgrade to BrathaMatu POS later from settings."
            onChange={updateOperatingMode}
          >
            <option value="manual">Manual / spreadsheets</option>
            <option value="external">External POS or ERP</option>
          </Select>
        ) : (
          <div className="rounded-xl border border-ws-line bg-ws-sunken px-4 py-3 text-sm text-ws-muted">
            Operating mode is set to{" "}
            <span className="font-medium text-ws-text">BrathaMatu POS</span> because you selected
            POS — the till, shifts and stock workspace unlock on day one.
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field
            label="Country code"
            name="country"
            autoComplete="country"
            maxLength={2}
            value={values.country}
            error={errors.country}
            onChange={updateValue("country")}
          />
          <Field
            label="County / location"
            name="county"
            autoComplete="address-level1"
            value={values.county}
            error={errors.county}
            onChange={updateValue("county")}
          />
        </div>

        <p className="pt-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-ws-faint">
          Account owner
        </p>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Owner’s full name"
            name="owner_name"
            required
            autoComplete="name"
            value={values.owner_name}
            error={errors.owner_name}
            onChange={updateValue("owner_name")}
          />
          <Field
            label="Owner’s phone (optional)"
            name="owner_phone"
            type="tel"
            autoComplete="tel"
            value={values.owner_phone}
            error={errors.owner_phone}
            onChange={updateValue("owner_phone")}
          />
        </div>
        {googleMode ? (
          <p className="rounded-xl border border-ws-line bg-ws-sunken px-4 py-3 text-sm text-ws-muted">
            Your account uses the verified Google email{" "}
            <strong className="text-ws-text">{googleEmail}</strong>. No password is needed.
          </p>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Owner’s email"
              name="owner_email"
              required
              type="email"
              autoComplete="email"
              value={values.owner_email}
              error={errors.owner_email}
              onChange={updateValue("owner_email")}
            />
            <Field
              label="Password"
              name="password"
              required
              type="password"
              autoComplete="new-password"
              hint="At least 8 characters, including upper- and lowercase letters, a number and a symbol."
              value={values.password}
              error={errors.password}
              onChange={updateValue("password")}
            />
          </div>
        )}
        {!googleMode && (
          <Field
            label="Confirm password"
            name="password_confirmation"
            required
            type="password"
            autoComplete="new-password"
            value={values.password_confirmation}
            error={errors.password_confirmation}
            onChange={updateValue("password_confirmation")}
          />
        )}
        <Button type="submit" className="w-full">
          Continue
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-ws-muted">
        Applying as a stock taker?{" "}
        <Link to="/workforce/register" className="font-medium text-ws-gold hover:underline">
          Join the workforce
        </Link>
      </p>
      <p className="mt-2 text-center text-sm text-ws-muted">
        Want to earn by referring businesses?{" "}
        <Link to="/agent/register" className="font-medium text-ws-gold hover:underline">
          Become an agent
        </Link>
      </p>
      <p className="mt-2 text-center text-sm text-ws-muted">
        Already registered?{" "}
        <Link to="/login" className="font-medium text-ws-gold hover:underline">
          Sign in
        </Link>
      </p>
    </AuthLayout>
  );
}
