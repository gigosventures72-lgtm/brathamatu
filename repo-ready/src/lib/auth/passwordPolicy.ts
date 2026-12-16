// Mirrors Laravel's Password::min(8)->letters()->numbers()->mixedCase()->symbols()
// rule used by password reset, initial-password change and business registration.
export function passwordPolicyError(password: string): string | null {
  if (password.length < 8) return "Use at least 8 characters.";
  if (!/[a-z]/.test(password)) return "Include a lowercase letter.";
  if (!/[A-Z]/.test(password)) return "Include an uppercase letter.";
  if (!/[0-9]/.test(password)) return "Include a number.";
  if (!/[^A-Za-z0-9]/.test(password)) return "Include a symbol.";
  return null;
}
