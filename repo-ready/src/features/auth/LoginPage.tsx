import { Link, useRouter } from "@tanstack/react-router";
import { Eye, EyeOff, ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import warehouseImage from "../../assets/auth/warehouse-dusk.webp";
import { Alert, Button, Field } from "../../components/ui";
import { ApiError, setStoredTenantId } from "../../lib/api/client";
import { loginInputSchema } from "../../lib/api/schemas";
import {
  useGoogleExchange,
  useGoogleSignIn,
  useLogin,
  useMfaChallenge,
} from "../../lib/auth/hooks";
import { isPortalOnlyUser } from "../../lib/auth/permissions";
import { publicSiteUrl } from "../../lib/publicSite";
import { clearWorkspaceContext, getWorkspaceContext } from "../../lib/tenant-path";

interface SignedInUser {
  must_change_password?: boolean;
  portal_type?: "customer" | "supplier" | null;
  permissions?: string[];
  current_tenant?: { id: string } | null;
  tenants?: Array<{ id: string }>;
}

function isSafeInternalPath(path: string | null | undefined): path is string {
  return !!path && path.startsWith("/") && !path.startsWith("//") && !path.includes("\\");
}

export function LoginPage() {
  const router = useRouter();
  const login = useLogin();
  const googleSignIn = useGoogleSignIn();
  const googleExchange = useGoogleExchange();
  const exchangeStarted = useRef(false);
  const [values, setValues] = useState({ email: "", password: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [showPassword, setShowPassword] = useState(false);
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState("");
  const [mfaError, setMfaError] = useState<string | null>(null);
  const mfaChallenge = useMfaChallenge();
  const [workspace] = useState(() => getWorkspaceContext());
  const [workspaceDenied, setWorkspaceDenied] = useState<string | null>(null);

  function finishSignIn(user: SignedInUser) {
    // Tenant URL entry (/{slug}): the visitor expects this workspace, so only
    // members may land inside it. Everyone else gets a clear denial and keeps
    // their own tenant selection untouched.
    if (workspace) {
      const isMember =
        user.current_tenant?.id === workspace.tenant_uuid ||
        (user.tenants ?? []).some((tenant) => tenant.id === workspace.tenant_uuid);
      if (!isMember) {
        setWorkspaceDenied(workspace.name);
        return;
      }
      setStoredTenantId(workspace.tenant_uuid);
      const workspacePath = workspace.path;
      clearWorkspaceContext();
      if (user.must_change_password) {
        router.navigate({ to: "/change-initial-password" });
        return;
      }
      if (isPortalOnlyUser(user)) {
        router.navigate({ to: "/portal" });
        return;
      }
      const redirect = new URLSearchParams(window.location.search).get("redirect");
      if (isSafeInternalPath(redirect)) {
        window.location.assign(redirect);
        return;
      }
      if (isSafeInternalPath(workspacePath)) {
        window.location.assign(workspacePath);
        return;
      }
      router.navigate({ to: "/app" });
      return;
    }
    if (user.must_change_password) {
      router.navigate({ to: "/change-initial-password" });
      return;
    }
    if (isPortalOnlyUser(user)) {
      router.navigate({ to: "/portal" });
      return;
    }
    const redirect = new URLSearchParams(window.location.search).get("redirect");
    if (isSafeInternalPath(redirect)) {
      window.location.assign(redirect);
      return;
    }
    router.navigate({ to: "/app" });
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const exchange = params.get("google_exchange");
    const googleState = params.get("google");
    const reason = params.get("reason");
    const intent = params.get("google_intent");

    if (googleState === "error") {
      setErrors({
        form:
          reason === "account_not_found"
            ? "No BrathaMatu account uses that Google email. Create a business account first, then sign in with Google."
            : "Google sign-in was cancelled or could not be completed.",
      });
    }

    if (exchange && !exchangeStarted.current) {
      exchangeStarted.current = true;
      googleExchange.mutate(exchange, {
        onSuccess: (user) => {
          if (intent === "register") {
            sessionStorage.setItem("brathamatu.google_register", "1");
            router.navigate({ to: "/register" });
            return;
          }
          finishSignIn(user);
        },
        onError: (error) => {
          setErrors({
            form:
              error instanceof ApiError
                ? error.message
                : "Google sign-in could not be completed. Please try again.",
          });
        },
      });
    }

    if (exchange || googleState) {
      params.delete("google_exchange");
      params.delete("google");
      params.delete("reason");
      params.delete("google_intent");
      const query = params.toString();
      window.history.replaceState({}, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
    }
  }, []);

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = loginInputSchema.safeParse(values);
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "form");
        fieldErrors[key] ??= issue.message;
      }
      setErrors(fieldErrors);
      return;
    }
    setErrors({});
    login.mutate(parsed.data, {
      onSuccess: (result) => {
        if (result.mfaRequired) {
          setMfaToken(result.mfaToken);
          setMfaCode("");
          setMfaError(null);
          return;
        }
        finishSignIn(result.user);
      },
      onError: (error) => {
        if (error instanceof ApiError) {
          const fieldErrors: Record<string, string> = {};
          for (const [field, messages] of Object.entries(error.details)) {
            fieldErrors[field] = messages[0];
          }
          setErrors({ ...fieldErrors, form: error.message });
        } else {
          setErrors({ form: "Unexpected error. Please try again." });
        }
      },
    });
  }

  function onMfaSubmit(event: FormEvent) {
    event.preventDefault();
    if (!mfaToken) return;
    setMfaError(null);
    const desktopDevice =
      typeof window !== "undefined" && window.brathamatuDesktop?.isDesktop
        ? window.brathamatuDesktop.device.getInfo()
        : undefined;
    mfaChallenge.mutate(
      {
        mfa_token: mfaToken,
        code: mfaCode.trim(),
        device_name: desktopDevice ? "desktop" : "web",
        ...(desktopDevice ? { desktop_device: desktopDevice } : {}),
      },
      {
        onSuccess: (user) => finishSignIn(user),
        onError: (error) => {
          setMfaError(
            error instanceof ApiError
              ? error.message
              : "Verification failed. Please try again.",
          );
        },
      },
    );
  }

  if (mfaToken) {
    return (
      <AuthLayout title="Two-factor verification" subtitle="Enter the code from your authenticator app">
        <form onSubmit={onMfaSubmit} className="space-y-5" noValidate>
          {mfaError && <Alert kind="error">{mfaError}</Alert>}
          <Field
            label="Authentication code"
            name="mfa_code"
            required
            type="text"
            inputMode="text"
            autoComplete="one-time-code"
            placeholder="123456 or recovery code"
            value={mfaCode}
            onChange={(e) => setMfaCode(e.target.value)}
          />
          <p className="text-xs text-ws-muted">
            You can also enter one of your saved recovery codes.
          </p>
          <Button type="submit" loading={mfaChallenge.isPending} className="h-11 w-full">
            Verify and sign in
          </Button>
          <Button
            type="button"
            variant="secondary"
            className="h-11 w-full"
            onClick={() => {
              setMfaToken(null);
              setMfaCode("");
              setMfaError(null);
            }}
          >
            Back to sign in
          </Button>
        </form>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Welcome back" subtitle="Sign in to your BrathaMatu workspace">
      {workspace && !workspaceDenied && (
        <div className="mb-5">
          <Alert kind="info">
            You opened the {workspace.name} workspace link. Sign in with an account that belongs to{" "}
            {workspace.name} to continue there.
          </Alert>
        </div>
      )}
      {workspaceDenied && (
        <div className="mb-5 space-y-3">
          <Alert kind="error">
            This account does not have access to {workspaceDenied}. Sign in with an account that
            belongs to that workspace — or open one of your own businesses instead.
          </Alert>
          <Button
            type="button"
            variant="secondary"
            className="h-11 w-full"
            onClick={() => {
              clearWorkspaceContext();
              router.navigate({ to: "/app" });
            }}
          >
            Open my workspace instead
          </Button>
        </div>
      )}
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        {errors.form && !errors.email && !errors.password && (
          <Alert kind="error">{errors.form}</Alert>
        )}
        <Field
          label="Email"
          name="email"
          required
          type="email"
          autoComplete="email"
          placeholder="you@business.co.ke"
          value={values.email}
          error={errors.email}
          onChange={(e) => setValues((v) => ({ ...v, email: e.target.value }))}
        />
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label
              htmlFor="password"
              className="ws-required block text-[13px] font-medium text-ws-muted"
            >
              Password
            </label>
            <Link
              to="/forgot-password"
              className="text-xs font-medium text-ws-gold hover:underline"
            >
              Forgot your password?
            </Link>
          </div>
          <div className="relative">
            <input
              id="password"
              name="password"
              required
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              placeholder="••••••••"
              value={values.password}
              aria-invalid={errors.password ? true : undefined}
              aria-describedby={errors.password ? "password-error" : undefined}
              onChange={(e) => setValues((v) => ({ ...v, password: e.target.value }))}
              className={`block w-full rounded-xl border bg-ws-sunken py-2.5 pl-3.5 pr-11 text-sm text-ws-text shadow-[inset_0_1px_2px_oklch(0.2_0.02_168/0.06)] placeholder:text-ws-faint hover:border-ws-line-strong focus:border-ws-info/60 focus:outline-none focus:ring-2 focus:ring-ws-gold/25 ${
                errors.password ? "border-ws-danger/70" : "border-ws-line-strong"
              }`}
            />
            <button
              type="button"
              onClick={() => setShowPassword((value) => !value)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              aria-pressed={showPassword}
              className="absolute inset-y-0 right-0 flex w-11 items-center justify-center rounded-r-xl text-ws-faint hover:text-ws-text"
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          {errors.password && (
            <p id="password-error" role="alert" className="text-xs text-ws-danger">
              {errors.password}
            </p>
          )}
        </div>
        <Button type="submit" loading={login.isPending} className="h-11 w-full">
          Sign in
        </Button>
        <div className="flex items-center gap-3 py-1" aria-hidden="true">
          <span className="h-px flex-1 bg-ws-line" />
          <span className="text-[11px] uppercase tracking-[0.16em] text-ws-faint">or</span>
          <span className="h-px flex-1 bg-ws-line" />
        </div>
        <Button
          type="button"
          variant="secondary"
          loading={googleSignIn.isPending || googleExchange.isPending}
          onClick={() => googleSignIn.mutate()}
          className="h-11 w-full"
        >
          <GoogleIcon className="mr-2 h-4 w-4" />
          Continue with Google
        </Button>
        {googleSignIn.isError && (
          <p role="alert" className="text-center text-xs text-ws-danger">
            Google sign-in is unavailable right now. Use your password or try again later.
          </p>
        )}
      </form>
      <div className="mt-7 space-y-2.5 border-t border-ws-line pt-6 text-center text-sm text-ws-muted">
        <p>
          New business?{" "}
          <Link to="/register" className="font-medium text-ws-gold hover:underline">
            Create a business account
          </Link>
        </p>
        <p>
          Want to work as a stock taker?{" "}
          <Link to="/workforce/register" className="font-medium text-ws-gold hover:underline">
            Apply to join the workforce
          </Link>
        </p>
        <p className="pt-1">
          <a
            href={publicSiteUrl()}
            target="_blank"
            rel="noreferrer"
            className="text-xs text-ws-faint hover:text-ws-text"
          >
            Visit the public BrathaMatu website →
          </a>
        </p>
      </div>
    </AuthLayout>
  );
}

export function AuthLayout({
  title,
  subtitle,
  children,
  wide = false,
}: {
  title: string;
  subtitle: string;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="ws grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      <aside className="ws-chrome relative hidden overflow-hidden lg:block" aria-hidden="true">
        <img
          src={warehouseImage}
          alt=""
          width={1400}
          height={933}
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-ws-bg via-ws-bg/55 to-ws-bg/20" />
        <div className="absolute inset-0 bg-gradient-to-r from-transparent via-transparent to-ws-bg/80" />
        <div className="relative flex h-full flex-col justify-between p-12">
          <div className="flex items-center gap-3">
            <span className="relative flex h-10 w-10 items-center justify-center overflow-hidden rounded-xl bg-ws-bg/60 shadow-[inset_0_0_0_1px_color-mix(in_oklch,var(--ws-gold)_40%,transparent)] backdrop-blur">
              <span className="absolute inset-x-2.5 top-2.5 h-[3px] rounded-full bg-ws-gold" />
              <span className="absolute inset-x-2.5 top-[17px] h-[3px] rounded-full bg-ws-gold/70" />
              <span className="absolute left-2.5 top-[24px] h-[3px] w-3 rounded-full bg-ws-gold/45" />
            </span>
            <span className="font-display text-lg font-semibold tracking-tight text-ws-text">
              BrathaMatu
            </span>
          </div>
          <div className="rise max-w-lg">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-ws-gold">
              Stock-taking · POS · Inventory
            </p>
            <p className="mt-4 font-display text-[2.6rem] font-semibold leading-[1.05] tracking-tight text-ws-text">
              Every branch, every shelf, counted with confidence.
            </p>
            <p className="mt-4 text-base leading-relaxed text-ws-muted">
              Professional stock-taking, point of sale and inventory control in one workspace for
              your whole team.
            </p>
            <div className="mt-8 flex items-center gap-3 rounded-2xl border border-ws-line-strong bg-ws-bg/50 px-4 py-3 backdrop-blur-md">
              <ShieldCheck className="h-5 w-5 shrink-0 text-ws-gold" />
              <p className="text-sm text-ws-muted">
                Access is limited to the roles and permissions your organisation assigns.
              </p>
            </div>
          </div>
        </div>
      </aside>

      <main className="relative flex items-center justify-center overflow-hidden px-5 py-12 sm:px-10">
        <span
          aria-hidden
          className="pointer-events-none absolute -right-32 -top-32 h-96 w-96 rounded-full bg-ws-gold/10 blur-3xl"
        />
        <div className={`relative w-full ${wide ? "max-w-2xl" : "max-w-[420px]"}`}>
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <span className="relative flex h-9 w-9 items-center justify-center overflow-hidden rounded-xl bg-ws-gold-soft shadow-[inset_0_0_0_1px_color-mix(in_oklch,var(--ws-gold)_35%,transparent)]">
              <span className="absolute inset-x-2 top-2 h-[3px] rounded-full bg-ws-gold" />
              <span className="absolute inset-x-2 top-[15px] h-[3px] rounded-full bg-ws-gold/70" />
              <span className="absolute left-2 top-[22px] h-[3px] w-3 rounded-full bg-ws-gold/45" />
            </span>
            <span className="font-display text-lg font-semibold text-ws-text">BrathaMatu</span>
          </div>
          <h1 className="font-display text-[1.9rem] font-semibold tracking-tight text-ws-text">
            {title}
          </h1>
          <p className="mt-1.5 text-sm text-ws-muted">{subtitle}</p>
          <div className="ws-card mt-8 p-6 sm:p-7">{children}</div>
          <p className="mt-6 text-center text-xs text-ws-faint">
            BrathaMatu · Nairobi, Kenya · All amounts in KES
          </p>
        </div>
      </main>
    </div>
  );
}

export function GoogleIcon({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09C6.22 6.86 8.87 4.75 12 4.75z"
      />
    </svg>
  );
}
