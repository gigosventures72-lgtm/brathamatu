import { z } from "zod";
import { api } from "./client";

const nullableString = z.string().nullable().optional();

export const posProductOptionSchema = z.object({
  id: z.string(),
  label: z.string(),
  price: z.number(),
});
export type PosProductOption = z.infer<typeof posProductOptionSchema>;

export const posTerminalSchema = z.object({
  id: z.string(),
  name: z.string(),
  branch_id: nullableString,
  device_id: nullableString,
  status: z.enum(["active", "inactive", "maintenance"]),
  profile_key: z.string().optional(),
  profile_settings: z
    .union([z.record(z.string(), z.unknown()), z.array(z.unknown())])
    .nullable()
    .optional(),
  cart_mode: z.string().optional(),
  activity_context_required: z.boolean().default(false),
  activities: z
    .array(
      z.object({
        id: z.string(),
        name: z.string(),
        is_primary: z.boolean(),
        assigned: z.boolean().default(false),
      }),
    )
    .default([]),
  operating_hours: z
    .object({
      enabled: z.boolean(),
      open: z.boolean(),
      timezone: z.string(),
      now: z.string(),
      opens_at: nullableString,
      closes_at: nullableString,
      message: z.string(),
    })
    .optional(),
  mpesa_stk: z
    .object({
      configured: z.boolean(),
      environment: z.string(),
      transaction_type: z.string(),
      shortcode: nullableString.optional(),
      account_reference: nullableString.optional(),
    })
    .optional(),
  current_shift: z
    .object({
      id: z.string(),
      status: z.string(),
      opened_at: nullableString,
    })
    .nullable()
    .optional(),
  created_at: nullableString,
});
export type PosTerminal = z.infer<typeof posTerminalSchema>;

export const posShiftSchema = z.object({
  id: z.string(),
  terminal_id: z.string(),
  terminal_name: nullableString,
  opened_by: nullableString,
  opened_by_id: nullableString,
  closed_by: nullableString,
  opening_float: z.number(),
  expected_cash: z.number(),
  actual_cash: z.number().nullable(),
  cash_variance: z.number().nullable(),
  status: z.enum(["open", "closed", "reconciled"]),
  opened_at: nullableString,
  closed_at: nullableString,
  reconciled_at: nullableString,
  total_sales: z.number(),
  total_cash_sales: z.number(),
  created_at: nullableString,
});
export type PosShift = z.infer<typeof posShiftSchema>;

export const posSaleItemSchema = z.object({
  id: z.string(),
  product_name: z.string(),
  sku: nullableString,
  barcode: nullableString,
  image_url: nullableString,
  quantity: z.number(),
  unit: z.string(),
  unit_price: z.number(),
  cost_price: z.number().nullable().default(null),
  price_overridden: z.boolean().default(false),
  price_type: z.enum(["standard", "second"]).default("standard"),
  line_total: z.number(),
  tax_amount: z.number(),
  discount_amount: z.number(),
  options: z.array(posProductOptionSchema).default([]),
});
export type PosSaleItem = z.infer<typeof posSaleItemSchema>;

export const posSalePaymentSchema = z.object({
  id: z.string(),
  method: z.enum(["cash", "mpesa", "card", "credit"]),
  mpesa_channel: z.enum(["stk", "paybill", "till"]).nullable().optional(),
  collection_type: nullableString.optional(),
  amount: z.number(),
  reference: nullableString,
  status: z.string().optional(),
  provider_reference: nullableString,
  phone: nullableString.optional(),
});
export type PosSalePayment = z.infer<typeof posSalePaymentSchema>;

export const posSaleSchema = z.object({
  id: z.string(),
  reference: z.string(),
  receipt_number: nullableString,
  source: z.string().optional(),
  channel: nullableString.optional(),
  external_reference: nullableString.optional(),
  terminal_id: nullableString,
  terminal_name: nullableString,
  branch_name: nullableString.optional(),
  activity_id: nullableString,
  activity_name: nullableString,
  shift_id: nullableString,
  user: nullableString,
  customer: nullableString,
  customer_id: nullableString.optional(),
  due_date: nullableString.optional(),
  is_overdue: z.boolean().optional(),
  overdue_days: z.number().optional(),
  status: z.string(),
  subtotal: z.number(),
  tax_amount: z.number(),
  discount_amount: z.number(),
  loyalty_discount_amount: z.number().default(0),
  loyalty_points_redeemed: z.number().default(0),
  loyalty_points_earned: z.number().default(0),
  total_amount: z.number(),
  cost_total: z.number().default(0),
  profit_amount: z.number().default(0),
  has_cost: z.boolean().default(false),
  cost_complete: z.boolean().default(false),
  amount_paid: z.number().optional(),
  balance_due: z.number().optional(),
  payment_status: z.string().optional(),
  currency: z.string(),
  payment_method: nullableString,
  cash_tendered: z.number().nullable(),
  cash_change: z.number().nullable(),
  payments: z.array(posSalePaymentSchema).default([]),
  notes: nullableString,
  profile_context: z.record(z.string(), z.unknown()).nullable().optional(),
  discount_request_id: nullableString,
  discount_reason: nullableString,
  used_second_price: z.boolean().default(false),
  mpesa: z
    .object({
      status: z.string(),
      message: z.string().optional(),
      checkout_request_id: z.string().optional(),
      payment_id: z.string().optional(),
      amount: z.number().optional(),
      pushes: z.array(z.record(z.string(), z.unknown())).optional(),
    })
    .nullable()
    .optional(),
  created_at: nullableString,
  items: z.array(posSaleItemSchema).default([]),
  receipt: z
    .object({
      receipt_number: z.string(),
      type: z.string(),
      amount: z.number(),
      printed: z.boolean(),
    })
    .nullable()
    .optional(),
});
export type PosSale = z.infer<typeof posSaleSchema>;

export const posProductVariantSchema = z.object({
  id: z.string(),
  name: nullableString,
  sku: z.string(),
  status: z.string(),
  base_unit: nullableString,
  attributes: z.record(z.string(), z.unknown()).default({}),
  barcodes: z
    .array(
      z.object({
        id: z.string(),
        barcode: z.string(),
        type: z.string(),
        is_primary: z.boolean(),
      }),
    )
    .default([]),
  barcode: nullableString,
  selling_price: z.number().nullable(),
  second_price: z.number().nullable().default(null),
});
export type PosProductVariant = z.infer<typeof posProductVariantSchema>;

export const posProductSchema = z.object({
  id: z.string(),
  name: z.string(),
  image_url: nullableString,
  brand: nullableString,
  category: z.object({ id: z.string(), name: z.string() }).nullable(),
  description: nullableString,
  tracking_mode: z.string().nullable().optional(),
  pos_options: z.array(posProductOptionSchema).default([]),
  status: z.string(),
  sku: nullableString,
  barcode: nullableString,
  base_unit: nullableString,
  variants_count: z.number(),
  cost_price: z.number().nullable().optional(),
  variants: z.array(posProductVariantSchema),
});
export type PosProduct = z.infer<typeof posProductSchema>;

export const posActivitySchema = z.object({
  id: z.string(),
  name: z.string(),
  is_primary: z.boolean(),
  assigned_to_terminal: z.boolean().default(false),
});
export type PosActivity = z.infer<typeof posActivitySchema>;

export const posActivityListSchema = z.object({
  terminal_id: z.string(),
  default_activity_id: nullableString,
  selection_required: z.boolean().default(false),
  activities: z.array(posActivitySchema).default([]),
});
export type PosActivityList = z.infer<typeof posActivityListSchema>;

export const posProductSearchSchema = z.object({
  products: z.array(posProductSchema),
  pagination: z.object({
    current_page: z.number(),
    per_page: z.number(),
    total: z.number(),
    last_page: z.number(),
  }),
  terminal_id: nullableString,
  branch_id: nullableString,
  activity: z
    .object({ id: z.string(), name: z.string(), is_primary: z.boolean() })
    .nullable()
    .optional(),
  activities: z.array(posActivitySchema).default([]),
  activity_selection_required: z.boolean().default(false),
});
export type PosProductSearch = z.infer<typeof posProductSearchSchema>;

export const posCategorySchema = z.object({
  id: z.string(),
  parent_id: nullableString,
  name: z.string(),
  products_count: z.number(),
});
export type PosCategory = z.infer<typeof posCategorySchema>;

export const posSupplierSchema = z.object({
  id: z.string(),
  name: z.string(),
  contact_person: nullableString,
  phone: nullableString,
  email: nullableString,
  address: nullableString,
  tax_pin: nullableString,
  active: z.boolean(),
  portal_access: z.boolean().optional(),
  created_at: nullableString,
});
export type PosSupplier = z.infer<typeof posSupplierSchema>;

export const posSupplierProfilePurchaseItemSchema = z.object({
  product_name: z.string(),
  sku: z.string().nullable().optional(),
  quantity: z.number(),
  unit: z.string().nullable().optional(),
  unit_cost: z.number(),
  line_total: z.number(),
});
export type PosSupplierProfilePurchaseItem = z.infer<typeof posSupplierProfilePurchaseItemSchema>;

export const posSupplierProfilePurchaseSchema = z.object({
  id: z.string(),
  reference: z.string(),
  status: z.string(),
  subtotal: z.number(),
  tax_amount: z.number(),
  total_amount: z.number(),
  currency: z.string(),
  notes: z.string().nullable().optional(),
  created_at: nullableString,
  items: z.array(posSupplierProfilePurchaseItemSchema),
});
export type PosSupplierProfilePurchase = z.infer<typeof posSupplierProfilePurchaseSchema>;

export const posSupplierProfileSchema = z.object({
  supplier: posSupplierSchema,
  purchases: z.array(posSupplierProfilePurchaseSchema),
  stats: z.object({
    total_orders: z.number(),
    total_purchases: z.number(),
    open_orders: z.number(),
  }),
});
export type PosSupplierProfile = z.infer<typeof posSupplierProfileSchema>;

export const posDailySummaryShiftSchema = z.object({
  shift_id: z.string(),
  opened_by: z.string().nullable().optional(),
  closed_by: z.string().nullable().optional(),
  opened_at: nullableString,
  closed_at: nullableString,
  status: z.string(),
  reconciled_at: nullableString,
  opening_float: z.number(),
  expected_cash: z.number(),
  actual_cash: z.number().nullable().optional(),
  cash_variance: z.number().nullable().optional(),
  cash_sales: z.number(),
  cash_collections: z.number(),
  card_sales: z.number(),
  card_collections: z.number(),
  mpesa_sales: z.number(),
  mpesa_collections: z.number(),
  cash_refunds: z.number(),
  total_sales: z.number(),
  transaction_count: z.number(),
  return_count: z.number(),
  variance_explanation: z.string().nullable().optional(),
  sales_by_user: z.array(
    z.object({
      user_id: z.string().nullable().optional(),
      user_name: z.string(),
      sale_count: z.number(),
      total_amount: z.number(),
      cash_amount: z.number(),
      mpesa_amount: z.number(),
      card_amount: z.number(),
    }),
  ),
  top_products: z.array(
    z.object({
      product_name: z.string(),
      quantity: z.number(),
      total_amount: z.number(),
    }),
  ),
});
export type PosDailySummaryShift = z.infer<typeof posDailySummaryShiftSchema>;

export const posDailySummaryTerminalSchema = z.object({
  terminal_id: z.string(),
  terminal_name: z.string(),
  shifts: z.array(posDailySummaryShiftSchema),
  totals: z.object({
    total_sales: z.number(),
    total_cash_sales: z.number(),
    total_mpesa_sales: z.number(),
    total_card_sales: z.number(),
    total_cash_collections: z.number(),
    total_mpesa_collections: z.number(),
    total_card_collections: z.number(),
    total_returns: z.number(),
    total_transactions: z.number(),
    total_variance: z.number(),
    shifts_count: z.number(),
  }),
});
export type PosDailySummaryTerminal = z.infer<typeof posDailySummaryTerminalSchema>;

export const posDailySummarySchema = z.object({
  date: z.string(),
  terminals: z.array(posDailySummaryTerminalSchema),
  grand_totals: z.object({
    total_sales: z.number(),
    total_cash_sales: z.number(),
    total_mpesa_sales: z.number(),
    total_card_sales: z.number(),
    total_cash_collections: z.number(),
    total_mpesa_collections: z.number(),
    total_card_collections: z.number(),
    total_returns: z.number(),
    total_transactions: z.number(),
    total_variance: z.number(),
    terminals_with_variance: z.number(),
  }),
});
export type PosDailySummary = z.infer<typeof posDailySummarySchema>;

export const posCashDifferenceSchema = z.object({
  id: z.string(),
  shift_id: z.string().nullable().optional(),
  terminal_name: z.string().nullable().optional(),
  user_id: z.string().nullable().optional(),
  user_name: z.string().nullable().optional(),
  type: z.enum(["overage", "shortage"]),
  amount: z.number(),
  expected_amount: z.number(),
  actual_amount: z.number(),
  variance: z.number(),
  reason: z.string().nullable().optional(),
  explanation: z.string().nullable().optional(),
  status: z.enum(["pending", "approved", "rejected", "redeemed"]),
  approved_by: z.string().nullable().optional(),
  approved_at: nullableString,
  resolution_method: z.string().nullable().optional(),
  resolution_note: z.string().nullable().optional(),
  redeemed_by: z.string().nullable().optional(),
  redeemed_at: nullableString,
  created_at: nullableString,
});
export type PosCashDifference = z.infer<typeof posCashDifferenceSchema>;

export const posCashierPerformanceSchema = z.object({
  user_id: z.string().nullable().optional(),
  user_name: z.string(),
  total_differences: z.number(),
  overage_count: z.number(),
  shortage_count: z.number(),
  total_overage_amount: z.number(),
  total_shortage_amount: z.number(),
  net_variance: z.number(),
  pending_count: z.number(),
  approved_count: z.number(),
  rejected_count: z.number(),
  redeemed_count: z.number().optional(),
  last_difference_at: nullableString,
});
export type PosCashierPerformance = z.infer<typeof posCashierPerformanceSchema>;

export const posSummarySchema = z.object({
  today: z.object({
    date: z.string(),
    sales_total: z.number(),
    transaction_count: z.number(),
    cash_sales: z.number(),
    mpesa_sales: z.number(),
    card_sales: z.number(),
    credit_sales: z.number(),
    cash_collections: z.number(),
    mpesa_collections: z.number(),
    card_collections: z.number(),
    returns_total: z.number(),
    cash_refunds: z.number(),
    discounts_total: z.number().default(0),
    discounted_sales: z.number().default(0),
  }),
  receivables: z.object({
    debtor_count: z.number(),
    total_outstanding: z.number(),
    customers_in_credit: z.number(),
    top_debtors: z.array(
      z.object({
        id: nullableString,
        name: z.string(),
        phone: nullableString,
        email: nullableString,
        balance: z.number(),
      }),
    ),
  }),
  pending: z.object({
    purchase_orders: z.number(),
    purchase_orders_total: z.number(),
    discount_requests: z.number(),
    cash_differences: z.number(),
    open_shifts: z.number(),
  }),
  analytics: z.object({
    trend_7d: z.array(
      z.object({
        date: z.string(),
        sales_total: z.number(),
        transaction_count: z.number(),
      }),
    ),
    top_products: z.array(
      z.object({
        product_name: z.string(),
        quantity: z.number(),
        total_amount: z.number(),
      }),
    ),
  }),
});
export type PosSummary = z.infer<typeof posSummarySchema>;

// ---- input schemas ----

export const createTerminalInputSchema = z.object({
  name: z.string().min(1, "Terminal name is required").max(200),
  branch_id: z.string().min(1).optional(),
  device_id: z.string().max(100).optional(),
  profile_key: z
    .enum([
      "general",
      "retail",
      "restaurant",
      "wholesale",
      "salon",
      "hardware",
      "pharmacy",
      "hotel",
      "fuel",
    ])
    .optional(),
  profile_settings: z.record(z.string(), z.unknown()).optional(),
  industry_category_slug: z.string().max(120).optional(),
  cart_mode: z.enum(["retail", "table", "order", "sales_invoice", "appointment"]).optional(),
  status: z.enum(["active", "inactive", "maintenance"]).optional(),
});
export type CreateTerminalInput = z.infer<typeof createTerminalInputSchema>;

export const openShiftInputSchema = z.object({
  opening_float: z.number().min(0).optional(),
  notes: z.string().max(1000).optional(),
  idempotency_key: z.string().max(200).optional(),
});
export type OpenShiftInput = z.infer<typeof openShiftInputSchema>;

export const closeShiftInputSchema = z.object({
  actual_cash: z.number().min(0),
  notes: z.string().max(1000).optional(),
  variance_reason: z.string().max(500).optional(),
  variance_explanation: z.string().max(2000).optional(),
});
export type CloseShiftInput = z.infer<typeof closeShiftInputSchema>;

export const createSaleItemInputSchema = z.object({
  variant_id: z.string().min(1),
  batch_id: z.string().min(1).optional(),
  barcode: z.string().max(100).optional(),
  quantity: z.number().positive("Quantity must be greater than zero"),
  options: z.array(z.string().max(80)).max(30).optional(),
  tax_amount: z.number().min(0).optional(),
  discount_amount: z.number().min(0).optional(),
  unit_price: z.number().positive().optional(),
  price_type: z.enum(["standard", "second"]).optional(),
});
export type CreateSaleItemInput = z.infer<typeof createSaleItemInputSchema>;

export const createSaleInputSchema = z.object({
  terminal_id: z.string().min(1),
  activity_id: z.string().min(1).optional(),
  discount_request_id: z.string().min(1).optional(),
  idempotency_key: z.string().max(200).optional(),
  profile_context: z.record(z.string(), z.unknown()).optional(),
  customer_id: z.string().min(1).optional(),
  sale_discount_amount: z.number().min(0).optional(),
  loyalty_redeem_points: z.number().int().min(0).optional(),
  payment_method: z.enum(["cash", "mpesa", "card", "mixed"]).optional(),
  cash_tendered: z.number().min(0).optional(),
  mpesa_phone: z.string().max(30).optional(),
  mpesa_channel: z.enum(["stk", "paybill", "till"]).optional(),
  mpesa_reference: z.string().max(100).optional(),
  payments: z
    .array(
      z.object({
        method: z.enum(["cash", "mpesa", "card"]),
        amount: z.number().positive(),
        reference: z.string().max(100).optional(),
        mpesa_channel: z.enum(["stk", "paybill", "till"]).optional(),
      }),
    )
    .min(2)
    .optional(),
  currency: z.string().length(3).optional(),
  notes: z.string().max(1000).optional(),
  items: z.array(createSaleItemInputSchema).min(1, "At least one item is required"),
});
export type CreateSaleInput = z.infer<typeof createSaleInputSchema>;

export const externalSaleItemInputSchema = z.object({
  variant_id: z.string().min(1),
  quantity: z.number().positive("Quantity must be greater than zero"),
  unit_price: z.number().positive().optional(),
  discount_amount: z.number().min(0).optional(),
  price_type: z.enum(["standard", "second"]).optional(),
});
export type ExternalSaleItemInput = z.infer<typeof externalSaleItemInputSchema>;

export const createExternalSaleInputSchema = z.object({
  sold_at: z.string().optional(),
  channel: z.string().max(60).optional(),
  credit_due_date: z.string().optional(),
  branch_id: z.string().min(1).optional(),
  activity_id: z.string().min(1).optional(),
  customer_id: z.string().min(1).optional(),
  external_reference: z.string().max(120).optional(),
  payment_method: z.enum(["cash", "mpesa", "card", "mixed", "credit"]).optional(),
  cash_tendered: z.number().min(0).optional(),
  mpesa_channel: z.enum(["stk", "paybill", "till"]).optional(),
  mpesa_reference: z.string().max(100).optional(),
  payments: z
    .array(
      z.object({
        method: z.enum(["cash", "mpesa", "card", "credit"]),
        amount: z.number().positive(),
        reference: z.string().max(100).optional(),
        mpesa_channel: z.enum(["stk", "paybill", "till"]).optional(),
      }),
    )
    .min(2)
    .optional(),
  tax_amount: z.number().min(0).optional(),
  currency: z.string().length(3).optional(),
  notes: z.string().max(1000).optional(),
  items: z.array(externalSaleItemInputSchema).min(1, "At least one item is required"),
});
export type CreateExternalSaleInput = z.infer<typeof createExternalSaleInputSchema>;

export const recordSalePaymentInputSchema = z.object({
  method: z.enum(["cash", "mpesa", "card"]),
  amount: z.number().positive("Amount must be greater than zero"),
  reference: z.string().max(100).optional(),
  phone: z.string().max(30).optional(),
  mpesa_channel: z.enum(["stk", "paybill", "till"]).optional(),
});
export type RecordSalePaymentInput = z.infer<typeof recordSalePaymentInputSchema>;

export const customerPaymentTenderSchema = z.object({
  method: z.enum(["cash", "mpesa", "card"]),
  amount: z.number().positive("Each tender amount must be greater than zero"),
  reference: z.string().max(100).optional(),
  phone: z.string().max(30).optional(),
  mpesa_channel: z.enum(["stk", "paybill", "till"]).optional(),
});
export type CustomerPaymentTender = z.infer<typeof customerPaymentTenderSchema>;

export const recordCustomerPaymentInputSchema = z
  .object({
    method: z.enum(["cash", "mpesa", "card"]).optional(),
    amount: z.number().positive().optional(),
    reference: z.string().max(100).optional(),
    phone: z.string().max(30).optional(),
    mpesa_channel: z.enum(["stk", "paybill", "till"]).optional(),
    payments: z.array(customerPaymentTenderSchema).min(2).max(3).optional(),
  })
  .refine((value) => (value.payments?.length ? true : Boolean(value.method && value.amount)), {
    message: "Provide a payment method and amount, or a split payment list.",
  });
export type RecordCustomerPaymentInput = z.infer<typeof recordCustomerPaymentInputSchema>;

export const createSupplierInputSchema = z.object({
  name: z.string().min(1, "Supplier name is required").max(200),
  contact_person: z.string().max(200).optional(),
  phone: z.string().max(50).optional(),
  email: z.string().email().optional(),
  address: z.string().max(500).optional(),
  tax_pin: z.string().max(50).optional(),
  notes: z.string().max(1000).optional(),
  active: z.boolean().optional(),
});
export type CreateSupplierInput = z.infer<typeof createSupplierInputSchema>;

export const createPurchaseItemInputSchema = z.object({
  variant_id: z.string().min(1),
  batch_id: z.string().min(1).optional(),
  product_name: z.string().min(1, "Product name is required").max(200),
  sku: z.string().max(100).optional(),
  quantity: z.number().positive("Quantity must be greater than zero"),
  unit: z.string().max(20).optional(),
  unit_cost: z.number().min(0, "Cost must be non-negative"),
});
export type CreatePurchaseItemInput = z.infer<typeof createPurchaseItemInputSchema>;

export const createPurchaseInputSchema = z.object({
  supplier_id: z.string().min(1).optional(),
  branch_id: z.string().min(1).optional(),
  status: z.enum(["ordered", "received", "cancelled"]).optional(),
  subtotal: z.number().min(0).optional(),
  tax_amount: z.number().min(0).optional(),
  total_amount: z.number().min(0).optional(),
  currency: z.string().length(3).optional(),
  notes: z.string().max(1000).optional(),
  items: z.array(createPurchaseItemInputSchema).min(1, "At least one item is required"),
});
export type CreatePurchaseInput = z.infer<typeof createPurchaseInputSchema>;

export const posPurchaseItemSchema = z.object({
  variant_id: nullableString,
  batch_id: nullableString.optional(),
  product_name: z.string(),
  sku: nullableString,
  quantity: z.number(),
  unit: z.string().default("pcs"),
  unit_cost: z.number(),
  line_total: z.number(),
});
export type PosPurchaseItem = z.infer<typeof posPurchaseItemSchema>;

export const posPurchaseSchema = z.object({
  id: z.string(),
  reference: z.string(),
  supplier: nullableString,
  supplier_id: nullableString.optional(),
  supplier_phone: nullableString.optional(),
  user: nullableString,
  branch: nullableString.optional(),
  branch_id: nullableString.optional(),
  activity: nullableString.optional(),
  activity_id: nullableString.optional(),
  status: z.string(),
  source: z.string().optional(),
  subtotal: z.number(),
  tax_amount: z.number(),
  total_amount: z.number(),
  currency: z.string(),
  notes: nullableString.optional(),
  created_at: nullableString,
  items: z.array(posPurchaseItemSchema).default([]),
});
export type PosPurchase = z.infer<typeof posPurchaseSchema>;

export const productPurchaseHistorySchema = z.object({
  purchase_id: z.string(),
  reference: z.string(),
  status: z.string(),
  source: z.string().optional(),
  supplier: nullableString,
  branch: nullableString,
  activity: nullableString,
  recorded_by: nullableString,
  notes: nullableString,
  product_name: z.string(),
  sku: nullableString,
  quantity: z.number(),
  unit: z.string(),
  unit_cost: z.number(),
  line_total: z.number(),
  purchased_at: nullableString,
});
export type ProductPurchaseHistoryEntry = z.infer<typeof productPurchaseHistorySchema>;

export const posCustomerSchema = z.object({
  id: z.string(),
  customer_number: z.string().optional(),
  name: z.string(),
  phone: nullableString,
  email: nullableString,
  address: nullableString,
  loyalty_id: nullableString,
  reward_member: z.boolean().default(false),
  points_balance: z.number().default(0),
  credit_limit: z.number().nullable().optional(),
  credit_balance: z.number().nullable().optional(),
  active: z.boolean(),
  portal_access: z.boolean().optional(),
  notes: nullableString,
  created_at: nullableString,
});
export type PosCustomer = z.infer<typeof posCustomerSchema>;

export const posCustomerPaymentSchema = z.object({
  id: z.string(),
  sale_id: nullableString,
  sale_reference: nullableString,
  method: z.string(),
  mpesa_channel: z.enum(["stk", "paybill", "till"]).nullable().optional(),
  collection_type: nullableString.optional(),
  amount: z.number(),
  reference: nullableString,
  phone: nullableString,
  status: z.string().optional(),
  collected_by: nullableString,
  created_at: nullableString,
});
export type PosCustomerPayment = z.infer<typeof posCustomerPaymentSchema>;

export const posLoyaltyConfigSchema = z.object({
  enabled: z.boolean(),
  earn_amount: z.number(),
  point_value: z.number(),
  min_redeem_points: z.number(),
});
export type PosLoyaltyConfig = z.infer<typeof posLoyaltyConfigSchema>;

export const posLoyaltyOverviewSchema = z.object({
  config: posLoyaltyConfigSchema,
  stats: z.object({
    members: z.number(),
    points_issued: z.number(),
    points_redeemed: z.number(),
    points_outstanding: z.number(),
    outstanding_value: z.number(),
  }),
});
export type PosLoyaltyOverview = z.infer<typeof posLoyaltyOverviewSchema>;

export const posLoyaltyEntrySchema = z.object({
  id: z.string(),
  type: z.string(),
  points: z.number(),
  balance_after: z.number(),
  note: nullableString,
  sale_id: nullableString,
  sale_reference: nullableString,
  created_by: nullableString,
  created_at: nullableString,
});
export type PosLoyaltyEntry = z.infer<typeof posLoyaltyEntrySchema>;

export const posCustomerProfileSchema = z.object({
  customer: posCustomerSchema,
  loyalty: z
    .object({
      config: posLoyaltyConfigSchema,
      entries: z.array(posLoyaltyEntrySchema).default([]),
    })
    .optional(),
  stats: z.object({
    balance: z.number(),
    credit_limit: z.number().nullable(),
    available_credit: z.number().nullable(),
    overdue_balance: z.number(),
    overdue_sales: z.number(),
    open_sales: z.number(),
    total_sales: z.number(),
    lifetime_total: z.number(),
    amount_collected: z.number(),
    oldest_unpaid_at: nullableString,
  }),
  sales: z.array(posSaleSchema).default([]),
  payments: z.array(posCustomerPaymentSchema).default([]),
});
export type PosCustomerProfile = z.infer<typeof posCustomerProfileSchema>;

export const posCustomerPaymentResultSchema = z.object({
  customer_id: z.string(),
  allocated: z.array(z.object({ sale_id: z.string(), amount: z.number() })).default([]),
  unallocated: z.number(),
  balance: z.number(),
  mpesa: z
    .object({
      status: z.string(),
      message: z.string().optional(),
      checkout_request_id: z.string().optional(),
      payment_id: z.string().optional(),
      amount: z.number().optional(),
      pushes: z.array(z.record(z.string(), z.unknown())).optional(),
    })
    .nullable()
    .optional(),
});
export type PosCustomerPaymentResult = z.infer<typeof posCustomerPaymentResultSchema>;

export const posStatementEntrySchema = z.object({
  date: nullableString,
  type: z.enum(["sale", "return", "refund", "payment"]),
  reference: nullableString,
  description: z.string(),
  debit: z.number(),
  credit: z.number(),
  balance: z.number(),
});
export type PosStatementEntry = z.infer<typeof posStatementEntrySchema>;

export const posCustomerStatementSchema = z.object({
  customer: posCustomerSchema,
  currency: z.string(),
  generated_at: nullableString,
  entries: z.array(posStatementEntrySchema).default([]),
  period: z
    .object({
      from: nullableString.optional(),
      to: nullableString.optional(),
      opening_balance: z.number().optional(),
    })
    .optional(),
  totals: z.object({
    billed: z.number(),
    paid: z.number(),
    returned: z.number(),
    closing_balance: z.number(),
  }),
  truncated: z.boolean().optional(),
});
export type PosCustomerStatement = z.infer<typeof posCustomerStatementSchema>;

export const posReturnItemSchema = z.object({
  product_name: z.string(),
  sku: nullableString,
  quantity: z.number(),
  unit: z.string(),
  unit_price: z.number(),
  line_total: z.number(),
});
export const posReturnSchema = z.object({
  id: z.string(),
  reference: z.string(),
  sale_id: nullableString,
  sale_reference: nullableString,
  user: nullableString,
  status: z.string(),
  refund_method: z.string(),
  subtotal: z.number(),
  tax_amount: z.number(),
  total_amount: z.number(),
  currency: z.string(),
  reason: nullableString,
  returned_at: nullableString,
  items: z.array(posReturnItemSchema).default([]),
});
export type PosReturn = z.infer<typeof posReturnSchema>;

export const posTransferItemSchema = z.object({
  product_name: z.string(),
  sku: nullableString,
  quantity: z.number(),
  unit: z.string(),
});
export const posTransferSchema = z.object({
  id: z.string(),
  reference: z.string(),
  from_branch: nullableString,
  to_branch: nullableString,
  user: nullableString,
  status: z.string(),
  notes: nullableString,
  shipped_at: nullableString,
  received_at: nullableString,
  created_at: nullableString,
  items: z.array(posTransferItemSchema).default([]),
});
export type PosTransfer = z.infer<typeof posTransferSchema>;

export const createCustomerInputSchema = z.object({
  name: z.string().min(1, "Customer name is required").max(200),
  phone: z.string().max(50).optional(),
  email: z.string().email().optional(),
  address: z.string().max(500).optional(),
  loyalty_id: z.string().max(100).optional(),
  reward_member: z.boolean().optional(),
  credit_limit: z.number().min(0).optional(),
  notes: z.string().max(1000).optional(),
});
export type CreateCustomerInput = z.infer<typeof createCustomerInputSchema>;

export const updateCustomerInputSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  phone: z.string().max(50).optional(),
  email: z.string().email().optional(),
  address: z.string().max(500).nullable().optional(),
  loyalty_id: z.string().max(100).optional(),
  reward_member: z.boolean().optional(),
  credit_limit: z.number().min(0).nullable().optional(),
  notes: z.string().max(1000).optional(),
  active: z.boolean().optional(),
});
export type UpdateCustomerInput = z.infer<typeof updateCustomerInputSchema>;

export const createReturnInputSchema = z.object({
  sale_id: z.string().min(1),
  refund_method: z.enum(["cash", "mpesa", "card", "none"]).optional(),
  reason: z.string().max(500).optional(),
  notes: z.string().max(1000).optional(),
  items: z
    .array(z.object({ sale_item_id: z.string().min(1), quantity: z.number().positive() }))
    .min(1),
});
export type CreateReturnInput = z.infer<typeof createReturnInputSchema>;

export const createTransferInputSchema = z.object({
  from_branch_id: z.string().min(1),
  to_branch_id: z.string().min(1),
  status: z.enum(["in_transit", "received"]).optional(),
  notes: z.string().max(1000).optional(),
  items: z
    .array(
      z.object({
        variant_id: z.string().min(1),
        quantity: z.number().positive(),
        unit: z.string().max(20).optional(),
      }),
    )
    .min(1),
});
export type CreateTransferInput = z.infer<typeof createTransferInputSchema>;

export const posReconciliationSchema = z.object({
  shift_id: z.string(),
  opening_float: z.number(),
  expected_cash: z.number(),
  actual_cash: z.number().nullable(),
  cash_variance: z.number().nullable(),
  cash_sales: z.number(),
  cash_collections: z.number().optional(),
  card_sales: z.number(),
  card_collections: z.number().optional(),
  mpesa_sales: z.number(),
  mpesa_collections: z.number().optional(),
  total_sales: z.number(),
  transaction_count: z.number(),
  status: z.string(),
  reconciled_at: nullableString,
});
export type PosReconciliation = z.infer<typeof posReconciliationSchema>;

export const posDiscountPolicySchema = z.object({
  id: z.string(),
  name: z.string(),
  status: z.string(),
  discount_scope: z.string(),
  branch_id: nullableString,
  branch_name: nullableString,
  activity_id: nullableString,
  activity_name: nullableString,
  role_slug: nullableString,
  product_category_id: nullableString,
  product_category_name: nullableString,
  product_id: nullableString,
  product_name: nullableString,
  starts_at: nullableString,
  ends_at: nullableString,
  max_percent: z.number().nullable(),
  max_amount: z.number().nullable(),
  requires_approval: z.boolean(),
  approval_threshold: z.number().nullable(),
  priority: z.number(),
});
export type PosDiscountPolicy = z.infer<typeof posDiscountPolicySchema>;

export const posDiscountRequestSchema = z.object({
  id: z.string(),
  terminal_id: nullableString,
  activity_id: nullableString,
  activity_name: nullableString,
  requested_by: nullableString,
  sale_id: nullableString,
  scope: z.string(),
  discount_type: z.string(),
  value: z.number(),
  basis_amount: z.number(),
  discount_amount: z.number(),
  approved_amount: z.number().nullable(),
  variant_id: nullableString,
  variant_name: nullableString,
  reason: z.string(),
  status: z.string(),
  requires_approval: z.boolean(),
  policy: nullableString,
  approved_by: nullableString,
  approved_at: nullableString,
  rejection_reason: nullableString,
  expires_at: nullableString,
  consumed_at: nullableString,
  created_at: nullableString,
});
export type PosDiscountRequest = z.infer<typeof posDiscountRequestSchema>;

export const posDiscountAllowanceSchema = z.object({
  allowed: z.boolean(),
  used: z.boolean(),
  request_id: nullableString,
  sale_reference: nullableString,
  reason: nullableString,
});
export type PosDiscountAllowance = z.infer<typeof posDiscountAllowanceSchema>;

export const posDiscountLimitsSchema = z.object({
  item_limit_percent: z.number().nullable(),
  member_limit_percent: z.number().nullable().optional(),
  effective_item_limit_percent: z.number().nullable().optional(),
});
export type PosDiscountLimits = z.infer<typeof posDiscountLimitsSchema>;

export const createDiscountRequestInputSchema = z.object({
  terminal_id: z.string().min(1),
  activity_id: z.string().min(1).optional(),
  scope: z.enum(["sale", "line"]).optional(),
  discount_type: z.enum(["percentage", "fixed"]).optional(),
  value: z.number().positive("Enter a discount greater than zero"),
  reason: z.string().min(3, "Explain why this discount is needed").max(500),
  variant_id: z.string().min(1).optional(),
  items: z
    .array(
      z.object({
        variant_id: z.string().min(1),
        quantity: z.number().positive(),
        options: z.array(z.string().max(80)).max(30).optional(),
        unit_price: z.number().positive().optional(),
      }),
    )
    .min(1, "Add at least one item before requesting a discount"),
});
export type CreateDiscountRequestInput = z.infer<typeof createDiscountRequestInputSchema>;

export const saveDiscountPolicyInputSchema = z.object({
  name: z.string().min(1, "Policy name is required").max(200),
  status: z.enum(["active", "inactive"]).optional(),
  discount_scope: z.enum(["sale", "line"]).optional(),
  role_slug: z.string().min(1).max(60).nullable().optional(),
  product_id: z.string().min(1).nullable().optional(),
  starts_at: z.string().nullable().optional(),
  ends_at: z.string().nullable().optional(),
  max_percent: z.number().min(0).max(100).nullable().optional(),
  max_amount: z.number().min(0).nullable().optional(),
  requires_approval: z.boolean().optional(),
  approval_threshold: z.number().min(0).nullable().optional(),
  priority: z.number().int().min(0).max(1000).optional(),
});
export type SaveDiscountPolicyInput = z.infer<typeof saveDiscountPolicyInputSchema>;

// ---- API functions ----

export async function fetchPosTerminals(tenantId: string): Promise<PosTerminal[]> {
  return z
    .array(posTerminalSchema)
    .parse(await api.get<unknown>(`/tenants/${tenantId}/pos/terminals`));
}

export async function createPosTerminal(
  tenantId: string,
  input: CreateTerminalInput,
): Promise<PosTerminal> {
  createTerminalInputSchema.parse(input);
  return posTerminalSchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/pos/terminals`, input),
  );
}

export async function updatePosTerminal(
  tenantId: string,
  terminalId: string,
  input: Partial<CreateTerminalInput>,
): Promise<PosTerminal> {
  return posTerminalSchema.parse(
    await api.patch<unknown>(`/tenants/${tenantId}/pos/terminals/${terminalId}`, input),
  );
}

export interface PosShiftPage {
  shifts: PosShift[];
  pagination: { current_page: number; per_page: number; total: number; last_page: number };
}

export async function fetchPosShifts(
  tenantId: string,
  params?: { status?: string; page?: number; per_page?: number },
): Promise<PosShiftPage> {
  const query = new URLSearchParams();
  if (params?.status) query.set("status", params.status);
  if (params?.page) query.set("page", String(params.page));
  if (params?.per_page) query.set("per_page", String(params.per_page));
  const suffix = query.toString() ? `?${query.toString()}` : "";
  const { data, meta } = await api.getWithMeta<unknown>(`/tenants/${tenantId}/pos/shifts${suffix}`);
  const extra = meta as Record<string, unknown> | undefined;
  return {
    shifts: z.array(posShiftSchema).parse(data),
    pagination: {
      current_page: (extra?.current_page as number) ?? 1,
      per_page: (extra?.per_page as number) ?? 50,
      total: (extra?.total as number) ?? 0,
      last_page: (extra?.last_page as number) ?? 1,
    },
  };
}

export async function openPosShift(
  tenantId: string,
  terminalId: string,
  input: OpenShiftInput,
): Promise<PosShift> {
  openShiftInputSchema.parse(input);
  const idempotencyKey = input.idempotency_key;
  const payload = { ...input };
  delete payload.idempotency_key;
  return posShiftSchema.parse(
    idempotencyKey
      ? await api.postWithHeaders<unknown>(
          `/tenants/${tenantId}/pos/terminals/${terminalId}/shifts/open`,
          payload,
          { "Idempotency-Key": idempotencyKey },
        )
      : await api.post<unknown>(
          `/tenants/${tenantId}/pos/terminals/${terminalId}/shifts/open`,
          payload,
        ),
  );
}

export async function closePosShift(
  tenantId: string,
  shiftId: string,
  input: CloseShiftInput,
): Promise<PosShift> {
  closeShiftInputSchema.parse(input);
  return posShiftSchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/pos/shifts/${shiftId}/close`, input),
  );
}

export async function reconcilePosShift(tenantId: string, shiftId: string): Promise<PosShift> {
  return posShiftSchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/pos/shifts/${shiftId}/reconcile`),
  );
}

export async function fetchPosShiftReconciliation(
  tenantId: string,
  shiftId: string,
): Promise<PosReconciliation> {
  return posReconciliationSchema.parse(
    await api.get<unknown>(`/tenants/${tenantId}/pos/shifts/${shiftId}/reconciliation`),
  );
}

export interface PosSalePage {
  sales: PosSale[];
  pagination: { current_page: number; per_page: number; total: number; last_page: number };
  stats: {
    total: number;
    count: number;
    credit_total: number;
    returned: number;
    discount_total: number;
    discounted_count: number;
  };
}

export async function fetchPosSales(
  tenantId: string,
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
): Promise<PosSalePage> {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (filters.terminal_id) params.set("terminal_id", filters.terminal_id);
  if (filters.activity_id) params.set("activity_id", filters.activity_id);
  if (filters.source) params.set("source", filters.source);
  if (filters.channel) params.set("channel", filters.channel);
  if (filters.customer_id) params.set("customer_id", filters.customer_id);
  if (filters.payment_status) params.set("payment_status", filters.payment_status);
  if (filters.payment_method) params.set("payment_method", filters.payment_method);
  if (filters.cashier) params.set("cashier", filters.cashier);
  if (filters.cashier_id) params.set("cashier_id", filters.cashier_id);
  if (filters.search) params.set("search", filters.search);
  if (filters.discount) params.set("discount", filters.discount);
  if (filters.page) params.set("page", String(filters.page));
  if (filters.per_page) params.set("per_page", String(filters.per_page));
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  const query = params.toString() ? `?${params.toString()}` : "";
  const { data, meta } = await api.getWithMeta<unknown>(
    `/tenants/${tenantId}/pos/sales${query}`,
  );
  const extra = meta as Record<string, unknown> | undefined;
  const stats = (extra?.stats ?? {}) as Record<string, unknown>;
  return {
    sales: z.array(posSaleSchema).parse(data),
    pagination: {
      current_page: (extra?.current_page as number) ?? 1,
      per_page: (extra?.per_page as number) ?? 50,
      total: (extra?.total as number) ?? 0,
      last_page: (extra?.last_page as number) ?? 1,
    },
    stats: {
      total: (stats.total as number) ?? 0,
      count: (stats.count as number) ?? 0,
      credit_total: (stats.credit_total as number) ?? 0,
      returned: (stats.returned as number) ?? 0,
      discount_total: (stats.discount_total as number) ?? 0,
      discounted_count: (stats.discounted_count as number) ?? 0,
    },
  };
}

export async function fetchPosSaleCashiers(tenantId: string): Promise<string[]> {
  return z
    .array(z.string())
    .parse(await api.get<unknown>(`/tenants/${tenantId}/pos/sales/cashiers`));
}

export async function fetchPosActivities(
  tenantId: string,
  terminalId: string,
): Promise<PosActivityList> {
  const params = new URLSearchParams({ terminal_id: terminalId });

  return posActivityListSchema.parse(
    await api.get<unknown>(`/tenants/${tenantId}/pos/activities?${params.toString()}`),
  );
}

export async function fetchPosProducts(
  tenantId: string,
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
): Promise<PosProductSearch> {
  const params = new URLSearchParams();
  if (filters.terminalId) params.set("terminal_id", filters.terminalId);
  if (filters.activityId) params.set("activity_id", filters.activityId);
  if (filters.search) params.set("search", filters.search);
  if (filters.brand) params.set("brand", filters.brand);
  if (filters.category) params.set("category", filters.category);
  if (filters.letter) params.set("letter", filters.letter);
  if (filters.page) params.set("page", String(filters.page));
  if (filters.perPage) params.set("per_page", String(filters.perPage));

  return posProductSearchSchema.parse(
    await api.get<unknown>(`/tenants/${tenantId}/pos/products?${params.toString()}`),
  );
}

export async function fetchPosCategories(tenantId: string): Promise<PosCategory[]> {
  return z
    .array(posCategorySchema)
    .parse(await api.get<unknown>(`/tenants/${tenantId}/pos/categories`));
}

export async function createPosSale(tenantId: string, input: CreateSaleInput): Promise<PosSale> {
  createSaleInputSchema.parse(input);
  const idempotencyKey = input.idempotency_key;
  const payload = { ...input };
  delete payload.idempotency_key;
  return posSaleSchema.parse(
    idempotencyKey
      ? await api.postWithHeaders<unknown>(`/tenants/${tenantId}/pos/sales`, payload, {
          "Idempotency-Key": idempotencyKey,
        })
      : await api.post<unknown>(`/tenants/${tenantId}/pos/sales`, payload),
  );
}

export async function fetchPosSale(tenantId: string, saleId: string): Promise<PosSale> {
  return posSaleSchema.parse(await api.get<unknown>(`/tenants/${tenantId}/pos/sales/${saleId}`));
}

export async function createPosExternalSale(
  tenantId: string,
  input: CreateExternalSaleInput,
): Promise<PosSale> {
  createExternalSaleInputSchema.parse(input);
  return posSaleSchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/pos/external-sales`, input),
  );
}

export async function recordPosSalePayment(
  tenantId: string,
  saleId: string,
  input: RecordSalePaymentInput,
): Promise<PosSale> {
  recordSalePaymentInputSchema.parse(input);
  return posSaleSchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/pos/sales/${saleId}/payments`, input),
  );
}

export interface PosSupplierPage {
  suppliers: PosSupplier[];
  pagination: { current_page: number; per_page: number; total: number; last_page: number };
  stats: { total: number; with_contact: number; inactive: number };
}

export async function fetchPosSuppliers(
  tenantId: string,
  params?: { search?: string; filter?: string; page?: number; per_page?: number },
): Promise<PosSupplierPage> {
  const query = new URLSearchParams();
  if (params?.search) query.set("search", params.search);
  if (params?.filter) query.set("filter", params.filter);
  if (params?.page) query.set("page", String(params.page));
  if (params?.per_page) query.set("per_page", String(params.per_page));
  const suffix = query.toString() ? `?${query.toString()}` : "";
  const { data, meta } = await api.getWithMeta<unknown>(
    `/tenants/${tenantId}/pos/suppliers${suffix}`,
  );
  const extra = meta as Record<string, unknown> | undefined;
  const stats = (extra?.stats ?? {}) as Record<string, number>;
  return {
    suppliers: z.array(posSupplierSchema).parse(data),
    pagination: {
      current_page: (extra?.current_page as number) ?? 1,
      per_page: (extra?.per_page as number) ?? 50,
      total: (extra?.total as number) ?? 0,
      last_page: (extra?.last_page as number) ?? 1,
    },
    stats: {
      total: stats.total ?? 0,
      with_contact: stats.with_contact ?? 0,
      inactive: stats.inactive ?? 0,
    },
  };
}

export async function createPosSupplier(
  tenantId: string,
  input: CreateSupplierInput,
): Promise<PosSupplier> {
  createSupplierInputSchema.parse(input);
  return posSupplierSchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/pos/suppliers`, input),
  );
}

export async function fetchPosSupplierProfile(
  tenantId: string,
  supplierId: string,
): Promise<PosSupplierProfile> {
  return posSupplierProfileSchema.parse(
    await api.get<unknown>(`/tenants/${tenantId}/pos/suppliers/${supplierId}`),
  );
}

export async function updatePosSupplier(
  tenantId: string,
  supplierId: string,
  input: Partial<CreateSupplierInput>,
): Promise<PosSupplier> {
  return posSupplierSchema.parse(
    await api.patch<unknown>(`/tenants/${tenantId}/pos/suppliers/${supplierId}`, input),
  );
}

export async function fetchPosSummary(tenantId: string): Promise<PosSummary> {
  return posSummarySchema.parse(await api.get<unknown>(`/tenants/${tenantId}/pos/summary`));
}

export async function fetchPosDailySummary(
  tenantId: string,
  date?: string,
): Promise<PosDailySummary> {
  const params = date ? `?date=${date}` : "";
  return posDailySummarySchema.parse(
    await api.get<unknown>(`/tenants/${tenantId}/pos/daily-summary${params}`),
  );
}

export interface PosCashDifferencePage {
  differences: PosCashDifference[];
  pagination: { current_page: number; per_page: number; total: number; last_page: number };
  stats: { pending_count: number; total_overage: number; total_shortage: number };
}

export async function fetchPosCashDifferences(
  tenantId: string,
  filters?: {
    user_id?: string;
    type?: "overage" | "shortage";
    status?: "pending" | "approved" | "rejected" | "redeemed";
    date_from?: string;
    date_to?: string;
    page?: number;
    per_page?: number;
  },
): Promise<PosCashDifferencePage> {
  const params = new URLSearchParams();
  if (filters?.user_id) params.set("user_id", filters.user_id);
  if (filters?.type) params.set("type", filters.type);
  if (filters?.status) params.set("status", filters.status);
  if (filters?.date_from) params.set("date_from", filters.date_from);
  if (filters?.date_to) params.set("date_to", filters.date_to);
  if (filters?.page) params.set("page", String(filters.page));
  if (filters?.per_page) params.set("per_page", String(filters.per_page));
  const query = params.toString() ? `?${params.toString()}` : "";
  const { data, meta } = await api.getWithMeta<unknown>(
    `/tenants/${tenantId}/pos/cash-differences${query}`,
  );
  const extra = meta as Record<string, unknown> | undefined;
  const stats = (extra?.stats ?? {}) as Record<string, unknown>;
  return {
    differences: z.array(posCashDifferenceSchema).parse(data),
    pagination: {
      current_page: (extra?.current_page as number) ?? 1,
      per_page: (extra?.per_page as number) ?? 50,
      total: (extra?.total as number) ?? 0,
      last_page: (extra?.last_page as number) ?? 1,
    },
    stats: {
      pending_count: (stats.pending_count as number) ?? 0,
      total_overage: (stats.total_overage as number) ?? 0,
      total_shortage: (stats.total_shortage as number) ?? 0,
    },
  };
}

export async function approvePosCashDifference(
  tenantId: string,
  differenceId: string,
): Promise<PosCashDifference> {
  return posCashDifferenceSchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/pos/cash-differences/${differenceId}/approve`),
  );
}

export async function rejectPosCashDifference(
  tenantId: string,
  differenceId: string,
  reason: string,
): Promise<PosCashDifference> {
  return posCashDifferenceSchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/pos/cash-differences/${differenceId}/reject`, {
      reason,
    }),
  );
}

export async function redeemPosCashDifference(
  tenantId: string,
  differenceId: string,
  payload: { resolution_method: string; resolution_note: string },
): Promise<PosCashDifference> {
  return posCashDifferenceSchema.parse(
    await api.post<unknown>(
      `/tenants/${tenantId}/pos/cash-differences/${differenceId}/redeem`,
      payload,
    ),
  );
}

export async function fetchPosCashierPerformance(
  tenantId: string,
  dateFrom?: string,
  dateTo?: string,
): Promise<PosCashierPerformance[]> {
  const params = new URLSearchParams();
  if (dateFrom) params.set("date_from", dateFrom);
  if (dateTo) params.set("date_to", dateTo);
  const query = params.toString() ? `?${params.toString()}` : "";
  return z
    .array(posCashierPerformanceSchema)
    .parse(await api.get<unknown>(`/tenants/${tenantId}/pos/cashier-performance${query}`));
}

export interface PosPurchasePage {
  purchases: PosPurchase[];
  pagination: { current_page: number; per_page: number; total: number; last_page: number };
  stats: { total: number; received: number; spend: number };
}

export async function fetchPosPurchases(
  tenantId: string,
  params?: { status?: string; search?: string; page?: number; per_page?: number },
): Promise<PosPurchasePage> {
  const query = new URLSearchParams();
  if (params?.status) query.set("status", params.status);
  if (params?.search) query.set("search", params.search);
  if (params?.page) query.set("page", String(params.page));
  if (params?.per_page) query.set("per_page", String(params.per_page));
  const suffix = query.toString() ? `?${query.toString()}` : "";
  const { data, meta } = await api.getWithMeta<unknown>(
    `/tenants/${tenantId}/pos/purchases${suffix}`,
  );
  const extra = meta as Record<string, unknown> | undefined;
  const stats = (extra?.stats ?? {}) as Record<string, unknown>;
  return {
    purchases: z.array(posPurchaseSchema).parse(data),
    pagination: {
      current_page: (extra?.current_page as number) ?? 1,
      per_page: (extra?.per_page as number) ?? 50,
      total: (extra?.total as number) ?? 0,
      last_page: (extra?.last_page as number) ?? 1,
    },
    stats: {
      total: (stats.total as number) ?? 0,
      received: (stats.received as number) ?? 0,
      spend: (stats.spend as number) ?? 0,
    },
  };
}

export async function createPosPurchase(
  tenantId: string,
  input: CreatePurchaseInput,
): Promise<PosPurchase> {
  createPurchaseInputSchema.parse(input);
  return posPurchaseSchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/pos/purchases`, input),
  );
}

export async function fetchProductPurchaseHistory(
  tenantId: string,
  productId: string,
): Promise<ProductPurchaseHistoryEntry[]> {
  return z
    .array(productPurchaseHistorySchema)
    .parse(await api.get<unknown>(`/tenants/${tenantId}/products/${productId}/purchase-history`));
}

export interface PosCustomerPage {
  customers: PosCustomer[];
  pagination: { current_page: number; per_page: number; total: number; last_page: number };
  stats: Record<string, number | string | null>;
}

export async function fetchPosCustomers(
  tenantId: string,
  params?: {
    search?: string;
    filter?: string;
    sort?: string;
    over_limit?: boolean | string;
    page?: number;
    per_page?: number;
  },
): Promise<PosCustomerPage> {
  const query = new URLSearchParams();
  if (params?.search) query.set("search", params.search);
  if (params?.filter) query.set("filter", params.filter);
  if (params?.sort) query.set("sort", params.sort);
  if (params?.over_limit) query.set("over_limit", "1");
  if (params?.page) query.set("page", String(params.page));
  if (params?.per_page) query.set("per_page", String(params.per_page));
  const suffix = query.toString() ? `?${query.toString()}` : "";
  const { data, meta } = await api.getWithMeta<unknown>(`/tenants/${tenantId}/pos/customers${suffix}`);
  const extra = meta as Record<string, unknown> | undefined;
  return {
    customers: z.array(posCustomerSchema).parse(data),
    pagination: {
      current_page: (extra?.current_page as number) ?? 1,
      per_page: (extra?.per_page as number) ?? 50,
      total: (extra?.total as number) ?? 0,
      last_page: (extra?.last_page as number) ?? 1,
    },
    stats: (extra?.stats ?? {}) as Record<string, number>,
  };
}

export async function createPosCustomer(
  tenantId: string,
  input: CreateCustomerInput,
): Promise<PosCustomer> {
  createCustomerInputSchema.parse(input);
  return posCustomerSchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/pos/customers`, input),
  );
}

export async function fetchPosCustomerProfile(
  tenantId: string,
  customerId: string,
): Promise<PosCustomerProfile> {
  return posCustomerProfileSchema.parse(
    await api.get<unknown>(`/tenants/${tenantId}/pos/customers/${customerId}`),
  );
}

export async function fetchPosCustomerStatement(
  tenantId: string,
  customerId: string,
  range?: { from?: string; to?: string },
): Promise<PosCustomerStatement> {
  const params = new URLSearchParams();
  if (range?.from) params.set("from", range.from);
  if (range?.to) params.set("to", range.to);
  const query = params.size > 0 ? `?${params.toString()}` : "";
  return posCustomerStatementSchema.parse(
    await api.get<unknown>(`/tenants/${tenantId}/pos/customers/${customerId}/statement${query}`),
  );
}

export async function recordPosCustomerPayment(
  tenantId: string,
  customerId: string,
  input: RecordCustomerPaymentInput,
): Promise<PosCustomerPaymentResult> {
  recordCustomerPaymentInputSchema.parse(input);
  return posCustomerPaymentResultSchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/pos/customers/${customerId}/payments`, input),
  );
}

export async function updatePosCustomer(
  tenantId: string,
  customerId: string,
  input: UpdateCustomerInput,
): Promise<PosCustomer> {
  updateCustomerInputSchema.parse(input);
  return posCustomerSchema.parse(
    await api.patch<unknown>(`/tenants/${tenantId}/pos/customers/${customerId}`, input),
  );
}

export async function fetchPosLoyalty(tenantId: string): Promise<PosLoyaltyOverview> {
  return posLoyaltyOverviewSchema.parse(
    await api.get<unknown>(`/tenants/${tenantId}/pos/loyalty`),
  );
}

export async function updatePosLoyaltyConfig(
  tenantId: string,
  input: PosLoyaltyConfig,
): Promise<PosLoyaltyConfig> {
  return posLoyaltyConfigSchema.parse(
    await api.put<unknown>(`/tenants/${tenantId}/pos/loyalty/config`, input),
  );
}

export async function adjustPosLoyaltyPoints(
  tenantId: string,
  customerId: string,
  input: { points: number; note?: string },
): Promise<PosLoyaltyEntry> {
  return posLoyaltyEntrySchema.parse(
    await api.post<unknown>(
      `/tenants/${tenantId}/pos/customers/${customerId}/loyalty-adjustments`,
      input,
    ),
  );
}

export interface PosReturnPage {
  returns: PosReturn[];
  pagination: { current_page: number; per_page: number; total: number; last_page: number };
}

export async function fetchPosReturns(
  tenantId: string,
  params?: { sale_id?: string; page?: number; per_page?: number },
): Promise<PosReturnPage> {
  const query = new URLSearchParams();
  if (params?.sale_id) query.set("sale_id", params.sale_id);
  if (params?.page) query.set("page", String(params.page));
  if (params?.per_page) query.set("per_page", String(params.per_page));
  const suffix = query.toString() ? `?${query.toString()}` : "";
  const { data, meta } = await api.getWithMeta<unknown>(
    `/tenants/${tenantId}/pos/returns${suffix}`,
  );
  const extra = meta as Record<string, unknown> | undefined;
  return {
    returns: z.array(posReturnSchema).parse(data),
    pagination: {
      current_page: (extra?.current_page as number) ?? 1,
      per_page: (extra?.per_page as number) ?? 50,
      total: (extra?.total as number) ?? 0,
      last_page: (extra?.last_page as number) ?? 1,
    },
  };
}

export async function createPosReturn(
  tenantId: string,
  input: CreateReturnInput,
): Promise<PosReturn> {
  createReturnInputSchema.parse(input);
  return posReturnSchema.parse(await api.post<unknown>(`/tenants/${tenantId}/pos/returns`, input));
}

export interface PosTransferPage {
  transfers: PosTransfer[];
  pagination: { current_page: number; per_page: number; total: number; last_page: number };
  stats: { total: number; in_transit: number; received: number };
}

export async function fetchPosTransfers(
  tenantId: string,
  params?: { status?: string; search?: string; page?: number; per_page?: number },
): Promise<PosTransferPage> {
  const query = new URLSearchParams();
  if (params?.status) query.set("status", params.status);
  if (params?.search) query.set("search", params.search);
  if (params?.page) query.set("page", String(params.page));
  if (params?.per_page) query.set("per_page", String(params.per_page));
  const suffix = query.toString() ? `?${query.toString()}` : "";
  const { data, meta } = await api.getWithMeta<unknown>(
    `/tenants/${tenantId}/pos/transfers${suffix}`,
  );
  const extra = meta as Record<string, unknown> | undefined;
  const stats = (extra?.stats ?? {}) as Record<string, unknown>;
  return {
    transfers: z.array(posTransferSchema).parse(data),
    pagination: {
      current_page: (extra?.current_page as number) ?? 1,
      per_page: (extra?.per_page as number) ?? 50,
      total: (extra?.total as number) ?? 0,
      last_page: (extra?.last_page as number) ?? 1,
    },
    stats: {
      total: (stats.total as number) ?? 0,
      in_transit: (stats.in_transit as number) ?? 0,
      received: (stats.received as number) ?? 0,
    },
  };
}

export async function createPosTransfer(
  tenantId: string,
  input: CreateTransferInput,
): Promise<PosTransfer> {
  createTransferInputSchema.parse(input);
  return posTransferSchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/pos/transfers`, input),
  );
}

export async function voidPosSale(
  tenantId: string,
  saleId: string,
  reason?: string,
): Promise<PosSale> {
  return posSaleSchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/pos/sales/${saleId}/void`, {
      reason: reason?.trim() || undefined,
    }),
  );
}

export async function updatePosPurchase(
  tenantId: string,
  purchaseId: string,
  input: CreatePurchaseInput,
): Promise<PosPurchase> {
  createPurchaseInputSchema.parse(input);
  return posPurchaseSchema.parse(
    await api.put<unknown>(`/tenants/${tenantId}/pos/purchases/${purchaseId}`, input),
  );
}

export async function deletePosPurchase(tenantId: string, purchaseId: string): Promise<void> {
  await api.delete<unknown>(`/tenants/${tenantId}/pos/purchases/${purchaseId}`);
}

export async function receivePosPurchase(
  tenantId: string,
  purchaseId: string,
): Promise<PosPurchase> {
  return posPurchaseSchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/pos/purchases/${purchaseId}/receive`),
  );
}

export async function receivePosTransfer(
  tenantId: string,
  transferId: string,
): Promise<PosTransfer> {
  return posTransferSchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/pos/transfers/${transferId}/receive`),
  );
}

export async function fetchPosDiscountPolicies(tenantId: string): Promise<PosDiscountPolicy[]> {
  return z
    .array(posDiscountPolicySchema)
    .parse(await api.get<unknown>(`/tenants/${tenantId}/pos/discount-policies`));
}

export async function createPosDiscountPolicy(
  tenantId: string,
  input: SaveDiscountPolicyInput,
): Promise<PosDiscountPolicy> {
  saveDiscountPolicyInputSchema.parse(input);
  return posDiscountPolicySchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/pos/discount-policies`, input),
  );
}

export async function updatePosDiscountPolicy(
  tenantId: string,
  policyId: string,
  input: Partial<SaveDiscountPolicyInput> & { status?: "active" | "inactive" },
): Promise<PosDiscountPolicy> {
  return posDiscountPolicySchema.parse(
    await api.patch<unknown>(`/tenants/${tenantId}/pos/discount-policies/${policyId}`, input),
  );
}

export async function fetchPosDiscountLimits(tenantId: string): Promise<PosDiscountLimits> {
  return posDiscountLimitsSchema.parse(
    await api.get<unknown>(`/tenants/${tenantId}/pos/discount-limits`),
  );
}

export async function updatePosDiscountLimits(
  tenantId: string,
  itemLimitPercent: number | null,
): Promise<PosDiscountLimits> {
  return posDiscountLimitsSchema.parse(
    await api.put<unknown>(`/tenants/${tenantId}/pos/discount-limits`, {
      item_limit_percent: itemLimitPercent,
    }),
  );
}

export async function fetchPosDiscountAllowance(
  tenantId: string,
  terminalId: string,
): Promise<PosDiscountAllowance> {
  return posDiscountAllowanceSchema.parse(
    await api.get<unknown>(
      `/tenants/${tenantId}/pos/discount-allowance?terminal_id=${encodeURIComponent(terminalId)}`,
    ),
  );
}

export async function fetchPosDiscountRequests(
  tenantId: string,
  filters: { status?: string; scope?: string; terminal_id?: string } = {},
): Promise<PosDiscountRequest[]> {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (filters.scope) params.set("scope", filters.scope);
  if (filters.terminal_id) params.set("terminal_id", filters.terminal_id);
  const query = params.toString() ? `?${params.toString()}` : "";
  return z
    .array(posDiscountRequestSchema)
    .parse(await api.get<unknown>(`/tenants/${tenantId}/pos/discount-requests${query}`));
}

export async function createPosDiscountRequest(
  tenantId: string,
  input: CreateDiscountRequestInput,
): Promise<PosDiscountRequest> {
  createDiscountRequestInputSchema.parse(input);
  return posDiscountRequestSchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/pos/discount-requests`, input),
  );
}

export async function approvePosDiscountRequest(
  tenantId: string,
  requestId: string,
): Promise<PosDiscountRequest> {
  return posDiscountRequestSchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/pos/discount-requests/${requestId}/approve`),
  );
}

export async function rejectPosDiscountRequest(
  tenantId: string,
  requestId: string,
  reason?: string,
): Promise<PosDiscountRequest> {
  return posDiscountRequestSchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/pos/discount-requests/${requestId}/reject`, {
      reason: reason || undefined,
    }),
  );
}

export async function cancelPosDiscountRequest(
  tenantId: string,
  requestId: string,
): Promise<PosDiscountRequest> {
  return posDiscountRequestSchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/pos/discount-requests/${requestId}/cancel`),
  );
}

// ---- Fraud detection ----

export const posFraudSeveritySchema = z.enum(["low", "medium", "high", "critical"]);
export type PosFraudSeverity = z.infer<typeof posFraudSeveritySchema>;

export const posFraudStatusSchema = z.enum(["open", "acknowledged", "resolved", "dismissed"]);
export type PosFraudStatus = z.infer<typeof posFraudStatusSchema>;

export const posFraudIncidentSchema = z.object({
  id: z.string(),
  rule_key: z.string(),
  rule_label: z.string(),
  severity: posFraudSeveritySchema,
  status: posFraudStatusSchema,
  title: z.string(),
  summary: nullableString,
  details: z.record(z.string(), z.unknown()).nullable().optional(),
  references: z.record(z.string(), z.unknown()).nullable().optional(),
  occurrence_count: z.number().int().min(1),
  actor: z
    .object({
      id: z.union([z.string(), z.number()]).optional(),
      name: z.string(),
      email: nullableString,
    })
    .nullable()
    .optional(),
  terminal: z
    .object({
      id: z.string(),
      name: z.string(),
    })
    .nullable()
    .optional(),
  acknowledged_by: nullableString,
  acknowledged_at: nullableString,
  resolved_by: nullableString,
  resolved_at: nullableString,
  resolution_note: nullableString,
  first_seen_at: nullableString,
  last_seen_at: nullableString,
  created_at: nullableString,
});
export type PosFraudIncident = z.infer<typeof posFraudIncidentSchema>;

export const posFraudSummarySchema = z.object({
  open: z.number().int(),
  acknowledged: z.number().int(),
  resolved: z.number().int(),
  dismissed: z.number().int(),
  high_or_critical_open: z.number().int(),
  critical_open: z.number().int(),
  today: z.number().int(),
});
export type PosFraudSummary = z.infer<typeof posFraudSummarySchema>;

export interface PosFraudFilters {
  status?: PosFraudStatus;
  severity?: PosFraudSeverity;
  rule_key?: string;
  q?: string;
  page?: number;
  per_page?: number;
}

export interface PosFraudIncidentList {
  incidents: PosFraudIncident[];
  pagination: { current_page: number; per_page: number; total: number; last_page: number };
  rules: Record<string, string>;
  summary: PosFraudSummary;
}

export async function fetchPosFraudIncidents(
  tenantId: string,
  filters: PosFraudFilters = {},
): Promise<PosFraudIncidentList> {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (filters.severity) params.set("severity", filters.severity);
  if (filters.rule_key) params.set("rule_key", filters.rule_key);
  if (filters.q) params.set("q", filters.q);
  if (filters.page) params.set("page", String(filters.page));
  if (filters.per_page) params.set("per_page", String(filters.per_page));
  const query = params.toString() ? `?${params.toString()}` : "";

  const { data, meta } = await api.getWithMeta<unknown[]>(
    `/tenants/${tenantId}/pos/fraud-incidents${query}`,
  );
  const metaRecord = (meta ?? {}) as Record<string, unknown>;

  return {
    incidents: z.array(posFraudIncidentSchema).parse(data),
    pagination: {
      current_page: Number(metaRecord.current_page ?? 1),
      per_page: Number(metaRecord.per_page ?? 20),
      total: Number(metaRecord.total ?? 0),
      last_page: Number(metaRecord.last_page ?? 1),
    },
    rules: (metaRecord.rules ?? {}) as Record<string, string>,
    summary: posFraudSummarySchema.parse(metaRecord.summary ?? {}),
  };
}

export async function fetchPosFraudIncident(
  tenantId: string,
  incidentId: string,
): Promise<PosFraudIncident> {
  return posFraudIncidentSchema.parse(
    await api.get<unknown>(`/tenants/${tenantId}/pos/fraud-incidents/${incidentId}`),
  );
}

export async function acknowledgePosFraudIncident(
  tenantId: string,
  incidentId: string,
): Promise<PosFraudIncident> {
  return posFraudIncidentSchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/pos/fraud-incidents/${incidentId}/acknowledge`),
  );
}

export async function resolvePosFraudIncident(
  tenantId: string,
  incidentId: string,
  note?: string,
): Promise<PosFraudIncident> {
  return posFraudIncidentSchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/pos/fraud-incidents/${incidentId}/resolve`, {
      note: note || undefined,
    }),
  );
}

export async function dismissPosFraudIncident(
  tenantId: string,
  incidentId: string,
  note?: string,
): Promise<PosFraudIncident> {
  return posFraudIncidentSchema.parse(
    await api.post<unknown>(`/tenants/${tenantId}/pos/fraud-incidents/${incidentId}/dismiss`, {
      note: note || undefined,
    }),
  );
}
