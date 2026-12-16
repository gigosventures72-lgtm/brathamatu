import { useState } from "react";
import { Alert, Badge, Button, Card, Field } from "../../components/ui";
import { ApiError } from "../../lib/api/client";
import { useMfaConfirm, useMfaDisable, useMfaEnroll } from "../../lib/auth/hooks";
import type { User } from "../../lib/api/schemas";

export function MfaSettings({ user }: { user: User }) {
  const enroll = useMfaEnroll();
  const confirm = useMfaConfirm();
  const disable = useMfaDisable();

  const [enrolment, setEnrolment] = useState<{ secret: string; otpauth_url: string } | null>(
    null,
  );
  const [confirmCode, setConfirmCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [disablePassword, setDisablePassword] = useState("");
  const [disableCode, setDisableCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  function fail(err: unknown) {
    setError(err instanceof ApiError ? err.message : "Something went wrong. Please try again.");
  }

  function startEnrolment() {
    setError(null);
    enroll.mutate(undefined, {
      onSuccess: (data) => {
        setEnrolment(data);
        setConfirmCode("");
        setRecoveryCodes(null);
      },
      onError: fail,
    });
  }

  function submitConfirm() {
    setError(null);
    confirm.mutate(confirmCode.trim(), {
      onSuccess: (data) => {
        setRecoveryCodes(data.recovery_codes);
        setEnrolment(null);
        setConfirmCode("");
      },
      onError: fail,
    });
  }

  function submitDisable() {
    setError(null);
    disable.mutate(
      { password: disablePassword, code: disableCode.trim() },
      {
        onSuccess: () => {
          setDisablePassword("");
          setDisableCode("");
        },
        onError: fail,
      },
    );
  }

  return (
    <Card title="Two-factor authentication">
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <p className="text-sm text-gray-500">
            Require a code from an authenticator app (or a recovery code) in addition to your
            password when signing in.
          </p>
          <Badge tone={user.mfa_enabled ? "green" : "gray"}>
            {user.mfa_enabled ? "Enabled" : "Disabled"}
          </Badge>
        </div>

        {error && <Alert kind="error">{error}</Alert>}

        {recoveryCodes && (
          <Alert kind="info">
            <p className="font-medium">Save these recovery codes now — they are shown only once.</p>
            <ul className="mt-2 grid grid-cols-2 gap-1 font-mono text-xs">
              {recoveryCodes.map((code) => (
                <li key={code}>{code}</li>
              ))}
            </ul>
            <Button
              variant="secondary"
              className="mt-3"
              onClick={() => {
                void navigator.clipboard?.writeText(recoveryCodes.join("\n"));
              }}
            >
              Copy codes
            </Button>
          </Alert>
        )}

        {!user.mfa_enabled && !enrolment && (
          <Button variant="secondary" onClick={startEnrolment} loading={enroll.isPending}>
            Enable two-factor authentication
          </Button>
        )}

        {enrolment && (
          <div className="space-y-4 rounded-xl border border-gray-200 p-4">
            <ol className="list-decimal space-y-1 pl-5 text-sm text-gray-600">
              <li>
                Add this key to your authenticator app (Google Authenticator, Authy, 1Password…):
              </li>
            </ol>
            <code className="block break-all rounded-lg bg-gray-100 px-3 py-2 font-mono text-xs">
              {enrolment.secret}
            </code>
            <p className="text-xs text-gray-500">
              On a mobile device you can also open the provisioning URI below in your
              authenticator app:
            </p>
            <code className="block break-all rounded-lg bg-gray-50 px-3 py-2 font-mono text-[10px] text-gray-500">
              {enrolment.otpauth_url}
            </code>
            <Field
              label="Enter the 6-digit code to confirm"
              name="mfa_confirm_code"
              required
              value={confirmCode}
              onChange={(e) => setConfirmCode(e.target.value)}
            />
            <div className="flex gap-2">
              <Button onClick={submitConfirm} loading={confirm.isPending}>
                Confirm and enable
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setEnrolment(null);
                  setConfirmCode("");
                }}
              >
                Cancel
              </Button>
            </div>
          </div>
        )}

        {user.mfa_enabled && !enrolment && (
          <div className="space-y-3 rounded-xl border border-gray-200 p-4">
            <p className="text-sm text-gray-600">
              To disable two-factor authentication, confirm your password and current code.
            </p>
            <Field
              label="Password"
              name="mfa_disable_password"
              type="password"
              required
              value={disablePassword}
              onChange={(e) => setDisablePassword(e.target.value)}
            />
            <Field
              label="Authentication or recovery code"
              name="mfa_disable_code"
              required
              value={disableCode}
              onChange={(e) => setDisableCode(e.target.value)}
            />
            <Button
              variant="secondary"
              onClick={submitDisable}
              loading={disable.isPending}
              disabled={!disablePassword || !disableCode.trim()}
            >
              Disable two-factor authentication
            </Button>
          </div>
        )}
      </div>
    </Card>
  );
}
