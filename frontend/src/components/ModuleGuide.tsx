import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouterState } from "@tanstack/react-router";
import { CircleHelp, Lightbulb } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";
import { api } from "../lib/api/client";
import { industryTaxonomySchema } from "../lib/api/schemas";
import { useCurrentUser, useTenantActivities } from "../lib/auth/hooks";
import { findModuleGuide, tipAllowed } from "../lib/guides/moduleGuides";

/**
 * Contextual help for the module the user is currently operating in.
 * Tips are filtered by the user's permissions and the tenant's industry
 * categories (matched through the taxonomy parent chain, so subcategory
 * tenants get their family's tips too).
 */
export function ModuleGuide() {
  const [open, setOpen] = useState(false);
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const { data: user } = useCurrentUser();
  const tenantId = user?.current_tenant?.id ?? null;
  const permissions = user?.permissions ?? [];

  const taxonomyQuery = useQuery({
    queryKey: ["industry-taxonomy"],
    queryFn: async () => industryTaxonomySchema.parse(await api.get("/public/industry-taxonomy")),
    enabled: open,
    retry: false,
    staleTime: 10 * 60 * 1000,
  });
  const activitiesQuery = useTenantActivities(tenantId, open);

  const guide = useMemo(() => findModuleGuide(pathname), [pathname]);

  const categoryKeys = useMemo(() => {
    const categories = taxonomyQuery.data?.categories ?? [];
    const bySlug = new Map(categories.map((category) => [category.slug, category]));
    const keys = new Set<string>();
    for (const activity of activitiesQuery.data ?? []) {
      let slug = activity.category?.slug ?? null;
      const seen = new Set<string>();
      while (slug && !seen.has(slug)) {
        seen.add(slug);
        keys.add(slug);
        slug = bySlug.get(slug)?.parent_slug ?? null;
      }
    }
    return keys;
  }, [activitiesQuery.data, taxonomyQuery.data]);

  const tips = useMemo(
    () => guide.tips.filter((tip) => tipAllowed(tip, permissions, categoryKeys)),
    [guide, permissions, categoryKeys],
  );

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={`Guide for ${guide.title}`}
        title={`Guide — ${guide.title}`}
        className="flex h-8 w-8 items-center justify-center rounded-full text-ws-muted transition hover:bg-ws-raised hover:text-ws-text"
      >
        <CircleHelp className="h-4 w-4" />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Lightbulb className="h-5 w-5 text-ws-gold" aria-hidden="true" />
              {guide.title}
            </DialogTitle>
            <DialogDescription>{guide.summary}</DialogDescription>
          </DialogHeader>
          {tips.length === 0 ? (
            <p className="text-sm text-ws-muted">
              No specific tips for this module yet — the{" "}
              <a href="/support" className="font-medium text-ws-info underline-offset-4 hover:underline">
                support page
              </a>{" "}
              has the full guides and contact options.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {tips.map((tip) => (
                <li
                  key={tip.text}
                  className="flex items-start gap-2.5 rounded-xl border border-ws-line bg-ws-sunken/50 px-3 py-2.5 text-sm leading-relaxed text-ws-text"
                >
                  <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-ws-gold" aria-hidden="true" />
                  <span>{tip.text}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-ws-faint">
            Tips are matched to your role and your business category. Something missing?{" "}
            <a href="/support" className="font-medium text-ws-info underline-offset-4 hover:underline">
              Ask support
            </a>
            .
          </p>
        </DialogContent>
      </Dialog>
    </>
  );
}
