export const TENANT_STOCKTAKE_VIEW_PERMISSIONS = [
  "stocktake.request.create",
  "stocktake.quote.view",
  "stocktake.results.review",
  "finance.invoice.view",
  "report.view",
];

const PORTAL_ONLY_PERMISSIONS = new Set([
  "portal.customer.access",
  "portal.supplier.access",
  "support.request",
]);

/**
 * Portal customers/suppliers hold only portal permissions inside their tenant.
 * Anyone with additional staff permissions keeps the regular workspace.
 */
export function isPortalOnlyUser(user: {
  portal_type?: string | null;
  permissions?: string[];
}): boolean {
  if (!user.portal_type) return false;
  const permissions = user.permissions ?? [];
  return permissions.every((permission) => PORTAL_ONLY_PERMISSIONS.has(permission));
}
