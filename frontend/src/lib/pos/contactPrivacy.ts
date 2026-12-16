type SessionUser = {
  permissions?: string[];
} | null | undefined;

const ELEVATED_PERMISSIONS = [
  "pos.manage",
  "report.view",
  "report.export",
  "tenant.update",
  "tenant.users.manage",
];

/**
 * Cashiers see masked contact numbers (first 4 + last 3 characters) so customer
 * phone numbers and M-Pesa lines stay private. Anyone who can sell but holds
 * no elevated POS, reporting or tenant-admin permission is treated as a
 * cashier — this also covers custom sell-only roles.
 */
export function isPosCashier(user: SessionUser): boolean {
  if (!user) return false;
  const permissions = user.permissions ?? [];
  if (!permissions.includes("pos.sales.create")) return false;
  return !permissions.some((permission) => ELEVATED_PERMISSIONS.includes(permission));
}

export function maskPhoneNumber(value: string | null | undefined): string {
  if (value === null || value === undefined) return "";
  const trimmed = value.trim();
  if (trimmed.length <= 7) return trimmed;
  return `${trimmed.slice(0, 4)}•••${trimmed.slice(-3)}`;
}

/**
 * Mask an email for cashier eyes: keep the first two characters of the local
 * part and the full domain (e.g. `jo•••@gmail.com`). Non-email values fall
 * back to the phone-style mask.
 */
export function maskEmail(value: string | null | undefined): string {
  if (value === null || value === undefined) return "";
  const trimmed = value.trim();
  const at = trimmed.indexOf("@");
  if (at <= 0) {
    return trimmed.length <= 7 ? trimmed : `${trimmed.slice(0, 4)}•••`;
  }
  const local = trimmed.slice(0, at);
  const domain = trimmed.slice(at + 1);
  const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visible}•••@${domain}`;
}
