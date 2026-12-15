import { useState } from "react";
import { Alert, Badge, Button, Card, Field, PageHeader, Select, Table } from "../../components/ui";
import { useQuery } from "@tanstack/react-query";
import {
  useAssignActivityTerminal,
  useCurrentUser,
  useUnassignActivityTerminal,
} from "../../lib/auth/hooks";
import { ApiError } from "../../lib/api/client";
import { api } from "../../lib/api/client";
import type { PosTerminal } from "../../lib/api/pos";
import { industryTaxonomySchema } from "../../lib/api/schemas";
import {
  useCreatePosTerminal,
  usePosShifts,
  usePosTerminals,
  useUpdatePosTerminal,
} from "../../lib/pos/hooks";

function TerminalActivitiesCell({
  tenantId,
  terminal,
  canManage,
}: {
  tenantId: string | undefined;
  terminal: PosTerminal;
  canManage: boolean;
}) {
  const [pendingActivityId, setPendingActivityId] = useState("");
  const assign = useAssignActivityTerminal(tenantId);
  const unassign = useUnassignActivityTerminal(tenantId);
  const activities = terminal.activities ?? [];
  const assigned = activities.filter((activity) => activity.assigned);
  const unassigned = activities.filter((activity) => !activity.assigned);
  const busy = assign.isPending || unassign.isPending;

  function handleAssign(activityId: string) {
    if (!tenantId || activityId === "") return;
    assign.mutate(
      { activityId, terminalId: terminal.id },
      {
        onSettled: () => setPendingActivityId(""),
      },
    );
  }

  function handleUnassign(activityId: string) {
    if (!tenantId) return;
    unassign.mutate({ activityId, terminalId: terminal.id });
  }

  if (activities.length === 0) {
    return <span className="text-xs text-gray-400">No activities</span>;
  }

  const mutationError = assign.error ?? unassign.error;

  return (
    <div className="space-y-1.5">
      {mutationError && (
        <p role="alert" className="text-xs text-red-600">
          {mutationError instanceof ApiError
            ? mutationError.message
            : "Could not update activity assignments."}
        </p>
      )}
      {assigned.length === 0 && (
        <p className="text-xs font-medium text-amber-600">
          Unassigned — POS sales are blocked until an activity is assigned.
        </p>
      )}
      <div className="flex flex-wrap gap-1">
        {assigned.map((activity) => (
          <Badge key={activity.id} tone="green">
            {activity.name}
            {canManage && (
              <button
                type="button"
                aria-label={`Remove ${activity.name} from ${terminal.name}`}
                className="ml-1 rounded-full px-1 text-green-700 hover:bg-green-100"
                disabled={busy}
                onClick={() => handleUnassign(activity.id)}
              >
                ×
              </button>
            )}
          </Badge>
        ))}
      </div>
      {canManage && unassigned.length > 0 && (
        <Select
          label=""
          aria-label={`Assign activity to ${terminal.name}`}
          value={pendingActivityId}
          disabled={busy}
          onChange={(event) => {
            const value = event.target.value;
            setPendingActivityId(value);
            if (value !== "") handleAssign(value);
          }}
          className="w-44"
        >
          <option value="">Assign activity…</option>
          {unassigned.map((activity) => (
            <option key={activity.id} value={activity.id}>
              {activity.name}
            </option>
          ))}
        </Select>
      )}
    </div>
  );
}

export function PosTerminalsPage() {
  const { data: user } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const taxonomyQuery = useQuery({
    queryKey: ["industry-taxonomy"],
    queryFn: async () => industryTaxonomySchema.parse(await api.get("/public/industry-taxonomy")),
    retry: false,
  });

  const terminalsQuery = usePosTerminals(tenantId);
  const shiftsQuery = usePosShifts(tenantId, true, { per_page: 100 });
  const createTerminal = useCreatePosTerminal(tenantId);
  const updateTerminal = useUpdatePosTerminal(tenantId);

  const [name, setName] = useState("");
  const [deviceId, setDeviceId] = useState("");
  const [status, setStatus] = useState<"active" | "inactive" | "maintenance">("active");
  const [industryCategorySlug, setIndustryCategorySlug] = useState("");
  const [error, setError] = useState<string | null>(null);

  const terminals = terminalsQuery.data ?? [];
  const categories = taxonomyQuery.data?.categories ?? [];
  const canManageActivities = (user?.permissions ?? []).includes("tenant.update");
  const selectedCategory = categories.find((category) => category.slug === industryCategorySlug);
  const openShifts = (shiftsQuery.data?.shifts ?? []).filter(
    (shift) => shift.status === "open",
  );

  function handleCreate() {
    if (name.trim() === "") return;
    setError(null);
    createTerminal.mutate(
      {
        name: name.trim(),
        device_id: deviceId.trim() || undefined,
        status,
        industry_category_slug: industryCategorySlug || undefined,
      },
      {
        onSuccess: () => {
          setName("");
          setDeviceId("");
          setStatus("active");
          setIndustryCategorySlug("");
        },
        onError: (err) =>
          setError(err instanceof ApiError ? err.message : "Could not create the terminal."),
      },
    );
  }

  function handleStatusChange(
    terminalId: string,
    nextStatus: "active" | "inactive" | "maintenance",
  ) {
    setError(null);
    updateTerminal.mutate(
      { terminalId, input: { status: nextStatus } },
      {
        onError: (err) =>
          setError(err instanceof ApiError ? err.message : "Could not update the terminal."),
      },
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="POS terminals"
        description="Register devices that can take sales and hold cashier shifts."
      />

      {error && <Alert kind="error">{error}</Alert>}
      {taxonomyQuery.isError && (
        <Alert kind="error">
          Could not load the business category directory. Refresh and retry before choosing a
          category.
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-4">
          <Card title="New terminal">
            <div className="space-y-4">
              <Field
                label="Name"
                required
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Till 1"
              />
              <Field
                label="Device ID"
                value={deviceId}
                onChange={(event) => setDeviceId(event.target.value)}
                placeholder="POS-001"
                hint="Optional hardware or register identifier."
              />
              <Select
                label="Business category"
                value={industryCategorySlug}
                onChange={(event) => setIndustryCategorySlug(event.target.value)}
              >
                <option value="">General POS (no category selected)</option>
                {categories.map((category) => {
                  const parent = categories.find(
                    (candidate) => candidate.slug === category.parent_slug,
                  );
                  return (
                    <option key={category.slug} value={category.slug}>
                      {parent ? `${parent.name} / ${category.name}` : category.name}
                    </option>
                  );
                })}
              </Select>
              {selectedCategory && (
                <div className="space-y-2 rounded-lg border border-gray-200 bg-gray-50 p-3">
                  <p className="text-sm font-medium">
                    {selectedCategory.profile_key} POS ·{" "}
                    {selectedCategory.cart_mode.replace("_", " ")} cart
                  </p>
                  <p className="text-xs text-gray-600">
                    Recommended workflows for this category. Actual use remains subject to tenant
                    access and permissions.
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedCategory.recommended_features.map((feature) => (
                      <Badge key={feature.slug} tone="gray">
                        {feature.name}
                      </Badge>
                    ))}
                    {selectedCategory.recommended_features.length === 0 && (
                      <span className="text-xs text-gray-500">
                        Standard sales and inventory workflows
                      </span>
                    )}
                  </div>
                </div>
              )}
              <Select
                label="Status"
                value={status}
                onChange={(event) =>
                  setStatus(event.target.value as "active" | "inactive" | "maintenance")
                }
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="maintenance">Maintenance</option>
              </Select>
              <Button
                onClick={handleCreate}
                loading={createTerminal.isPending}
                disabled={name.trim() === ""}
              >
                Create terminal
              </Button>
            </div>
          </Card>
        </div>

        <div className="lg:col-span-8">
          <Card title={`Terminals (${terminals.length})`}>
            {terminals.length === 0 ? (
              <p className="py-8 text-center text-sm text-gray-500">
                No terminals yet — create one to start selling.
              </p>
            ) : (
              <Table
                headers={[
                  "Terminal",
                  "Profile",
                  "Device",
                  "Status",
                  "Shift",
                  "Activities",
                  "Actions",
                ]}
              >
                {terminals.map((terminal) => {
                  const shift = openShifts.find(
                    (candidate) => candidate.terminal_id === terminal.id,
                  );
                  return (
                    <tr key={terminal.id} className="hover:bg-gray-50">
                      <td className="px-4 py-3">
                        <div className="font-medium">{terminal.name}</div>
                        <div className="text-xs text-gray-500">{terminal.id}</div>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone="gray">
                          {terminal.profile_key ?? "general"} · {terminal.cart_mode ?? "retail"}
                        </Badge>
                        {terminal.profile_settings &&
                          !Array.isArray(terminal.profile_settings) &&
                          typeof terminal.profile_settings.industry_category_name === "string" && (
                            <div className="mt-1 text-xs text-gray-500">
                              {terminal.profile_settings.industry_category_name}
                            </div>
                          )}
                      </td>
                      <td className="px-4 py-3 text-gray-600">{terminal.device_id ?? "—"}</td>
                      <td className="px-4 py-3">
                        <Badge
                          tone={
                            terminal.status === "active"
                              ? "green"
                              : terminal.status === "maintenance"
                                ? "amber"
                                : "gray"
                          }
                        >
                          {terminal.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3">
                        {shift ? (
                          <Badge tone="green">open</Badge>
                        ) : (
                          <span className="text-gray-500">closed</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <TerminalActivitiesCell
                          tenantId={tenantId}
                          terminal={terminal}
                          canManage={canManageActivities}
                        />
                      </td>
                      <td className="px-4 py-3">
                        <Select
                          label=""
                          aria-label={`Status for ${terminal.name}`}
                          value={terminal.status}
                          onChange={(event) =>
                            handleStatusChange(
                              terminal.id,
                              event.target.value as "active" | "inactive" | "maintenance",
                            )
                          }
                          className="w-36"
                        >
                          <option value="active">Active</option>
                          <option value="inactive">Inactive</option>
                          <option value="maintenance">Maintenance</option>
                        </Select>
                      </td>
                    </tr>
                  );
                })}
              </Table>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
