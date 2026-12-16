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
