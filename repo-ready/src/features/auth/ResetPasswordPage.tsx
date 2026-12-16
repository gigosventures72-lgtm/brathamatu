import { Link, useRouter } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { Alert, Button, Field } from "../../components/ui";
import { ApiError } from "../../lib/api/client";
import { useResetPassword } from "../../lib/auth/hooks";
import { passwordPolicyError } from "../../lib/auth/passwordPolicy";
import { AuthLayout } from "./LoginPage";

export function ResetPasswordPage({ token, email }: { token: string; email: string }) {
  const router = useRouter();
  const resetPassword = useResetPassword();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  const linkInvalid = !token || !email;

  function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    const policyError = passwordPolicyError(password);
    if (policyError) {
      setError(policyError);
      return;
    }
    if (password !== confirmation) {
      setError("The password confirmation does not match.");
      return;
    }

    resetPassword.mutate(
      { email, token, password, password_confirmation: confirmation },
      {
        onSuccess: () => setDone(true),
        onError: (err) =>
          setError(
            err instanceof ApiError
              ? err.message
              : "Could not reset your password. Request a new reset link and try again.",
          ),
      },
    );
  }

  if (linkInvalid) {
    return (
      <AuthLayout
        title="Invalid reset link"
        subtitle="This password reset link is missing its token or email"
      >
        <Alert kind="warning">
          The link you followed is incomplete. Request a fresh reset link from the sign-in page.
        </Alert>
        <p className="mt-5 text-center text-sm text-gray-500">
          <Link to="/forgot-password" className="font-medium text-brand-700 hover:underline">
            Request a new reset link
          </Link>
        </p>
      </AuthLayout>
    );
  }

  if (done) {
    return (
      <AuthLayout title="Password updated" subtitle="Your new password is ready to use">
        <Alert kind="success">
          Your password has been reset. You can now sign in with your new password.
        </Alert>
        <Button className="mt-5 w-full" onClick={() => router.navigate({ to: "/login" })}>
          Continue to sign in
        </Button>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Choose a new password" subtitle={`Resetting the password for ${email}`}>
      {error && <Alert kind="error">{error}</Alert>}
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field
          label="New password"
          name="password"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          hint="Use at least 8 characters with upper and lower case letters, a number and a symbol."
        />
        <Field
          label="Confirm new password"
          name="password_confirmation"
          type="password"
          autoComplete="new-password"
          value={confirmation}
          onChange={(event) => setConfirmation(event.target.value)}
        />
        <Button type="submit" loading={resetPassword.isPending} className="w-full">
          Reset password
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
