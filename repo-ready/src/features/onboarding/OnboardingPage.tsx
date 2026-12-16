import { useQuery } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import { useState, type ChangeEvent, type FormEvent } from "react";
import { Alert, Button, Field, PageHeader, Select } from "../../components/ui";
import { IndustryActivitySelector } from "../../components/IndustryActivitySelector";
import { ApiError, api } from "../../lib/api/client";
import { industryTaxonomySchema } from "../../lib/api/schemas";
import { useCreateTenant, useCurrentUser } from "../../lib/auth/hooks";
import { CollapsibleForm } from "../../components/ui";

type ModuleSelection = "pos" | "stocktaking" | "both";

type OnboardingValues = {
  name: string;
  industry: string;
  business_type: string;
  primary_activity_slug: string;
  additional_activity_slugs: string[];
  module_selection: ModuleSelection;
  operating_mode: string;
  timezone: string;
};

export function OnboardingPage() {
  const router = useRouter();
  const { data: user } = useCurrentUser();
  const createTenant = useCreateTenant();
  const [selectedCategorySlug, setSelectedCategorySlug] = useState("");
  const [values, setValues] = useState<OnboardingValues>({
    name: "",
    industry: "",
    business_type: "",
    primary_activity_slug: "",
    additional_activity_slugs: [] as string[],
    module_selection: "stocktaking",
    operating_mode: "manual",
    timezone: "Africa/Nairobi",
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const taxonomyQuery = useQuery({
    queryKey: ["industry-taxonomy"],
    queryFn: async () => industryTaxonomySchema.parse(await api.get("/public/industry-taxonomy")),
    retry: false,
  });
  const categories = taxonomyQuery.data?.categories ?? [];
  const categoryNames = new Map(categories.map((category) => [category.slug, category.name]));
  const categoryLabels = new Map(
    categories.map((category) => [
      category.slug,
      category.parent_slug
        ? `${categoryNames.get(category.parent_slug)} / ${category.name}`
        : category.name,
    ]),
  );

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    setErrors({});
    if (values.name.trim().length < 2) {
      setErrors({ name: "Enter your organisation name." });
      return;
    }
    if (taxonomyQuery.isError || !taxonomyQuery.data) {
      setErrors({
        form: "The industry list is unavailable. Try again before creating the organisation.",
      });
      return;
    }
    if (!selectedCategorySlug) {
      setErrors({ business_category: "Select your business category first." });
      return;
    }
    if (
      categories.some((category) => category.parent_slug === selectedCategorySlug) &&
      !values.primary_activity_slug
    ) {
      setErrors({ primary_activity_slug: "Select a subcategory for this business category." });
      return;
    }
    if (!values.primary_activity_slug) {
      setErrors({ primary_activity_slug: "Select your primary business activity." });
      return;
    }
    const primaryActivity = taxonomyQuery.data?.categories.find(
      (category) => category.slug === values.primary_activity_slug,
    );
    createTenant.mutate(
      {
        name: values.name.trim(),
        industry: primaryActivity?.name || values.industry || undefined,
        business_type: values.business_type || undefined,
        module_selection: values.module_selection,
        activity_category_slugs: values.primary_activity_slug
          ? [values.primary_activity_slug, ...values.additional_activity_slugs]
          : undefined,
        operating_mode: values.operating_mode,
        timezone: values.timezone,
      },
      {
        onSuccess: () => router.navigate({ to: "/app" }),
        onError: (error) => {
          if (error instanceof ApiError) {
            const fieldErrors: Record<string, string> = {};
            for (const [field, messages] of Object.entries(error.details)) {
              fieldErrors[field] = messages[0];
            }
            setErrors({ ...fieldErrors, form: error.message });
          } else {
            setErrors({ form: "Could not create the organisation. Try again." });
          }
        },
      },
    );
  }

  const set =
    (key: "name" | "industry" | "business_type" | "operating_mode" | "timezone") =>
    (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setValues((current) => ({ ...current, [key]: event.target.value }));
  const setModuleSelection = (event: ChangeEvent<HTMLSelectElement>) => {
    const selection = event.target.value;
    if (selection === "pos" || selection === "stocktaking" || selection === "both") {
      setValues((current) => ({ ...current, module_selection: selection }));
    }
  };
  const updatePrimaryCategory = (slug: string) => {
    const hasSubcategories = categories.some((category) => category.parent_slug === slug);
    setSelectedCategorySlug(slug);
    setValues((current) => ({
      ...current,
      primary_activity_slug: slug && !hasSubcategories ? slug : "",
      additional_activity_slugs: current.additional_activity_slugs.filter(
        (item) => item !== (slug && !hasSubcategories ? slug : ""),
      ),
    }));
    setErrors((current) => ({ ...current, business_category: "", primary_activity_slug: "" }));
  };
  const updatePrimaryActivity = (event: ChangeEvent<HTMLSelectElement>) => {
    const slug = event.target.value;
    setValues((current) => ({
      ...current,
      primary_activity_slug: slug,
      additional_activity_slugs: current.additional_activity_slugs.filter((item) => item !== slug),
    }));
    setErrors((current) => ({ ...current, primary_activity_slug: "" }));
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader
        title="Create your organisation"
        description="Set up the business that will commission stock takes. You become the Business Owner."
      />

      {user?.tenants.length ? (
        <Alert kind="info">
          You already belong to {user.tenants.map((tenant) => tenant.name).join(", ")}. You can add
          another organisation below and switch between them from the header.
        </Alert>
      ) : null}

      <CollapsibleForm label="Create organisation">
        <form
          onSubmit={onSubmit}
          className="space-y-5 rounded-xl border border-gray-200 bg-white p-6 shadow-sm"
          noValidate
        >
          {errors.form && <Alert kind="error">{errors.form}</Alert>}
          {taxonomyQuery.isError && (
            <Alert kind="error">Could not load the industry list. Please try again.</Alert>
          )}

          <Field
            label="Organisation name"
            name="name"
            required
            value={values.name}
            error={errors.name}
            onChange={set("name")}
            placeholder="e.g. Nia Provisions Ltd"
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Industry"
              name="industry"
              value={values.industry}
              error={errors.industry}
              onChange={set("industry")}
              placeholder="Retail, pharmacy, logistics…"
            />
            <Field
              label="Business type"
              name="business_type"
              value={values.business_type}
              error={errors.business_type}
              onChange={set("business_type")}
              placeholder="Limited company, partnership…"
            />
          </div>
          <IndustryActivitySelector
            categories={categories}
            categorySlug={selectedCategorySlug}
            activitySlug={values.primary_activity_slug}
            categoryError={errors.business_category}
            activityError={errors.primary_activity_slug}
            disabled={taxonomyQuery.isPending || taxonomyQuery.isError}
            onCategoryChange={updatePrimaryCategory}
            onActivityChange={updatePrimaryActivity}
          />
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-gray-700">
              Additional business activities (optional)
            </legend>
            <div className="max-h-40 space-y-2 overflow-y-auto rounded-lg border border-gray-200 p-3">
              {categories
                .filter((category) => category.slug !== values.primary_activity_slug)
                .map((category) => (
                  <label
                    key={category.slug}
                    className="flex items-center gap-2 text-sm text-gray-700"
                  >
                    <input
                      type="checkbox"
                      checked={values.additional_activity_slugs.includes(category.slug)}
                      onChange={(event) =>
                        setValues((current) => ({
                          ...current,
                          additional_activity_slugs: event.target.checked
                            ? [...current.additional_activity_slugs, category.slug]
                            : current.additional_activity_slugs.filter(
                                (slug) => slug !== category.slug,
                              ),
                        }))
                      }
                    />
                    {categoryLabels.get(category.slug)}
                  </label>
                ))}
            </div>
          </fieldset>
          <Select
            label="Initial modules"
            name="module_selection"
            value={values.module_selection}
            hint="This records your initial product request; availability remains subject to your plan."
            onChange={setModuleSelection}
          >
            <option value="pos">POS</option>
            <option value="stocktaking">Stocktaking</option>
            <option value="both">POS and stocktaking</option>
          </Select>
          <div className="grid gap-4 sm:grid-cols-2">
            <Select
              label="Operating mode"
              name="operating_mode"
              value={values.operating_mode}
              hint="Choose Manual / spreadsheets, External POS / ERP, or BrathaMatu POS. You can upgrade from manual later, but cannot downgrade after upgrading."
              onChange={set("operating_mode")}
            >
              <option value="manual">Manual / spreadsheets</option>
              <option value="external">External POS or ERP</option>
              <option value="brathamatu_pos">BrathaMatu POS</option>
            </Select>
            <Field
              label="Timezone"
              name="timezone"
              value={values.timezone}
              error={errors.timezone}
              onChange={set("timezone")}
            />
          </div>

          <div className="flex justify-end">
            <Button
              type="submit"
              loading={createTenant.isPending}
              disabled={taxonomyQuery.isPending || taxonomyQuery.isError}
            >
              Create organisation
            </Button>
          </div>
        </form>
      </CollapsibleForm>

      <div className="rounded-xl border border-gray-200 bg-white p-5 text-sm text-gray-600 shadow-sm">
        <p className="font-medium text-gray-900">What happens next</p>
        <p className="mt-1">
          Add branches and stock locations, then upload and confirm your catalogue. A stock-taking
          request is only unlocked once the catalogue readiness requirements are satisfied.
        </p>
      </div>
    </div>
  );
}
