import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchPosDevices } from "../api/tenant-settings";
import {
  acknowledgePosFraudIncident,
  approvePosCashDifference,
  approvePosDiscountRequest,
  cancelPosDiscountRequest,
  closePosShift,
  createPosCustomer,
  createPosDiscountPolicy,
  createPosDiscountRequest,
  createPosExternalSale,
  createPosPurchase,
  createPosReturn,
  createPosSale,
  createPosSupplier,
  createPosTerminal,
  createPosTransfer,
  deletePosPurchase,
  dismissPosFraudIncident,
  fetchPosCashDifferences,
  fetchPosCashierPerformance,
  fetchPosCustomerProfile,
  fetchPosCustomerStatement,
  fetchPosCustomers,
  fetchPosCategories,
  fetchPosActivities,
  fetchPosDailySummary,
  fetchPosDiscountAllowance,
  fetchPosDiscountLimits,
  fetchPosDiscountPolicies,
  fetchPosDiscountRequests,
  fetchPosFraudIncidents,
  fetchPosPurchases,
  fetchPosReturns,
  fetchPosSale,
  fetchPosSaleCashiers,
  fetchPosSales,
  fetchPosProducts,
  fetchPosShiftReconciliation,
  fetchPosShifts,
  fetchPosSummary,
  fetchPosSupplierProfile,
  fetchPosSuppliers,
  fetchPosTerminals,
  fetchPosTransfers,
  openPosShift,
  receivePosPurchase,
  receivePosTransfer,
  recordPosCustomerPayment,
  recordPosSalePayment,
  redeemPosCashDifference,
  rejectPosCashDifference,
  rejectPosDiscountRequest,
  reconcilePosShift,
  resolvePosFraudIncident,
  updatePosCustomer,
  updatePosDiscountLimits,
  updatePosDiscountPolicy,
  updatePosPurchase,
  updatePosSupplier,
  updatePosTerminal,
  voidPosSale,
  type CloseShiftInput,
  type CreateCustomerInput,
  type CreateDiscountRequestInput,
  type CreateExternalSaleInput,
  type CreatePurchaseInput,
  type CreateReturnInput,
  type CreateSaleInput,
  type CreateSupplierInput,
  type CreateTerminalInput,
  type CreateTransferInput,
  type OpenShiftInput,
  type PosActivityList,
  type PosFraudFilters,
  type PosProductSearch,
  type RecordCustomerPaymentInput,
  type RecordSalePaymentInput,
  type SaveDiscountPolicyInput,
  adjustPosLoyaltyPoints,
  fetchPosLoyalty,
  updatePosLoyaltyConfig,
  type PosLoyaltyConfig,
  type UpdateCustomerInput,
} from "../api/pos";

export function usePosTerminals(tenantId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ["tenants", tenantId, "pos", "terminals"],
    queryFn: () => fetchPosTerminals(tenantId as string),
    enabled: Boolean(tenantId && enabled),
    retry: false,
    refetchInterval: 60_000,
  });
}

export function useCreatePosTerminal(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateTerminalInput) => createPosTerminal(tenantId as string, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "terminals"],
      });
    },
  });
}

export function useUpdatePosTerminal(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      terminalId,
      input,
    }: {
      terminalId: string;
      input: Partial<CreateTerminalInput>;
    }) => updatePosTerminal(tenantId as string, terminalId, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "terminals"],
      });
    },
  });
}

export function usePosShifts(
  tenantId: string | null | undefined,
  enabled = true,
  params?: { status?: string; page?: number; per_page?: number },
) {
  return useQuery({
    queryKey: ["tenants", tenantId, "pos", "shifts", params],
    queryFn: () => fetchPosShifts(tenantId as string, params),
    enabled: Boolean(tenantId && enabled),
    retry: false,
    placeholderData: keepPreviousData,
  });
}

export function useOpenPosShift(tenantId: string | undefined, terminalId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { successMessage: "Shift opened" },
    mutationFn: (input: OpenShiftInput) =>
      openPosShift(tenantId as string, terminalId as string, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "shifts"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "terminals"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "discount-allowance"],
      });
    },
  });
}

export function useClosePosShift(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { successMessage: "Shift closed" },
    mutationFn: ({ shiftId, input }: { shiftId: string; input: CloseShiftInput }) =>
      closePosShift(tenantId as string, shiftId, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "shifts"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "terminals"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "discount-allowance"],
      });
    },
  });
}

export function useReconcilePosShift(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (shiftId: string) => reconcilePosShift(tenantId as string, shiftId),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "shifts"],
      });
    },
  });
}

export function usePosShiftReconciliation(
  tenantId: string | null | undefined,
  shiftId: string | null | undefined,
) {
  return useQuery({
    queryKey: ["tenants", tenantId, "pos", "shifts", shiftId, "reconciliation"],
    queryFn: () => fetchPosShiftReconciliation(tenantId as string, shiftId as string),
    enabled: Boolean(tenantId && shiftId),
    retry: false,
  });
}

export function usePosSales(
  tenantId: string | null | undefined,
  filters: {
    status?: string;
    terminal_id?: string;
    activity_id?: string;
    source?: string;
    channel?: string;
    customer_id?: string;
    payment_status?: string;
    payment_method?: string;
    cashier?: string;
    cashier_id?: string;
    search?: string;
    discount?: string;
    page?: number;
    per_page?: number;
    from?: string;
    to?: string;
  } = {},
) {
  return useQuery({
    queryKey: ["tenants", tenantId, "pos", "sales", filters],
    queryFn: () => fetchPosSales(tenantId as string, filters),
    enabled: Boolean(tenantId),
    retry: false,
    placeholderData: keepPreviousData,
  });
}

export function usePosDevicesConfig(tenantId: string | null | undefined) {
  return useQuery({
    queryKey: ["tenants", tenantId, "settings", "pos-devices"],
    queryFn: () => fetchPosDevices(tenantId as string),
    enabled: Boolean(tenantId),
    retry: false,
    staleTime: 60_000,
  });
}

export function usePosSaleCashiers(tenantId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ["tenants", tenantId, "pos", "sales", "cashiers"],
    queryFn: () => fetchPosSaleCashiers(tenantId as string),
    enabled: Boolean(tenantId && enabled),
    retry: false,
    staleTime: 60_000,
  });
}

export function usePosProducts(
  tenantId: string | null | undefined,
  filters: {
    terminalId?: string;
    activityId?: string;
    search?: string;
    brand?: string;
    category?: string;
    letter?: string;
    page?: number;
    perPage?: number;
  },
  enabled = true,
) {
  return useQuery({
    queryKey: ["tenants", tenantId, "pos", "products", filters],
    queryFn: (): Promise<PosProductSearch> => fetchPosProducts(tenantId as string, filters),
    enabled: Boolean(tenantId && enabled),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    retry: false,
  });
}

export function usePosActivities(
  tenantId: string | null | undefined,
  terminalId: string | null | undefined,
  enabled = true,
) {
  return useQuery({
    queryKey: ["tenants", tenantId, "pos", "activities", terminalId],
    queryFn: (): Promise<PosActivityList> =>
      fetchPosActivities(tenantId as string, terminalId as string),
    enabled: Boolean(tenantId && terminalId && enabled),
    retry: false,
  });
}

export function usePosCategories(tenantId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ["tenants", tenantId, "pos", "categories"],
    queryFn: () => fetchPosCategories(tenantId as string),
    enabled: Boolean(tenantId && enabled),
    retry: false,
  });
}

export function useCreatePosSale(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { successMessage: "Sale completed" },
    mutationFn: (input: CreateSaleInput) => createPosSale(tenantId as string, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "sales"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "shifts"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "discount-allowance"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "loyalty"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "customers"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "customer-profile"],
      });
    },
  });
}

export function usePosSale(tenantId: string | null | undefined, saleId: string | null | undefined) {
  return useQuery({
    queryKey: ["tenants", tenantId, "pos", "sales", saleId],
    queryFn: () => fetchPosSale(tenantId as string, saleId as string),
    enabled: Boolean(tenantId && saleId),
    retry: false,
  });
}

export function useCreatePosExternalSale(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { successMessage: "Sale recorded" },
    mutationFn: (input: CreateExternalSaleInput) =>
      createPosExternalSale(tenantId as string, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "sales"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "customers"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "customer-profile"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "loyalty"],
      });
    },
  });
}

export function useRecordPosSalePayment(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { successMessage: "Payment recorded" },
    mutationFn: (vars: { saleId: string; input: RecordSalePaymentInput }) =>
      recordPosSalePayment(tenantId as string, vars.saleId, vars.input),
    onSuccess: (_data, vars) => {
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "sales"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "customers"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "shifts"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "customer-profile"],
      });
    },
  });
}

export function useRecordPosCustomerPayment(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { successMessage: "Payment recorded" },
    mutationFn: (vars: { customerId: string; input: RecordCustomerPaymentInput }) =>
      recordPosCustomerPayment(tenantId as string, vars.customerId, vars.input),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "sales"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "customers"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "shifts"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "customer-profile"],
      });
    },
  });
}

export function useVoidPosSale(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { successMessage: "Sale voided — stock restored" },
    mutationFn: (vars: { saleId: string; reason?: string }) =>
      voidPosSale(tenantId as string, vars.saleId, vars.reason),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "pos", "sales"] });
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "inventory"] });
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "pos", "loyalty"] });
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "customers"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "customer-profile"],
      });
    },
  });
}

export function usePosSuppliers(
  tenantId: string | null | undefined,
  params?: { search?: string; filter?: string; page?: number; per_page?: number },
) {
  return useQuery({
    queryKey: ["tenants", tenantId, "pos", "suppliers", params],
    queryFn: () => fetchPosSuppliers(tenantId as string, params),
    enabled: Boolean(tenantId),
    retry: false,
    placeholderData: keepPreviousData,
  });
}

export function useCreatePosSupplier(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateSupplierInput) => createPosSupplier(tenantId as string, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "suppliers"],
      });
    },
  });
}

export function usePosSupplierProfile(
  tenantId: string | null | undefined,
  supplierId: string | null | undefined,
) {
  return useQuery({
    queryKey: ["tenants", tenantId, "pos", "suppliers", supplierId],
    queryFn: () => fetchPosSupplierProfile(tenantId as string, supplierId as string),
    enabled: Boolean(tenantId && supplierId),
    retry: false,
  });
}

export function useUpdatePosSupplier(
  tenantId: string | null | undefined,
  supplierId: string | null | undefined,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: Partial<CreateSupplierInput>) =>
      updatePosSupplier(tenantId as string, supplierId as string, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "suppliers"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "suppliers", supplierId],
      });
    },
  });
}

export function usePosSummary(tenantId: string | null | undefined) {
  return useQuery({
    queryKey: ["tenants", tenantId, "pos", "summary"],
    queryFn: () => fetchPosSummary(tenantId as string),
    enabled: Boolean(tenantId),
    retry: false,
    refetchInterval: 60_000,
  });
}

export function usePosDailySummary(tenantId: string | null | undefined, date?: string) {
  return useQuery({
    queryKey: ["tenants", tenantId, "pos", "daily-summary", date ?? "today"],
    queryFn: () => fetchPosDailySummary(tenantId as string, date),
    enabled: Boolean(tenantId),
    retry: false,
  });
}

export function usePosCashDifferences(
  tenantId: string | null | undefined,
  filters?: {
    user_id?: string;
    type?: "overage" | "shortage";
    status?: "pending" | "approved" | "rejected" | "redeemed";
    date_from?: string;
    date_to?: string;
    page?: number;
    per_page?: number;
  },
) {
  return useQuery({
    queryKey: ["tenants", tenantId, "pos", "cash-differences", filters],
    queryFn: () => fetchPosCashDifferences(tenantId as string, filters),
    enabled: Boolean(tenantId),
    retry: false,
    placeholderData: keepPreviousData,
  });
}

export function useApprovePosCashDifference(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (differenceId: string) =>
      approvePosCashDifference(tenantId as string, differenceId),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "cash-differences"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "cashier-performance"],
      });
    },
  });
}

export function useRejectPosCashDifference(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ differenceId, reason }: { differenceId: string; reason: string }) =>
      rejectPosCashDifference(tenantId as string, differenceId, reason),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "cash-differences"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "cashier-performance"],
      });
    },
  });
}

export function useRedeemPosCashDifference(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      differenceId,
      resolution_method,
      resolution_note,
    }: {
      differenceId: string;
      resolution_method: string;
      resolution_note: string;
    }) => redeemPosCashDifference(tenantId as string, differenceId, { resolution_method, resolution_note }),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "cash-differences"],
      });
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "cashier-performance"],
      });
    },
  });
}

export function usePosCashierPerformance(
  tenantId: string | null | undefined,
  dateFrom?: string,
  dateTo?: string,
) {
  return useQuery({
    queryKey: ["tenants", tenantId, "pos", "cashier-performance", dateFrom, dateTo],
    queryFn: () => fetchPosCashierPerformance(tenantId as string, dateFrom, dateTo),
    enabled: Boolean(tenantId),
    retry: false,
  });
}

export function usePosPurchases(
  tenantId: string | null | undefined,
  params?: { status?: string; search?: string; page?: number; per_page?: number },
) {
  return useQuery({
    queryKey: ["tenants", tenantId, "pos", "purchases", params],
    queryFn: () => fetchPosPurchases(tenantId as string, params),
    enabled: Boolean(tenantId),
    retry: false,
    placeholderData: keepPreviousData,
  });
}

export function useCreatePosPurchase(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreatePurchaseInput) => createPosPurchase(tenantId as string, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "purchases"],
      });
    },
  });
}
export function usePosCustomers(
  tenantId: string | null | undefined,
  params?: {
    search?: string;
    filter?: string;
    sort?: string;
    over_limit?: boolean;
    page?: number;
    per_page?: number;
  },
) {
  return useQuery({
    queryKey: ["tenants", tenantId, "pos", "customers", params],
    queryFn: () => fetchPosCustomers(tenantId as string, params),
    enabled: Boolean(tenantId),
    retry: false,
    placeholderData: keepPreviousData,
  });
}

export function usePosCustomerStatement(
  tenantId: string | null | undefined,
  customerId: string | null | undefined,
  range?: { from?: string; to?: string },
  enabled = true,
) {
  return useQuery({
    queryKey: [
      "tenants",
      tenantId,
      "pos",
      "customer-statement",
      customerId ?? "",
      range?.from ?? "",
      range?.to ?? "",
    ],
    queryFn: () => fetchPosCustomerStatement(tenantId as string, customerId as string, range),
    enabled: Boolean(tenantId && customerId) && enabled,
    retry: false,
  });
}

export function usePosCustomerProfile(
  tenantId: string | null | undefined,
  customerId: string | null | undefined,
) {
  return useQuery({
    queryKey: ["tenants", tenantId, "pos", "customer-profile", customerId ?? ""],
    queryFn: () => fetchPosCustomerProfile(tenantId as string, customerId as string),
    enabled: Boolean(tenantId && customerId),
    retry: false,
  });
}

export function useCreatePosCustomer(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateCustomerInput) => createPosCustomer(tenantId as string, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "pos", "customers"] });
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "pos", "loyalty"] });
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "customer-profile"],
      });
    },
  });
}

export function useUpdatePosCustomer(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { successMessage: "Customer updated" },
    mutationFn: (vars: { customerId: string; input: UpdateCustomerInput }) =>
      updatePosCustomer(tenantId as string, vars.customerId, vars.input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "pos", "customers"] });
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "pos", "loyalty"] });
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "customer-profile"],
      });
    },
  });
}

export function usePosLoyalty(tenantId: string | null | undefined) {
  return useQuery({
    queryKey: ["tenants", tenantId, "pos", "loyalty"],
    queryFn: () => fetchPosLoyalty(tenantId as string),
    enabled: Boolean(tenantId),
    retry: false,
  });
}

export function useUpdatePosLoyaltyConfig(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { successMessage: "Loyalty programme updated" },
    mutationFn: (input: PosLoyaltyConfig) => updatePosLoyaltyConfig(tenantId as string, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "pos", "loyalty"] });
    },
  });
}

export function useAdjustPosLoyaltyPoints(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { successMessage: "Points adjusted" },
    mutationFn: (vars: { customerId: string; points: number; note?: string }) =>
      adjustPosLoyaltyPoints(tenantId as string, vars.customerId, {
        points: vars.points,
        note: vars.note,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "pos", "loyalty"] });
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "pos", "customers"] });
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "customer-profile"],
      });
    },
  });
}

export function usePosReturns(
  tenantId: string | null | undefined,
  params?: { sale_id?: string; page?: number; per_page?: number },
) {
  return useQuery({
    queryKey: ["tenants", tenantId, "pos", "returns", params],
    queryFn: () => fetchPosReturns(tenantId as string, params),
    enabled: Boolean(tenantId),
    retry: false,
    placeholderData: keepPreviousData,
  });
}

export function useCreatePosReturn(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { successMessage: "Return recorded" },
    mutationFn: (input: CreateReturnInput) => createPosReturn(tenantId as string, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "pos", "returns"] });
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "pos", "sales"] });
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "pos", "shifts"] });
    },
  });
}

export function usePosTransfers(
  tenantId: string | null | undefined,
  params?: { status?: string; search?: string; page?: number; per_page?: number },
) {
  return useQuery({
    queryKey: ["tenants", tenantId, "pos", "transfers", params],
    queryFn: () => fetchPosTransfers(tenantId as string, params),
    enabled: Boolean(tenantId),
    retry: false,
    placeholderData: keepPreviousData,
  });
}

export function useCreatePosTransfer(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { successMessage: "Transfer created" },
    mutationFn: (input: CreateTransferInput) => createPosTransfer(tenantId as string, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "pos", "transfers"] });
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "inventory"] });
    },
  });
}

export function useUpdatePosPurchase(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { successMessage: "Purchase order updated" },
    mutationFn: (vars: { purchaseId: string; input: CreatePurchaseInput }) =>
      updatePosPurchase(tenantId as string, vars.purchaseId, vars.input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "pos", "purchases"] });
    },
  });
}

export function useDeletePosPurchase(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { successMessage: "Purchase order deleted" },
    mutationFn: (purchaseId: string) => deletePosPurchase(tenantId as string, purchaseId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "pos", "purchases"] });
    },
  });
}

export function useReceivePosPurchase(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { successMessage: "Purchase received — stock updated" },
    mutationFn: (purchaseId: string) => receivePosPurchase(tenantId as string, purchaseId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "pos", "purchases"] });
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "inventory"] });
    },
  });
}

export function useReceivePosTransfer(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    meta: { successMessage: "Transfer received" },
    mutationFn: (transferId: string) => receivePosTransfer(tenantId as string, transferId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "pos", "transfers"] });
      void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "inventory"] });
    },
  });
}

function invalidateDiscountQueries(
  queryClient: ReturnType<typeof useQueryClient>,
  tenantId: string | undefined,
) {
  void queryClient.invalidateQueries({
    queryKey: ["tenants", tenantId, "pos", "discount-requests"],
  });
  void queryClient.invalidateQueries({
    queryKey: ["tenants", tenantId, "pos", "discount-policies"],
  });
  void queryClient.invalidateQueries({
    queryKey: ["tenants", tenantId, "pos", "discount-allowance"],
  });
  void queryClient.invalidateQueries({
    queryKey: ["tenants", tenantId, "pos", "discount-limits"],
  });
  void queryClient.invalidateQueries({ queryKey: ["tenants", tenantId, "pos", "sales"] });
}

export function usePosDiscountAllowance(
  tenantId: string | null | undefined,
  terminalId: string | null | undefined,
  enabled = true,
) {
  return useQuery({
    queryKey: ["tenants", tenantId, "pos", "discount-allowance", terminalId],
    queryFn: () => fetchPosDiscountAllowance(tenantId as string, terminalId as string),
    enabled: Boolean(tenantId && terminalId && enabled),
    retry: false,
  });
}

export function usePosDiscountRequests(
  tenantId: string | null | undefined,
  filters: { status?: string; scope?: string; terminal_id?: string } = {},
  enabled = true,
  refetchInterval?: number,
) {
  return useQuery({
    queryKey: ["tenants", tenantId, "pos", "discount-requests", filters],
    queryFn: () => fetchPosDiscountRequests(tenantId as string, filters),
    enabled: Boolean(tenantId && enabled),
    retry: false,
    refetchInterval,
  });
}

export function usePosDiscountLimits(tenantId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ["tenants", tenantId, "pos", "discount-limits"],
    queryFn: () => fetchPosDiscountLimits(tenantId as string),
    enabled: Boolean(tenantId && enabled),
    retry: false,
  });
}

export function useUpdatePosDiscountLimits(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (itemLimitPercent: number | null) =>
      updatePosDiscountLimits(tenantId as string, itemLimitPercent),
    onSuccess: () =>
      void queryClient.invalidateQueries({
        queryKey: ["tenants", tenantId, "pos", "discount-limits"],
      }),
  });
}

export function usePosDiscountPolicies(tenantId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ["tenants", tenantId, "pos", "discount-policies"],
    queryFn: () => fetchPosDiscountPolicies(tenantId as string),
    enabled: Boolean(tenantId && enabled),
    retry: false,
  });
}

export function useCreatePosDiscountRequest(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateDiscountRequestInput) =>
      createPosDiscountRequest(tenantId as string, input),
    onSuccess: () => invalidateDiscountQueries(queryClient, tenantId),
  });
}

export function useApprovePosDiscountRequest(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (requestId: string) => approvePosDiscountRequest(tenantId as string, requestId),
    onSuccess: () => invalidateDiscountQueries(queryClient, tenantId),
  });
}

export function useRejectPosDiscountRequest(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ requestId, reason }: { requestId: string; reason?: string }) =>
      rejectPosDiscountRequest(tenantId as string, requestId, reason),
    onSuccess: () => invalidateDiscountQueries(queryClient, tenantId),
  });
}

export function useCancelPosDiscountRequest(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (requestId: string) => cancelPosDiscountRequest(tenantId as string, requestId),
    onSuccess: () => invalidateDiscountQueries(queryClient, tenantId),
  });
}

export function useCreatePosDiscountPolicy(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: SaveDiscountPolicyInput) =>
      createPosDiscountPolicy(tenantId as string, input),
    onSuccess: () => invalidateDiscountQueries(queryClient, tenantId),
  });
}

export function useUpdatePosDiscountPolicy(tenantId: string | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      policyId,
      input,
    }: {
      policyId: string;
      input: Partial<SaveDiscountPolicyInput> & { status?: "active" | "inactive" };
    }) => updatePosDiscountPolicy(tenantId as string, policyId, input),
    onSuccess: () => invalidateDiscountQueries(queryClient, tenantId),
  });
}

const FRAUD_QUERY_KEY = (tenantId: string | null | undefined) =>
  ["tenants", tenantId, "pos", "fraud-incidents"] as const;

export function usePosFraudIncidents(
  tenantId: string | null | undefined,
  filters: PosFraudFilters = {},
  enabled = true,
) {
  return useQuery({
    queryKey: [...FRAUD_QUERY_KEY(tenantId), filters],
    queryFn: () => fetchPosFraudIncidents(tenantId as string, filters),
    enabled: Boolean(tenantId && enabled),
    retry: false,
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  });
}

function useFraudIncidentMutation<TVariables>(
  tenantId: string | undefined,
  mutationFn: (variables: TVariables) => Promise<unknown>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: FRAUD_QUERY_KEY(tenantId) });
    },
  });
}

export function useAcknowledgePosFraudIncident(tenantId: string | undefined) {
  return useFraudIncidentMutation(tenantId, (incidentId: string) =>
    acknowledgePosFraudIncident(tenantId as string, incidentId),
  );
}

export function useResolvePosFraudIncident(tenantId: string | undefined) {
  return useFraudIncidentMutation(
    tenantId,
    ({ incidentId, note }: { incidentId: string; note?: string }) =>
      resolvePosFraudIncident(tenantId as string, incidentId, note),
  );
}

export function useDismissPosFraudIncident(tenantId: string | undefined) {
  return useFraudIncidentMutation(
    tenantId,
    ({ incidentId, note }: { incidentId: string; note?: string }) =>
      dismissPosFraudIncident(tenantId as string, incidentId, note),
  );
}
