import { useMemo, useState, type FormEvent } from "react";
import {
  Alert,
  Badge,
  Button,
  Card,
  CollapsibleForm,
  EmptyState,
  Field,
  PageHeader,
  PageLoader,
  Select,
  Table,
} from "../../components/ui";
import { ApiError } from "../../lib/api/client";
import {
  useCreateTaxonomyCategory,
  useCreateTaxonomyVersion,
  usePublishTaxonomy,
  useTaxonomies,
  useUpdateTaxonomyCategory,
} from "../../lib/platformAdmin/hooks";
import type { TaxonomyCategory, TaxonomyVersion } from "../../lib/api/platformAdmin";

function errorText(error: unknown, fallback: string): string {
  if (error instanceof ApiError) {
    const first = Object.values(error.details)[0];
    if (Array.isArray(first) && typeof first[0] === "string") return first[0];
    return error.message;
  }
  return fallback;
}

function statusTone(status: string): "green" | "amber" | "red" | "gray" {
  if (status === "active") return "green";
  if (status === "draft") return "amber";
  if (status === "archived" || status === "deprecated") return "red";
  return "gray";
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function CategoryRow({
  category,
  depth,
  version,
}: {
  category: TaxonomyCategory;
  depth: number;
  version: TaxonomyVersion;
}) {
  const isDraft = version.status === "draft";
  const update = useUpdateTaxonomyCategory(version.id);
  const [error, setError] = useState<string | null>(null);

  function save(field: "status" | "sort_order", value: string) {
    setError(null);
    update.mutate(
      {
        categoryId: category.id,
        input: { [field]: field === "sort_order" ? Number(value) : value },
      },
      { onError: (err) => setError(errorText(err, "Could not update the category.")) },
    );
  }

  return (
    <tr className="hover:bg-gray-50">
      <td className="px-4 py-3 text-sm text-gray-900" style={{ paddingLeft: `${1 + depth}rem` }}>
        {depth > 0 && <span className="mr-1 text-gray-400">└</span>}
        {category.name}
        {category.parent_slug && (
          <span className="ml-2 text-xs text-gray-400">under {category.parent_slug}</span>
        )}
      </td>
      <td className="px-4 py-3 font-mono text-xs text-gray-500">{category.slug}</td>
      <td className="px-4 py-3">
        {isDraft ? (
          <Select
            label="Status"
            name={`status-${category.id}`}
            value={category.status}
            onChange={(event) => save("status", event.target.value)}
          >
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
            <option value="deprecated">Deprecated</option>
          </Select>
        ) : (
          <Badge tone={statusTone(category.status)}>{category.status}</Badge>
        )}
        {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
      </td>
      <td className="px-4 py-3 text-xs text-gray-500">{category.risk_classification ?? "low"}</td>
      <td className="px-4 py-3 text-right text-xs text-gray-500">{category.sort_order}</td>
    </tr>
  );
}

export function PlatformTaxonomyPage() {
  const taxonomies = useTaxonomies();
  const createVersion = useCreateTaxonomyVersion();
  const publish = usePublishTaxonomy();
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const versions = taxonomies.data ?? [];
  const selected: TaxonomyVersion | undefined =
    versions.find((version) => version.id === selectedId) ??
    versions.find((version) => version.status === "draft") ??
    versions[0];
  const draftVersion = versions.find((version) => version.status === "draft");

  const parents = useMemo(
    () => (selected?.categories ?? []).filter((category) => !category.parent_slug),
    [selected],
  );

  // Flatten categories depth-first so children appear under their parents.
  const ordered = useMemo(() => {
    const categories = selected?.categories ?? [];
    const rows: { category: TaxonomyCategory; depth: number }[] = [];
    const childrenOf = (slug: string) =>
      categories.filter((category) => category.parent_slug === slug);
    const walk = (category: TaxonomyCategory, depth: number) => {
      rows.push({ category, depth });
      for (const child of childrenOf(category.slug)) walk(child, depth + 1);
    };
    for (const root of categories.filter((category) => !category.parent_slug)) walk(root, 0);
    // Orphaned children (parent filtered out) still render at top level.
    for (const category of categories) {
      if (!rows.some((row) => row.category.id === category.id)) rows.push({ category, depth: 0 });
    }
    return rows;
  }, [selected]);

  function createVersionSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const version = String(data.get("version") ?? "").trim();
    setError(null);
    setNotice(null);
    createVersion.mutate(version, {
      onSuccess: (created) => {
        setSelectedId(created.id);
        setNotice(`Draft version ${created.version} created from the active taxonomy.`);
        event.currentTarget.reset();
      },
      onError: (err) => setError(errorText(err, "Could not create the taxonomy version.")),
    });
  }

  function publishVersion() {
    if (!selected) return;
    setError(null);
    setNotice(null);
    publish.mutate(selected.id, {
      onSuccess: () =>
        setNotice(`Version ${selected.version} is now active for new registrations.`),
      onError: (err) => setError(errorText(err, "Could not publish the taxonomy version.")),
    });
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Industry taxonomy"
        description="The category tree tenants pick from during registration. Edit a draft, then publish to make it live."
        actions={
          selected?.status === "draft" ? (
            <Button onClick={publishVersion} loading={publish.isPending}>
              Publish {selected.version}
            </Button>
          ) : undefined
        }
      />

      {error && <Alert kind="error">{error}</Alert>}
      {notice && <Alert kind="success">{notice}</Alert>}

      {taxonomies.isLoading && <PageLoader label="Loading taxonomy…" />}

      {!taxonomies.isLoading && versions.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <Select
            label="Version"
            name="taxonomy_version"
            value={selected?.id ?? ""}
            onChange={(event) => setSelectedId(Number(event.target.value))}
          >
            {versions.map((version) => (
              <option key={version.id} value={version.id}>
                {version.version} — {version.status}
              </option>
            ))}
          </Select>
          {selected && <Badge tone={statusTone(selected.status)}>{selected.status}</Badge>}
          {selected?.published_at && (
            <span className="text-xs text-gray-500">
              Published {new Date(selected.published_at).toLocaleDateString()}
            </span>
          )}
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
        <Card title={selected ? `Categories — ${selected.version}` : "Categories"}>
          {!selected && (
            <EmptyState
              title="No taxonomy versions"
              description="Create a draft version to start managing categories."
            />
          )}
          {selected && ordered.length === 0 && <EmptyState title="No categories" />}
          {selected && ordered.length > 0 && (
            <Table headers={["Category", "Slug", "Status", "Risk", "Order"]}>
              {ordered.map(({ category, depth }) => (
                <CategoryRow
                  key={category.id}
                  category={category}
                  depth={depth}
                  version={selected}
                />
              ))}
            </Table>
          )}
        </Card>

        <div className="space-y-6">
          <Card title="New draft version">
            <p className="mb-3 text-sm text-gray-600">
              Creates a draft copy of the active taxonomy so you can edit safely before publishing.
            </p>
            <CollapsibleForm label="Create draft version">
              <form onSubmit={createVersionSubmit} className="space-y-3">
                <Field
                  label="Version label"
                  name="version"
                  required
                  placeholder="2026.12"
                  hint="Letters, numbers, dots, dashes and underscores."
                />
                <Button type="submit" loading={createVersion.isPending}>
                  Create draft
                </Button>
              </form>
            </CollapsibleForm>
          </Card>

          {selected?.status === "draft" && <AddCategoryCard version={selected} parents={parents} />}
          {draftVersion && selected?.id !== draftVersion.id && (
            <p className="text-xs text-gray-500">
              A draft version ({draftVersion.version}) is waiting — select it to keep editing.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function AddCategoryCard({
  version,
  parents,
}: {
  version: TaxonomyVersion;
  parents: TaxonomyCategory[];
}) {
  const create = useCreateTaxonomyCategory(version.id);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name") ?? "").trim();
    const slug = slugify(String(data.get("slug") ?? "")) || slugify(name);
    setError(null);
    setNotice(null);
    create.mutate(
      {
        stable_key: slug,
        slug,
        parent_slug: String(data.get("parent_slug") ?? "") || null,
        name,
        description: String(data.get("description") ?? "") || null,
        status: "active",
        sort_order: Number(data.get("sort_order") ?? 0) || 0,
        risk_classification: String(data.get("risk_classification") ?? "low"),
      },
      {
        onSuccess: () => {
          setNotice(`Added "${name}" to ${version.version}.`);
          event.currentTarget.reset();
        },
        onError: (err) => setError(errorText(err, "Could not add the category.")),
      },
    );
  }

  return (
    <Card title="Add category">
      {error && <Alert kind="error">{error}</Alert>}
      {notice && <Alert kind="success">{notice}</Alert>}
      <CollapsibleForm label="Add category">
        <form onSubmit={submit} className="space-y-3">
          <Field label="Name" name="name" required placeholder="e.g. Pharmacies" />
          <Field label="Slug" name="slug" placeholder="Auto-generated from the name if blank" />
          <Select label="Parent category" name="parent_slug" defaultValue="">
            <option value="">— Top level —</option>
            {parents.map((parent) => (
              <option key={parent.id} value={parent.slug}>
                {parent.name}
              </option>
            ))}
          </Select>
          <Field label="Description" name="description" />
          <div className="grid grid-cols-2 gap-3">
            <Field label="Sort order" name="sort_order" type="number" min={0} defaultValue={0} />
            <Select label="Risk class" name="risk_classification" defaultValue="low">
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="regulated">Regulated</option>
            </Select>
          </div>
          <Button type="submit" loading={create.isPending}>
            Add category
          </Button>
        </form>
      </CollapsibleForm>
    </Card>
  );
}
