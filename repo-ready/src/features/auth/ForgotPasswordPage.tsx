import { Link } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { Alert, Button, Field } from "../../components/ui";
import { ApiError } from "../../lib/api/client";
import { useForgotPassword } from "../../lib/auth/hooks";
import { AuthLayout } from "./LoginPage";

export function ForgotPasswordPage() {
  const forgotPassword = useForgotPassword();
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    forgotPassword.mutate(
      { email: email.trim() },
      {
        onSuccess: () => setSent(true),
        onError: (err) =>
          setError(err instanceof ApiError ? err.message : "Could not send the reset email."),
      },
    );
  }

  if (sent) {
    return (
      <AuthLayout
        title="Check your email"
        subtitle="If an account exists for that address, a reset link is on its way"
      >
        <Alert kind="success">
          We sent a password reset link to <strong>{email.trim()}</strong>. The link expires in 60
          minutes. Check your spam folder if it does not arrive.
        </Alert>
        <p className="mt-5 text-center text-sm text-gray-500">
          <Link to="/login" className="font-medium text-brand-700 hover:underline">
            ← Back to sign in
          </Link>
        </p>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Reset your password" subtitle="Recover access to your BrathaMatu account">
      {error && <Alert kind="error">{error}</Alert>}
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field
          label="Email address"
          name="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          hint="Enter the email address you use to sign in."
        />
        <Button type="submit" loading={forgotPassword.isPending} className="w-full">
          Send reset link
        </Button>
      </form>
      <p className="mt-5 text-center text-sm text-gray-500">
        <Link to="/login" className="font-medium text-brand-700 hover:underline">
          ← Back to sign in
        </Link>
      </p>
    </AuthLayout>
  );
}
