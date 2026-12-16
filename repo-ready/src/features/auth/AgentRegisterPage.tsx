import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useRouter } from "@tanstack/react-router";
import { z } from "zod";
import { Alert, Button, Field } from "../../components/ui";
import {
  ApiError,
  api,
  assertAuthStorageAvailable,
  setSessionHint,
  setStoredTenantId,
  setStoredToken,
  setStoredUserId,
} from "../../lib/api/client";
import { authResponseSchema } from "../../lib/api/schemas";
import { AuthLayout } from "./LoginPage";

const signupSchema = z
  .object({
    name: z.string().trim().min(2, "Enter your full name.").max(120),
    email: z.string().trim().email("Enter a valid email address.").max(255),
    phone: z.string().trim().max(32).optional(),
    password: z
      .string()
      .min(8, "Use at least 8 characters.")
      .regex(/[a-zA-Z]/, "Include a letter.")
      .regex(/[0-9]/, "Include a number."),
    password_confirmation: z.string(),
  })
  .refine((value) => value.password === value.password_confirmation, {
    message: "Passwords do not match.",
    path: ["password_confirmation"],
  });

type FormValues = z.infer<typeof signupSchema>;

export function AgentRegisterPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [values, setValues] = useState<FormValues>({
    name: "",
    email: "",
    phone: "",
    password: "",
    password_confirmation: "",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  function update(field: keyof FormValues) {
    return (event: { target: { value: string } }) =>
      setValues((current) => ({ ...current, [field]: event.target.value }));
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const parsed = signupSchema.safeParse(values);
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
    setSubmitting(true);
    try {
      assertAuthStorageAvailable();
      const payload = { ...parsed.data };
      if (!payload.phone) delete (payload as Record<string, unknown>).phone;
      const result = authResponseSchema.parse(await api.post("/agent/register", payload));
      if (result.token) {
        setStoredToken(result.token);
        setSessionHint(false);
      } else {
        setStoredToken(null);
        setSessionHint(true);
      }
      setStoredUserId(result.user.id);
      setStoredTenantId(result.user.current_tenant?.id ?? result.user.tenants[0]?.id ?? null);
      queryClient.clear();
      queryClient.setQueryData(["me"], result.user);
      await router.navigate({ to: "/agent" });
    } catch (error) {
      if (error instanceof ApiError) {
        const fieldErrors: Record<string, string> = {};
        for (const [field, messages] of Object.entries(error.details)) {
          fieldErrors[field] = messages[0];
        }
        if (Object.keys(fieldErrors).length === 0) {
          setErrors({ form: error.message });
        } else {
          setErrors(fieldErrors);
        }
      } else {
        setErrors({ form: "Registration failed. Please try again." });
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout
      title="Become a BrathaMatu agent"
      subtitle="Refer businesses, earn commissions, and track your earnings from your agent dashboard"
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {errors.form && <Alert kind="error">{errors.form}</Alert>}
        <Alert kind="info">
          Agent accounts are reviewed by our team before your referral link becomes active. You can
          sign in straight away and check your dashboard status.
        </Alert>

        <Field
          label="Full name"
          name="name"
          required
          autoComplete="name"
          value={values.name}
          error={errors.name}
          onChange={update("name")}
        />
        <Field
          label="Email"
          name="email"
          required
          type="email"
          autoComplete="email"
          value={values.email}
          error={errors.email}
          onChange={update("email")}
        />
        <Field
          label="Phone (optional)"
          name="phone"
          type="tel"
          autoComplete="tel"
          value={values.phone}
          error={errors.phone}
          onChange={update("phone")}
        />
        <Field
          label="Password"
          name="password"
          required
          type="password"
          autoComplete="new-password"
          value={values.password}
          error={errors.password}
          onChange={update("password")}
        />
        <Field
          label="Confirm password"
          name="password_confirmation"
          required
          type="password"
          autoComplete="new-password"
          value={values.password_confirmation}
          error={errors.password_confirmation}
          onChange={update("password_confirmation")}
        />

        <Button type="submit" loading={submitting} className="h-11 w-full">
          Create agent account
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-ws-muted">
        Registering a business instead?{" "}
        <Link to="/register" className="font-medium text-ws-gold hover:underline">
          Create a workspace
        </Link>
      </p>
      <p className="mt-2 text-center text-sm text-ws-muted">
        Already an agent?{" "}
        <Link to="/login" className="font-medium text-ws-gold hover:underline">
          Sign in
        </Link>
      </p>
    </AuthLayout>
  );
}
