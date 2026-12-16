<!doctype html>
<html lang="en">
<body style="margin:0;background:#f3f4f6;font-family:Arial,sans-serif;color:#111827">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
    <tr><td align="center" style="padding:32px 16px">
      <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border-radius:12px;overflow:hidden">
        <tr><td style="background:#0f766e;padding:20px 28px;color:#ffffff;font-size:20px;font-weight:bold">BrathaMatu</td></tr>
        <tr><td style="padding:28px">
          <h1 style="font-size:20px;margin:0 0 16px">Reset your password</h1>
          <p>Hello {{ $recipientName }},</p>
          <p>We received a request to reset the password for your BrathaMatu account. Click the button below to choose a new password:</p>
          <p style="margin:24px 0">
            <a href="{{ $resetUrl }}" style="display:inline-block;background:#0f766e;color:#ffffff;text-decoration:none;padding:12px 24px;border-radius:8px;font-weight:bold">Reset password</a>
          </p>
          <p style="color:#6b7280;font-size:14px">This link expires in {{ $expiresInMinutes }} minutes and can only be used once. If the button does not work, copy and paste this address into your browser:<br>{{ $resetUrl }}</p>
          <p style="color:#6b7280">If you did not request a password reset, you can ignore this email — your password will not change.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>
