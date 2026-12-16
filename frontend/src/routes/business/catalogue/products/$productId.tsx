import { createFileRoute } from "@tanstack/react-router";
import { requireAuth } from "@/app/routeGuards";
import { AppShell } from "@/components/AppShell";
import { RequireNotPosCashier, RequireTenant } from "@/components/Guards";
import { ProductDetailPage } from "@/features/catalogue/ProductDetailPage";

// Client-only: guards and pages read the stored session from the browser.
export const Route = createFileRoute("/business/catalogue/products/$productId")({
  ssr: false,
  beforeLoad: requireAuth,
  validateSearch: (search: Record<string, unknown>) => ({
    edit: search.edit === "1" || search.edit === "true" ? true : undefined,
  }),
  component: function ProductDetailRoute() {
    const { edit } = Route.useSearch();
    return (
      <AppShell>
        <RequireTenant>
          <RequireNotPosCashier>
            <ProductDetailPage autoEdit={edit === true} />
          </RequireNotPosCashier>
        </RequireTenant>
      </AppShell>
    );
  },
});
