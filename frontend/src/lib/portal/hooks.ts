import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createPortalOrderRequest,
  fetchPortalOverview,
  fetchPortalProducts,
  fetchPortalReceipts,
  fetchPortalStatement,
  grantCustomerPortalAccess,
  grantSupplierPortalAccess,
  revokeCustomerPortalAccess,
  revokeSupplierPortalAccess,
} from "../api/portal";

export function usePortalOverview(tenantId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ["tenants", tenantId, "portal", "overview"],
    queryFn: () => fetchPortalOverview(tenantId as string),
    enabled: Boolean(tenantId) && enabled,
    retry: false,
  });
}

export function usePortalProducts(
  tenantId: string | null | undefined,
  search: string,
  page: number,
  enabled = true,
) {
  return useQuery({
    queryKey: ["tenants", tenantId, "portal", "products", search, page],
    queryFn: () => fetchPortalProducts(tenantId as string, { search, page }),
    enabled: Boolean(tenantId) && enabled,
    retry: false,
    placeholderData: keepPreviousData,
  });
}

export function usePortalReceipts(tenantId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ["tenants", tenantId, "portal", "receipts"],
    queryFn: () => fetchPortalReceipts(tenantId as string),
    enabled: Boolean(tenantId) && enabled,
    retry: false,
  });
}

export function usePortalStatement(tenantId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ["tenants", tenantId, "portal", "statement"],
    queryFn: () => fetchPortalStatement(tenantId as string),
    enabled: Boolean(tenantId) && enabled,
    retry: false,
  });
}

export function useCreatePortalOrderRequest(tenantId: string | undefined) {
  return useMutation({
    mutationFn: (input: {
      items: Array<{ variant_id: string; quantity: number }>;
      note?: string;
    }) => createPortalOrderRequest(tenantId as string, input),
  });
}

export function useGrantCustomerPortalAccess(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: { customerId: string; email?: string }) =>
      grantCustomerPortalAccess(tenantId as string, vars.customerId, vars.email),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "pos", "customers"] });
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "customer-profile"],
      });
    },
  });
}

export function useRevokeCustomerPortalAccess(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (customerId: string) => revokeCustomerPortalAccess(tenantId as string, customerId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "pos", "customers"] });
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "customer-profile"],
      });
    },
  });
}

export function useGrantSupplierPortalAccess(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: { supplierId: string; email?: string }) =>
      grantSupplierPortalAccess(tenantId as string, vars.supplierId, vars.email),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "pos", "suppliers"] });
    },
  });
}

export function useRevokeSupplierPortalAccess(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (supplierId: string) => revokeSupplierPortalAccess(tenantId as string, supplierId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "pos", "suppliers"] });
    },
  });
}
