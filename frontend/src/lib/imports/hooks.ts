import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";
import {
  dataImportSchema,
  dataImportSummarySchema,
  dataImportTypeSchema,
  type DataImport,
  type DataImportSummary,
  type DataImportType,
} from "../api/schemas";

function tenantKey(tenantId: string | null | undefined, ...rest: unknown[]) {
  return ["tenants", tenantId, "data-imports", ...rest] as const;
}

function useImportsInvalidator(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: tenantKey(tenantId) });
  };
}

export function useDataImportTypes(tenantId: string | null | undefined) {
  return useQuery({
    queryKey: tenantKey(tenantId, "types"),
    queryFn: async () => {
      const result = await api.get<unknown>(`/tenants/${tenantId}/imports/types`);
      const list = Array.isArray(result) ? result : [];
      return list.map((item) => dataImportTypeSchema.parse(item));
    },
    enabled: Boolean(tenantId),
    retry: false,
    staleTime: 5 * 60 * 1000,
  });
}

export function useDataImports(tenantId: string | null | undefined) {
  return useQuery({
    queryKey: tenantKey(tenantId),
    queryFn: async () => {
      const result = await api.get<unknown>(`/tenants/${tenantId}/imports`);
      const list = Array.isArray(result) ? result : [];
      return list.map((item) => dataImportSummarySchema.parse(item));
    },
    enabled: Boolean(tenantId),
    retry: false,
    refetchInterval: (query) =>
      (query.state.data ?? []).some((item) =>
        ["queued", "processing", "committing"].includes(item.status),
      )
        ? 3000
        : false,
  });
}

export function useDataImport(
  tenantId: string | null | undefined,
  importId: string | null | undefined,
) {
  return useQuery({
    queryKey: tenantKey(tenantId, importId),
    queryFn: async () =>
      dataImportSchema.parse(await api.get<DataImport>(`/tenants/${tenantId}/imports/${importId}`)),
    enabled: Boolean(tenantId && importId),
    retry: false,
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return ["queued", "processing", "committing"].includes(status ?? "") ? 1500 : false;
    },
  });
}

export function useUploadDataImport(tenantId: string | undefined) {
  const invalidate = useImportsInvalidator(tenantId);
  return useMutation({
    meta: { successMessage: "File uploaded — validating rows" },
    mutationFn: async ({
      type,
      file,
      partialPolicy,
    }: {
      type: string;
      file: File;
      partialPolicy?: "partial" | "all_or_nothing";
    }) => {
      const form = new FormData();
      form.append("type", type);
      form.append("file", file);
      if (partialPolicy) form.append("partial_policy", partialPolicy);
      return dataImportSummarySchema.parse(
        await api.upload<DataImportSummary>(`/tenants/${tenantId}/imports`, form),
      );
    },
    onSuccess: invalidate,
  });
}

export function useUpdateDataImportMapping(tenantId: string | undefined) {
  const invalidate = useImportsInvalidator(tenantId);
  return useMutation({
    mutationFn: async ({
      importId,
      mapping,
    }: {
      importId: string;
      mapping: Record<string, string>;
    }) =>
      dataImportSummarySchema.parse(
        await api.patch(`/tenants/${tenantId}/imports/${importId}/mapping`, { mapping }),
      ),
    onSuccess: invalidate,
  });
}

export function useCommitDataImport(tenantId: string | undefined) {
  const invalidate = useImportsInvalidator(tenantId);
  return useMutation({
    meta: { successMessage: "Import started — processing in the background" },
    mutationFn: async ({ importId, strategy }: { importId: string; strategy: "skip" | "update" }) =>
      dataImportSummarySchema.parse(
        await api.post(`/tenants/${tenantId}/imports/${importId}/commit`, {
          duplicate_strategy: strategy,
        }),
      ),
    onSuccess: invalidate,
  });
}

export type { DataImportType };
