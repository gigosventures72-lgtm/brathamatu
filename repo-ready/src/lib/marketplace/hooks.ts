import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  claimMarketplaceListingPayment,
  createDeliverer,
  createDeliveryZone,
  createMarketplaceListing,
  deleteDeliverer,
  deleteDeliveryZone,
  featureMarketplaceListing,
  fetchMarketplaceDeliverySetup,
  fetchMarketplaceListing,
  fetchMarketplaceListings,
  fetchMarketplaceSellerStatus,
  fetchMyMarketplaceOrders,
  fetchPlatformMarketplaceEnrollments,
  fetchPlatformMarketplaceListings,
  fetchSellerListings,
  fetchSellerMarketplaceOrders,
  placeMarketplaceOrder,
  requestMarketplaceActivation,
  reviewMarketplaceEnrollment,
  reviewMarketplaceListing,
  suspendMarketplaceListing,
  updateDeliverer,
  updateDeliveryZone,
  updateMarketplaceListing,
  updateSellerMarketplaceOrder,
  withdrawMarketplaceListing,
  type MarketplaceListingInput,
} from "../api/marketplace";

export function useMarketplaceListings(
  filters: { search?: string; featured?: boolean; page?: number } = {},
  enabled = true,
) {
  return useQuery({
    queryKey: ["marketplace", "listings", filters],
    queryFn: () => fetchMarketplaceListings(filters),
    enabled,
    retry: false,
    placeholderData: keepPreviousData,
  });
}

export function useMarketplaceListing(id: string | null, enabled = true) {
  return useQuery({
    queryKey: ["marketplace", "listing", id],
    queryFn: () => fetchMarketplaceListing(id as string),
    enabled: Boolean(id) && enabled,
    retry: false,
  });
}

export function useMyMarketplaceOrders(enabled = true) {
  return useQuery({
    queryKey: ["marketplace", "my-orders"],
    queryFn: fetchMyMarketplaceOrders,
    enabled,
    retry: false,
  });
}

export function usePlaceMarketplaceOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: {
      listingId: string;
      quantity: number;
      delivery_zone_id?: string;
      buyer_note?: string;
    }) =>
      placeMarketplaceOrder(vars.listingId, {
        quantity: vars.quantity,
        delivery_zone_id: vars.delivery_zone_id,
        buyer_note: vars.buyer_note,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["marketplace"] });
    },
  });
}

// Seller hooks -------------------------------------------------------

export function useMarketplaceSellerStatus(tenantId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ["tenants", tenantId, "marketplace", "status"],
    queryFn: () => fetchMarketplaceSellerStatus(tenantId as string),
    enabled: Boolean(tenantId) && enabled,
    retry: false,
  });
}

export function useRequestMarketplaceActivation(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (message?: string) => requestMarketplaceActivation(tenantId as string, message),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "marketplace", "status"],
      });
    },
  });
}

export function useSellerListings(
  tenantId: string | null | undefined,
  status: string | undefined,
  page: number,
  enabled = true,
) {
  return useQuery({
    queryKey: ["tenants", tenantId, "marketplace", "listings", status, page],
    queryFn: () => fetchSellerListings(tenantId as string, { status, page }),
    enabled: Boolean(tenantId) && enabled,
    retry: false,
    placeholderData: keepPreviousData,
  });
}

export function useSellerMarketplaceOrders(
  tenantId: string | null | undefined,
  status: string | undefined,
  page: number,
  enabled = true,
) {
  return useQuery({
    queryKey: ["tenants", tenantId, "marketplace", "orders", status, page],
    queryFn: () => fetchSellerMarketplaceOrders(tenantId as string, { status, page }),
    enabled: Boolean(tenantId) && enabled,
    retry: false,
    placeholderData: keepPreviousData,
  });
}

export function useMarketplaceDeliverySetup(tenantId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ["tenants", tenantId, "marketplace", "delivery-setup"],
    queryFn: () => fetchMarketplaceDeliverySetup(tenantId as string),
    enabled: Boolean(tenantId) && enabled,
    retry: false,
  });
}

export function useCreateMarketplaceListing(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: MarketplaceListingInput) =>
      createMarketplaceListing(tenantId as string, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "marketplace"] });
    },
  });
}

export function useUpdateMarketplaceListing(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: { listingId: string; input: Partial<MarketplaceListingInput> }) =>
      updateMarketplaceListing(tenantId as string, vars.listingId, vars.input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "marketplace"] });
    },
  });
}

export function useWithdrawMarketplaceListing(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (listingId: string) => withdrawMarketplaceListing(tenantId as string, listingId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "marketplace"] });
    },
  });
}

export function useClaimListingPayment(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: { listingId: string; reference: string }) =>
      claimMarketplaceListingPayment(tenantId as string, vars.listingId, vars.reference),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "marketplace"] });
    },
  });
}

export function useUpdateSellerMarketplaceOrder(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: {
      orderId: string;
      status?: string;
      deliverer_id?: string | null;
      seller_note?: string;
    }) =>
      updateSellerMarketplaceOrder(tenantId as string, vars.orderId, {
        status: vars.status,
        deliverer_id: vars.deliverer_id,
        seller_note: vars.seller_note,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "marketplace"] });
    },
  });
}

export function useCreateDeliveryZone(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      name: string;
      coverage?: string;
      fee?: number;
      currency?: string;
      active?: boolean;
    }) => createDeliveryZone(tenantId as string, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "marketplace"] });
    },
  });
}

export function useUpdateDeliveryZone(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: {
      zoneId: string;
      input: Partial<{
        name: string;
        coverage: string | null;
        fee: number;
        currency: string;
        active: boolean;
      }>;
    }) => updateDeliveryZone(tenantId as string, vars.zoneId, vars.input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "marketplace"] });
    },
  });
}

export function useDeleteDeliveryZone(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (zoneId: string) => deleteDeliveryZone(tenantId as string, zoneId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "marketplace"] });
    },
  });
}

export function useCreateDeliverer(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: {
      name: string;
      phone?: string;
      email?: string;
      notes?: string;
      active?: boolean;
    }) => createDeliverer(tenantId as string, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "marketplace"] });
    },
  });
}

export function useUpdateDeliverer(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: {
      delivererId: string;
      input: Partial<{
        name: string;
        phone: string | null;
        email: string | null;
        notes: string | null;
        active: boolean;
      }>;
    }) => updateDeliverer(tenantId as string, vars.delivererId, vars.input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "marketplace"] });
    },
  });
}

export function useDeleteDeliverer(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (delivererId: string) => deleteDeliverer(tenantId as string, delivererId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "marketplace"] });
    },
  });
}

// Platform admin hooks ------------------------------------------------

export function usePlatformMarketplaceEnrollments(status?: string, enabled = true) {
  return useQuery({
    queryKey: ["platform", "marketplace", "enrollments", status],
    queryFn: () => fetchPlatformMarketplaceEnrollments({ status }),
    enabled,
    retry: false,
    placeholderData: keepPreviousData,
  });
}

export function usePlatformMarketplaceListings(status?: string, enabled = true) {
  return useQuery({
    queryKey: ["platform", "marketplace", "listings", status],
    queryFn: () => fetchPlatformMarketplaceListings({ status }),
    enabled,
    retry: false,
    placeholderData: keepPreviousData,
  });
}

export function useReviewMarketplaceEnrollment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: { enrollmentId: string; decision: "approve" | "reject"; reason?: string }) =>
      reviewMarketplaceEnrollment(vars.enrollmentId, {
        decision: vars.decision,
        reason: vars.reason,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["platform", "marketplace"] });
    },
  });
}

export function useReviewMarketplaceListing() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: {
      listingId: string;
      decision: "approve" | "reject";
      reason?: string;
      featured?: boolean;
    }) =>
      reviewMarketplaceListing(vars.listingId, {
        decision: vars.decision,
        reason: vars.reason,
        featured: vars.featured,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["platform", "marketplace"] });
      void queryClient.invalidateQueries({ queryKey: ["marketplace"] });
    },
  });
}

export function useFeatureMarketplaceListing() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: { listingId: string; featured: boolean }) =>
      featureMarketplaceListing(vars.listingId, vars.featured),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["platform", "marketplace"] });
      void queryClient.invalidateQueries({ queryKey: ["marketplace"] });
    },
  });
}

export function useSuspendMarketplaceListing() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: { listingId: string; suspend: boolean; reason?: string }) =>
      suspendMarketplaceListing(vars.listingId, vars.suspend, vars.reason),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["platform", "marketplace"] });
      void queryClient.invalidateQueries({ queryKey: ["marketplace"] });
    },
  });
}
