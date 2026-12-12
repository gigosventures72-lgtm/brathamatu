import { useQueryClient } from "@tanstack/react-query";
import { Link, useRouterState } from "@tanstack/react-router";
import { Check, ClipboardCheck, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { OnboardingProgress } from "../lib/api/schemas";
import { useTenantOnboarding, useUpdateTenantOnboarding } from "../lib/auth/hooks";

type OnboardingStep = OnboardingProgress["steps"][number];

// Steps that belong to a specific module get a chip so tenants can see which
// part of their workspace each step configures.
const POS_STEP_IDS = new Set(["operations", "pos-first-sale"]);
const STOCKTAKE_STEP_IDS = new Set(["stocktake-readiness"]);

/**
 * Setup guide as a popup. A floating bubble stays available on every workspace
 * page while setup is unfinished; the popup itself auto-opens once the tenant
 * has addressed ~6/7 of the steps that apply to their active modules, then
 * again each time another step is completed past that point. It is only
 * rendered for members allowed to manage the tenant.
 */
export function SetupAssistant({ tenantId }: { tenantId: string }) {
  const progress = useTenantOnboarding(tenantId);
  const update = useUpdateTenantOnboarding(tenantId);
  const queryClient = useQueryClient();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const seenKey = `brathamatu.setup-popup.seen:${tenantId}`;
  const [open, setOpen] = useState(false);
  const [seenAddressed, setSeenAddressed] = useState<number | null>(null);

  useEffect(() => {
    const stored = Number(localStorage.getItem(seenKey));
    setSeenAddressed(Number.isFinite(stored) ? stored : null);
  }, [seenKey]);

  // Steps are completed on their own pages; refresh progress on every
  // navigation so the assistant reflects the latest state on return.
  useEffect(() => {
    void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "onboarding"] });
  }, [pathname, tenantId, queryClient]);

  const data = progress.data;
  const steps = data?.steps ?? [];
  // Only surface steps for modules the tenant actually has — a POS-only
  // workspace should never be nudged toward stock-taking steps it cannot use.
  const stepApplies = (step: OnboardingStep) => {
    if (STOCKTAKE_STEP_IDS.has(step.id) && data?.stocktaking_enabled === false) return false;
    if (POS_STEP_IDS.has(step.id) && data?.pos_enabled === false) return false;
    return true;
  };
  const applicableSteps = steps.filter(stepApplies);
  const pendingSteps = applicableSteps
    .filter((step) => step.status === "pending")
    .sort((a, b) => Number(b.required) - Number(a.required));
  const pendingRequired = pendingSteps.filter((step) => step.required);
  const apiRecommended = data?.recommended_step ?? null;
  const recommended =
    apiRecommended && stepApplies(apiRecommended) ? apiRecommended : (pendingSteps[0] ?? null);
  const addressed = applicableSteps.filter(
    (step) => step.status === "completed" || step.status === "skipped",
  ).length;
  const allRequiredDone = data ? data.readiness_blockers.length === 0 : false;
  const canFinish = allRequiredDone && !data?.finished_at;

  // The popup only matters while there is something left to do: pending
  // required steps keep it alive even after finished_at — that is the
  // post-upgrade case where a new module adds new required steps.
  const shouldShow =
    Boolean(data) &&
    applicableSteps.length > 0 &&
    pendingSteps.length > 0 &&
    (pendingRequired.length > 0 || !data?.finished_at);

  // Auto-open once the tenant is ~6/7 of the way through the applicable
  // steps, and again whenever another step is finished past that point.
  const nearComplete = applicableSteps.length > 0 && addressed * 7 >= applicableSteps.length * 6;
  const popupDue = nearComplete && (seenAddressed === null || addressed > seenAddressed);

  useEffect(() => {
    if (shouldShow && popupDue) setOpen(true);
  }, [shouldShow, popupDue]);

  if (!shouldShow) return null;

  function closePopup() {
    setOpen(false);
    setSeenAddressed(addressed);
    localStorage.setItem(seenKey, String(addressed));
  }

  function openStep(step: OnboardingStep) {
    update.mutate(
      { step: step.id, action: "continue" },
      { onSuccess: () => window.location.assign(step.href) },
    );
  }

  function skipStep(step: OnboardingStep) {
    update.mutate({ step: step.id, action: "skip" });
  }

  function finishSetup() {
    update.mutate({ step: "final-review", action: "finish" }, { onError: () => undefined });
  }

  function moduleLabel(step: OnboardingStep): string | null {
    if (POS_STEP_IDS.has(step.id) && data?.pos_enabled) return "POS";
    if (STOCKTAKE_STEP_IDS.has(step.id) && data?.stocktaking_enabled) return "Stock-taking";
    return null;
  }

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={`Setup guide — ${pendingSteps.length} step${pendingSteps.length === 1 ? "" : "s"} remaining`}
          className="fixed bottom-4 right-4 z-40 flex h-12 w-12 items-center justify-center rounded-full border border-ws-gold/40 bg-ws-gold text-ws-gold-ink shadow-ws-pop transition-transform hover:scale-105"
        >
          <ClipboardCheck className="h-5 w-5" />
          <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-ws-text px-1 text-[10px] font-bold text-ws-bg">
            {pendingSteps.length}
          </span>
        </button>
      )}

      {open && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-ws-bg/60 p-4 backdrop-blur-sm sm:items-center"
          role="dialog"
          aria-modal="true"
          aria-label="Setup guide"
          onClick={closePopup}
        >
          <div
            className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-ws-line-strong bg-ws-surface shadow-ws-pop"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center gap-3 border-b border-ws-line bg-ws-gold-soft/60 px-4 py-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ws-gold text-ws-gold-ink">
                <ClipboardCheck className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-ws-text">Finish your setup</p>
                <p className="text-[11px] text-ws-muted">
                  {addressed} of {applicableSteps.length} steps addressed · {pendingRequired.length}{" "}
                  required remaining
                </p>
              </div>
              <button
                type="button"
                onClick={closePopup}
                aria-label="Close setup guide"
                className="flex h-8 w-8 items-center justify-center rounded-full text-ws-muted hover:bg-ws-raised hover:text-ws-text"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="h-1 bg-ws-raised">
              <div
                className="h-full bg-ws-gold transition-all"
                style={{
                  width: `${applicableSteps.length ? (addressed / applicableSteps.length) * 100 : 0}%`,
                }}
              />
            </div>

            <div className="overflow-y-auto p-4">
              {nearComplete && !canFinish && (
                <div className="mb-3 rounded-xl border border-ws-gold/40 bg-ws-gold-soft p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ws-gold">
                    Almost there
                  </p>
                  <p className="mt-1 text-sm font-medium text-ws-text">
                    You are nearly done — finish the remaining steps to activate your workspace.
                  </p>
                </div>
              )}
              {canFinish && (
                <div className="mb-3 rounded-xl border border-ws-gold/40 bg-ws-gold-soft p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ws-gold">
                    Final step
                  </p>
                  <p className="mt-1 text-sm font-medium text-ws-text">
                    All required steps are complete — finish setup to activate your workspace.
                  </p>
                  <button
                    type="button"
                    disabled={update.isPending}
                    onClick={finishSetup}
                    className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-ws-gold px-3.5 py-1.5 text-xs font-semibold text-ws-gold-ink hover:brightness-105 disabled:opacity-60"
                  >
                    Finish setup
                  </button>
                </div>
              )}
              {recommended && (
                <div className="mb-3 rounded-xl border border-ws-gold/30 bg-ws-gold-soft/50 p-3">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-ws-gold">
                    Next step{recommended.required ? " · required" : ""}
                  </p>
                  <p className="mt-1 flex items-center gap-2 text-sm font-medium text-ws-text">
                    {recommended.title}
                    {moduleLabel(recommended) && (
                      <span className="rounded-full border border-ws-gold/30 px-2 py-0.5 text-[10px] font-medium text-ws-gold">
                        {moduleLabel(recommended)}
                      </span>
                    )}
                  </p>
                  <button
                    type="button"
                    disabled={update.isPending}
                    onClick={() => openStep(recommended)}
                    className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-ws-gold px-3.5 py-1.5 text-xs font-semibold text-ws-gold-ink hover:brightness-105 disabled:opacity-60"
                  >
                    {recommended.status === "pending" ? "Continue setup" : "Review step"}
                  </button>
                </div>
              )}

              <ol className="space-y-1.5">
                {pendingSteps.map((step, index) => (
                  <li
                    key={step.id}
                    className="flex items-center gap-2.5 rounded-xl border border-ws-line bg-ws-sunken/50 px-3 py-2"
                  >
                    <span
                      className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold ${
                        step.required
                          ? "bg-ws-gold-soft text-ws-gold"
                          : "bg-ws-raised text-ws-faint"
                      }`}
                    >
                      {step.required ? <Check className="h-3 w-3" /> : index + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1.5 truncate text-[13px] font-medium text-ws-text">
                        {step.title}
                        {moduleLabel(step) && (
                          <span className="shrink-0 rounded-full border border-ws-line-strong px-1.5 py-px text-[9px] font-medium text-ws-faint">
                            {moduleLabel(step)}
                          </span>
                        )}
                      </p>
                      <p className="text-[10px] text-ws-faint">
                        {step.required ? "Required for your modules" : "Optional"}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={update.isPending}
                      onClick={() => openStep(step)}
                      className="shrink-0 rounded-full border border-ws-line-strong px-2.5 py-1 text-[11px] font-medium text-ws-muted hover:border-ws-info/40 hover:text-ws-text disabled:opacity-60"
                    >
                      Go
                    </button>
                    {!step.required && (
                      <button
                        type="button"
                        disabled={update.isPending}
                        onClick={() => skipStep(step)}
                        aria-label={`Skip ${step.title}`}
                        className="shrink-0 rounded-full px-1.5 py-1 text-[11px] text-ws-faint hover:text-ws-muted disabled:opacity-60"
                      >
                        Skip
                      </button>
                    )}
                  </li>
                ))}
              </ol>

              {update.isError && (
                <p className="mt-2 text-xs text-ws-danger">
                  Setup progress could not be saved. Please try again.
                </p>
              )}
            </div>

            <div className="border-t border-ws-line px-4 py-2.5">
              <Link
                to="/business/onboarding"
                onClick={closePopup}
                className="text-xs font-medium text-ws-gold underline-offset-4 hover:underline"
              >
                Open full setup guide
              </Link>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
