import { useState, type FormEvent } from "react";
import {
  Download,
  FileUp,
  Receipt,
  ShoppingBag,
  Store,
  Truck,
  UserPlus,
  Users,
  Warehouse,
} from "lucide-react";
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
  StatCard,
  Table,
} from "../../components/ui";
import { api, ApiError } from "../../lib/api/client";
import type { DataImport, DataImportType } from "../../lib/api/schemas";
import {
  useCommitDataImport,
  useDataImport,
  useDataImportTypes,
  useDataImports,
  useUpdateDataImportMapping,
  useUploadDataImport,
} from "../../lib/imports/hooks";
import { formatDateTime } from "../../lib/formatting";
import { useCurrentUser } from "../../lib/auth/hooks";

function describeError(error: unknown): string {
  if (error instanceof ApiError) {
    const first = Object.values(error.details)[0]?.[0];
    return first ?? error.message;
  }
  if (error instanceof Error && error.message) return error.message;
  return "The change could not be saved. Try again.";
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function statusTone(status: string): "gray" | "green" | "red" | "amber" {
  if (["active", "ready", "committed"].includes(status)) return "green";
  if (["failed", "error"].includes(status)) return "red";
  if (["queued", "processing", "committing", "uploaded"].includes(status)) return "amber";
  return "gray";
}

const TYPE_ICONS: Record<string, typeof Truck> = {
  suppliers: Truck,
  customers: Users,
  staff: UserPlus,
  branches: Store,
  stock_locations: Warehouse,
  pos_sales: Receipt,
  pos_purchases: ShoppingBag,
};

function TypePicker({
  types,
  selected,
  onSelect,
}: {
  types: DataImportType[];
  selected: string | null;
  onSelect: (type: string) => void;
}) {
  if (types.length === 0) {
    return (
      <EmptyState
        title="Nothing to import yet"
        description="Your role does not include permission to import business data. Ask an administrator for access."
      />
    );
  }

  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {types.map((item) => {
        const Icon = TYPE_ICONS[item.type] ?? FileUp;
        const active = selected === item.type;
        return (
          <button
            key={item.type}
            type="button"
            onClick={() => onSelect(item.type)}
            className={`rounded-xl border p-4 text-left transition ${
              active
                ? "border-brand-500 bg-brand-50 ring-1 ring-brand-500"
                : "border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50"
            }`}
          >
            <div className="flex items-center gap-2">
              <Icon className="h-5 w-5 text-brand-600" />
              <span className="font-semibold text-gray-900">{item.label}</span>
            </div>
            <p className="mt-2 text-sm text-gray-600">{item.description}</p>
            <p className="mt-2 text-xs text-gray-400">
              {item.fields.length} columns · {item.fields.filter((f) => f.required).length} required
            </p>
          </button>
        );
      })}
    </div>
  );
}

function ImportDetail({ tenantId, importId }: { tenantId: string; importId: string }) {
  const detail = useDataImport(tenantId, importId);
  const updateMapping = useUpdateDataImportMapping(tenantId);
  const commit = useCommitDataImport(tenantId);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [strategy, setStrategy] = useState<"skip" | "update">("skip");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const item = detail.data;

  if (detail.isLoading) return <PageLoader label="Loading import…" />;
  if (detail.isError) return <Alert kind="error">This import could not be loaded.</Alert>;
  if (!item) return null;

  const itemId = item.id;
  const currentMapping = Object.keys(mapping).length > 0 ? mapping : item.mapping;
  const locked = ["committed", "processing", "committing", "queued"].includes(item.status);
  const requiredFields = new Set(
    item.canonical_fields.filter((field) => field.required).map((field) => field.field),
  );
  // Fallback: if the API did not flag required fields, require the first mapped column.
  const requiredKeys =
    requiredFields.size > 0 ? requiredFields : new Set(item.canonical_fields.map((f) => f.field));

  function setMappingField(field: string, header: string) {
    setMapping({ ...currentMapping, [field]: header });
  }

  function submitMapping(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    updateMapping.mutate(
      {
        importId: itemId,
        mapping: Object.fromEntries(Object.entries(currentMapping).filter(([, value]) => value)),
      },
      {
        onSuccess: () => setNotice("Column mapping saved and rows revalidated."),
        onError: (err) => setError(describeError(err)),
      },
    );
  }

  async function downloadErrors() {
    setDownloading(true);
    setError(null);
    try {
      const blob = await api.download(`/tenants/${tenantId}/imports/${itemId}/errors`);
      downloadBlob(blob, "data-import-errors.csv");
    } catch (err) {
      setError(describeError(err));
    } finally {
      setDownloading(false);
    }
  }

  const previewColumns = item.canonical_fields.slice(0, 4);

  return (
    <Card
      title={`Import — ${item.original_name}`}
      actions={<Badge tone={statusTone(item.status)}>{item.status}</Badge>}
    >
      <div className="space-y-5">
        {error && <Alert kind="error">{error}</Alert>}
        {notice && <Alert kind="success">{notice}</Alert>}
        {item.status === "failed" && item.error_message && (
          <Alert kind="error">{item.error_message}</Alert>
        )}
        {item.status === "committing" && (
          <Alert kind="info">
            Import is being committed — this page updates automatically when it finishes.
          </Alert>
        )}

        <div className="grid gap-3 sm:grid-cols-4">
          <StatCard label="Rows" value={item.total_rows} to="#preview" />
          <StatCard label="Valid" value={item.valid_rows} to="#preview" />
          <StatCard label="Duplicates" value={item.duplicate_rows} to="#preview" />
          <StatCard label="Errors" value={item.error_rows} to="#preview" />
        </div>

        {!locked && item.canonical_fields.length > 0 && (
          <CollapsibleForm label="Open column mapping">
            <form
              onSubmit={submitMapping}
              className="space-y-4 rounded-lg border border-gray-200 bg-gray-50 p-4"
            >
              <h3 className="text-sm font-semibold text-gray-900">Map your columns</h3>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {item.canonical_fields.map((canonical) => (
                  <Select
                    key={canonical.field}
                    label={
                      requiredKeys.has(canonical.field) ? `${canonical.label} *` : canonical.label
                    }
                    name={`mapping_${canonical.field}`}
                    value={currentMapping[canonical.field] ?? ""}
                    onChange={(event) => setMappingField(canonical.field, event.target.value)}
                  >
                    <option value="">Not mapped</option>
                    {item.headers.map((header) => (
                      <option key={header} value={header}>
                        {header}
                      </option>
                    ))}
                  </Select>
                ))}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" variant="secondary" loading={updateMapping.isPending}>
                  Save mapping &amp; revalidate
                </Button>
                {item.error_rows > 0 && (
                  <Button
                    type="button"
                    variant="secondary"
                    loading={downloading}
                    onClick={() => void downloadErrors()}
                  >
                    Download error report
                  </Button>
                )}
              </div>
            </form>
          </CollapsibleForm>
        )}

        {item.rows.length > 0 && (
          <div id="preview">
            <h3 className="mb-2 text-sm font-semibold text-gray-900">Preview</h3>
            <Table
              headers={["Row", "Status", ...previewColumns.map((column) => column.label), "Issues"]}
            >
              {item.rows.map((row) => (
                <tr
                  key={row.row_number}
                  className={row.status === "error" ? "bg-red-50" : undefined}
                >
                  <td className="px-4 py-2 text-gray-500">{row.row_number}</td>
                  <td className="px-4 py-2">
                    <Badge
                      tone={statusTone(
                        row.status === "valid"
                          ? "active"
                          : row.status === "error"
                            ? "failed"
                            : "queued",
                      )}
                    >
                      {row.status}
                    </Badge>
                  </td>
                  {previewColumns.map((column) => (
                    <td key={column.field} className="px-4 py-2 text-gray-700">
                      {row.values[column.field] || "—"}
                    </td>
                  ))}
                  <td className="px-4 py-2 text-xs text-red-700">{row.errors.join("; ") || "—"}</td>
                </tr>
              ))}
            </Table>
          </div>
        )}

        {!locked && item.valid_rows > 0 && (
          <div className="flex flex-wrap items-end gap-3 rounded-lg border border-dashed border-gray-300 p-4">
            <Select
              label="If a record already exists"
              name="duplicate_strategy"
              value={strategy}
              onChange={(event) => setStrategy(event.target.value as "skip" | "update")}
            >
              <option value="skip">Skip the imported row</option>
              <option value="update">Update the existing record</option>
            </Select>
            <Button
              loading={commit.isPending}
              onClick={() => {
                setError(null);
                setNotice(null);
                if (item.error_rows > 0 && item.partial_policy === "all_or_nothing") {
                  setError("This import is all-or-nothing and still has invalid rows.");
                  return;
                }
                commit.mutate(
                  { importId: itemId, strategy },
                  {
                    onSuccess: () =>
                      setNotice(
                        "Commit started — this page updates automatically when it finishes.",
                      ),
                    onError: (err) => setError(describeError(err)),
                  },
                );
              }}
            >
              Commit import
            </Button>
            {item.error_rows > 0 && item.partial_policy === "partial" && (
              <p className="text-xs text-amber-700">
                {item.valid_rows} valid rows will be imported; error rows are skipped.
              </p>
            )}
          </div>
        )}

        {item.status === "committed" && (
          <Alert kind="success">This import has been committed.</Alert>
        )}
      </div>
    </Card>
  );
}

function UploadCard({
  tenantId,
  type,
  onUploaded,
}: {
  tenantId: string;
  type: DataImportType;
  onUploaded: (id: string) => void;
}) {
  const upload = useUploadDataImport(tenantId);
  const [file, setFile] = useState<File | null>(null);
  const [partialPolicy, setPartialPolicy] = useState<"partial" | "all_or_nothing">("partial");
  const [error, setError] = useState<string | null>(null);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!file) return;
    setError(null);
    upload.mutate(
      { type: type.type, file, partialPolicy },
      {
        onSuccess: (result) => {
          setFile(null);
          onUploaded(result.id);
        },
        onError: (err) => setError(describeError(err)),
      },
    );
  }

  async function downloadTemplate() {
    setDownloadingTemplate(true);
    setError(null);
    try {
      const blob = await api.download(`/tenants/${tenantId}/imports/types/${type.type}/template`);
      downloadBlob(blob, `${type.type}-import-template.xlsx`);
    } catch (err) {
      setError(describeError(err));
    } finally {
      setDownloadingTemplate(false);
    }
  }

  return (
    <Card
      title={`Import ${type.label.toLowerCase()}`}
      actions={
        <Button
          type="button"
          variant="secondary"
          loading={downloadingTemplate}
          onClick={() => void downloadTemplate()}
        >
          <Download className="mr-1 h-4 w-4" />
          Excel template
        </Button>
      }
    >
      {error && <Alert kind="error">{error}</Alert>}
      <CollapsibleForm label={`Upload a ${type.label.toLowerCase()} file`}>
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-[1fr_220px_auto] sm:items-end">
            <Field
              key={file?.name ?? "empty-file"}
              label="CSV or XLSX file"
              name="import_file"
              type="file"
              accept=".csv,.txt,.xlsx"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              hint="CSV or XLSX up to 200 MB. Download the template for the expected columns and sample rows."
            />
            <Select
              label="Invalid rows"
              name="partial_policy"
              value={partialPolicy}
              onChange={(event) =>
                setPartialPolicy(event.target.value as "partial" | "all_or_nothing")
              }
            >
              <option value="partial">Import valid rows and skip errors</option>
              <option value="all_or_nothing">All-or-nothing</option>
            </Select>
            <Button type="submit" loading={upload.isPending} disabled={!file}>
              Upload &amp; validate
            </Button>
          </div>
        </form>
      </CollapsibleForm>
    </Card>
  );
}

export function DataImportsPage() {
  const { data: user, isLoading } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const types = useDataImportTypes(tenantId);
  const imports = useDataImports(tenantId);
  const [selectedType, setSelectedType] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  if (isLoading) return <PageLoader />;
  if (!tenantId) return <Alert kind="error">Select a business before importing data.</Alert>;

  const typeList = types.data ?? [];
  const activeType = typeList.find((item) => item.type === selectedType) ?? null;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Import data"
        description="Bulk-import suppliers, customers, staff, branches and stock locations from a spreadsheet. Download a template, upload your file, check the column mapping, then commit."
      />

      {types.isLoading && <PageLoader label="Loading import options…" />}
      {types.isError && <Alert kind="error">Import options could not be loaded.</Alert>}

      {typeList.length > 0 && (
        <>
          <section className="space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-gray-500">
              What do you want to import?
            </h2>
            <TypePicker
              types={typeList}
              selected={selectedType}
              onSelect={(type) => {
                setSelectedType(type);
                setSelectedId(null);
              }}
            />
          </section>

          {activeType && (
            <UploadCard tenantId={tenantId} type={activeType} onUploaded={setSelectedId} />
          )}
        </>
      )}

      {selectedId && <ImportDetail tenantId={tenantId} importId={selectedId} />}

      <Card title="Import history">
        <div className="space-y-4">
          {imports.isLoading && <PageLoader label="Loading imports…" />}
          {imports.isError && <Alert kind="error">Imports could not be loaded.</Alert>}
          {imports.data && imports.data.length === 0 && (
            <EmptyState
              title="No imports yet"
              description="Choose a data type above, download the template and upload your first file."
            />
          )}
          {imports.data && imports.data.length > 0 && (
            <Table headers={["Type", "File", "Status", "Rows", "Valid", "Errors", "Uploaded", ""]}>
              {imports.data.map((item) => (
                <tr key={item.id} className="hover:bg-gray-50">
                  <td className="px-4 py-3 text-gray-700">{item.type_label ?? item.type}</td>
                  <td className="px-4 py-3">
                    <p className="font-medium text-gray-900">{item.original_name}</p>
                    <p className="text-xs uppercase text-gray-500">{item.extension}</p>
                  </td>
                  <td className="px-4 py-3">
                    <Badge tone={statusTone(item.status)}>{item.status}</Badge>
                  </td>
                  <td className="px-4 py-3 text-gray-600">{item.total_rows}</td>
                  <td className="px-4 py-3 text-gray-600">{item.valid_rows}</td>
                  <td className="px-4 py-3 text-gray-600">{item.error_rows}</td>
                  <td className="px-4 py-3 text-gray-500">
                    {item.created_at ? formatDateTime(item.created_at) : "—"}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Button variant="secondary" onClick={() => setSelectedId(item.id)}>
                      Review
                    </Button>
                  </td>
                </tr>
              ))}
            </Table>
          )}
        </div>
      </Card>
    </div>
  );
}
