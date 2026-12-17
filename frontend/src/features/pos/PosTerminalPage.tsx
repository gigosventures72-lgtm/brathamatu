import { Link } from "@tanstack/react-router";
import {
  BadgeCheck,
  Bell,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Keyboard,
  LogOut,
  Menu,
  Minus,
  Pause,
  Play,
  Plus,
  Printer,
  ScanLine,
  ShoppingCart,
  Smartphone,
  Store,
  Tags,
  Trash2,
  User,
  X,
  Wifi,
  WifiOff,
} from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { Alert, Badge, Button, Field, Select } from "../../components/ui";
import { useAppShellNavigationMenu } from "../../components/AppShellNavigationMenu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../components/ui/dialog";
import { ProductImage } from "../../components/ProductImage";
import { useCurrentUser, useTenantActivities, useTenants } from "../../lib/auth/hooks";
import { api, ApiError } from "../../lib/api/client";
import { fetchTenantBranding } from "../../lib/api/tenant-settings";
import { industryTaxonomySchema } from "../../lib/api/schemas";
import { fetchPosProducts, type PosProduct } from "../../lib/api/pos";
import {
  useClosePosShift,
  useCreatePosCustomer,
  useCreatePosSale,
  useCreatePosTerminal,
  useOpenPosShift,
  usePosActivities,
  usePosCategories,
  usePosCustomers,
  usePosDevicesConfig,
  usePosDiscountAllowance,
  usePosDiscountRequests,
  usePosLoyalty,
  usePosProducts,
  usePosShifts,
  usePosTerminals,
} from "../../lib/pos/hooks";
import { isPosCashier, maskEmail, maskPhoneNumber } from "../../lib/pos/contactPrivacy";
import { PosNumPad } from "./PosNumPad";
import {
  cartItemInsights,
  classifyPosItem,
  formatQuantityPick,
  kindAllowsDecimal,
  orderTypeSuggestion,
  quantityQuickPicks,
  quantityStep,
  resolveLineKind,
  type PosItemKind,
} from "../../lib/pos/itemIntelligence";
import { PosSearchBox } from "./PosSearchBox";
import { BarcodeScanDialog } from "./BarcodeScanDialog";
import { PhoneScanDialog } from "../../components/PhoneScanDialog";
import {
  POS_SHORTCUT_GROUPS,
  POS_SHORTCUT_HELP,
  resolvePosShortcut,
  type PosShortcutAction,
} from "./posKeyboard";
import { PosDiscountDialog, type AppliedDiscount } from "./PosDiscountDialog";
import { ModuleGuide } from "../../components/ModuleGuide";
import { MpesaChannelSelect, type MpesaChannel } from "./MpesaChannelSelect";
import type { CreateSaleInput, PosCustomer, PosSale } from "../../lib/api/pos";
import { getCheckoutOptionGuide } from "../../lib/pos/industryOptions";
import { buildReceiptHtml } from "../../lib/documents/receipt";
import {
  autoPrintEnabled,
  printReceiptDocument,
  resolvePosDevices,
} from "../../lib/pos/deviceConfig";
import { getPosOrderTypes } from "../../lib/pos/categoryPresentation";
import { atOrBelowCostPrice, variantCostPrice } from "../../lib/pricing";
import {
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotifications,
} from "../../lib/reporting/hooks";

interface CartLine {
  variant_id: string;
  product_name: string;
  sku: string | null;
  barcode: string | null;
  image_url?: string | null;
  quantity: number;
  unit: string;
  item_kind?: PosItemKind;
  unit_price: number;
  below_cost?: boolean;
  price_type?: "standard" | "second";
  price_overridden?: boolean;
  standard_price?: number | null;
  second_price?: number | null;
  cost_price?: number | null;
  options: Array<{ id: string; label: string; price: number }>;
  tax_amount: number;
  discount_amount: number;
}

interface MixedPaymentLine {
  method: "cash" | "mpesa" | "card";
  amount: string;
  reference: string;
  mpesa_channel: MpesaChannel;
}

interface HeldOrder {
  id: string;
  saved_at: string;
  label: string;
  cart: CartLine[];
  applied_discount: AppliedDiscount | null;
  sale_discount?: string;
  redeem_points?: string;
  profile_context: Record<string, string>;
  customer: {
    id: string;
    name: string;
    reward_member?: boolean;
    points_balance?: number;
  } | null;
  order_note: string;
}

const DISCOUNT_LIMIT_MESSAGE =
  "A discount is already authorised for an open checkout. Complete that sale first, or wait for the approval to expire.";

function money(value: number, currency = "KES"): string {
  return `${currency} ${value.toLocaleString("en-KE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function PosTerminalPage() {
  const navigationMenu = useAppShellNavigationMenu();
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const wasNavigationMenuOpen = useRef(false);
  const { data: user } = useCurrentUser();
  const tenantId = user?.current_tenant?.id;
  const tenantsQuery = useTenants();
  const tenantRegistration = tenantsQuery.data?.find((tenant) => tenant.id === tenantId);
  const canOpenShift = user?.permissions.includes("pos.shift.open") ?? false;
  const canCloseShift = user?.permissions.includes("pos.shift.close") ?? false;
  const canManagePos = user?.permissions.includes("pos.manage") ?? false;
  const canApproveDiscount =
    canManagePos || (user?.permissions.includes("pos.discount.approve") ?? false);
  const canGiveDiscount =
    canManagePos ||
    canApproveDiscount ||
    (user?.permissions.includes("pos.discount.create") ?? false);
  const canSell = user?.permissions.includes("pos.sales.create") ?? false;
  const displayPhone = (value: string | null | undefined): string | null =>
    isPosCashier(user) ? maskPhoneNumber(value) || null : (value ?? null);
  const displayEmail = (value: string | null | undefined): string | null =>
    isPosCashier(user) ? maskEmail(value) || null : (value ?? null);
  const hasPosModule =
    tenantRegistration?.operating_mode === "brathamatu_pos" ||
    (tenantRegistration?.requested_modules.includes("pos") ?? false);
  const posEnabled = Boolean(hasPosModule && canSell);
  const hasStocktakingModule =
    user?.current_tenant?.requested_modules.includes("stocktaking") ?? false;
  const activitiesQuery = useTenantActivities(tenantId, posEnabled && canManagePos);
  const brandingQuery = useQuery({
    queryKey: ["tenants", tenantId, "settings", "branding"],
    queryFn: () => fetchTenantBranding(tenantId!),
    enabled: Boolean(tenantId),
    retry: false,
  });
  const devicesQuery = usePosDevicesConfig(tenantId);
  const deviceConfig = resolvePosDevices(devicesQuery.data);
  const taxonomyQuery = useQuery({
    queryKey: ["industry-taxonomy"],
    queryFn: async () => industryTaxonomySchema.parse(await api.get("/public/industry-taxonomy")),
    retry: false,
  });

  const terminalsQuery = usePosTerminals(tenantId, posEnabled);
  const shiftsQuery = usePosShifts(tenantId, posEnabled && (canOpenShift || canManagePos), {
    per_page: 100,
  });
  const createTerminal = useCreatePosTerminal(tenantId);
  const createSale = useCreatePosSale(tenantId);
  const notificationsQuery = useNotifications(undefined, posEnabled);
  const markNotificationRead = useMarkNotificationRead();
  const markAllNotificationsRead = useMarkAllNotificationsRead();

  const terminals = terminalsQuery.data ?? [];
  // When a branch is active in the workspace switcher, prefer that branch's
  // terminals (plus unassigned ones). If none match, fall back to all so the
  // till is never stranded.
  const activeBranchId = user?.current_tenant?.active_branch?.id ?? null;
  const visibleTerminals = useMemo(() => {
    if (!activeBranchId) return terminals;
    const scoped = terminals.filter(
      (terminal) => !terminal.branch_id || terminal.branch_id === activeBranchId,
    );
    return scoped.length > 0 ? scoped : terminals;
  }, [terminals, activeBranchId]);
  const shifts = shiftsQuery.data?.shifts ?? [];
  const industryCategories = taxonomyQuery.data?.categories ?? [];

  const [terminalId, setTerminalId] = useState("");
  const [activityId, setActivityId] = useState("");
  const [pendingActivityId, setPendingActivityId] = useState<string | null>(null);
  const [newTerminalName, setNewTerminalName] = useState("");
  const [newTerminalCategory, setNewTerminalCategory] = useState("");
  const [openingFloat, setOpeningFloat] = useState("0");
  const [showCloseShiftDialog, setShowCloseShiftDialog] = useState(false);
  const [closingCash, setClosingCash] = useState("");
  const [closingNotes, setClosingNotes] = useState("");
  const [search, setSearch] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedProductIndex, setSelectedProductIndex] = useState(-1);
  const [brand, setBrand] = useState("");
  const [brandTerm, setBrandTerm] = useState("");
  const [letter, setLetter] = useState("");
  const [letterTerm, setLetterTerm] = useState("");
  const [categoryTerm, setCategoryTerm] = useState("");
  const [searchPage, setSearchPage] = useState(1);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "mpesa" | "card" | "mixed">("cash");
  const [mpesaPhone, setMpesaPhone] = useState("");
  const [mpesaChannel, setMpesaChannel] = useState<MpesaChannel>("stk");
  const [mpesaReference, setMpesaReference] = useState("");
  const [cashTendered, setCashTendered] = useState("");
  const [mixedPayments, setMixedPayments] = useState<MixedPaymentLine[]>([
    { method: "cash", amount: "", reference: "", mpesa_channel: "stk" },
    { method: "mpesa", amount: "", reference: "", mpesa_channel: "stk" },
  ]);
  const [orderNote, setOrderNote] = useState("");
  const [showOrderNote, setShowOrderNote] = useState(false);
  const [autoPrintReceipt, setAutoPrintReceipt] = useState(() => {
    try {
      return localStorage.getItem("brathamatu.pos.autoprint") !== "0";
    } catch {
      return true;
    }
  });
  // Once tenant device settings load, adopt the tenant auto-print default
  // unless this computer already has an explicit choice saved.
  useEffect(() => {
    if (devicesQuery.data) {
      setAutoPrintReceipt(autoPrintEnabled(deviceConfig));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [devicesQuery.data]);
  const [error, setError] = useState<string | null>(null);
  const [unknownBarcode, setUnknownBarcode] = useState<string | null>(null);
  const [lastSale, setLastSale] = useState<PosSale | null>(null);
  const [receiptPopupDismissed, setReceiptPopupDismissed] = useState(false);
  const [receiptPrintedAt, setReceiptPrintedAt] = useState<number | null>(null);
  const [cartHydrated, setCartHydrated] = useState(false);
  const [profileContext, setProfileContext] = useState<Record<string, string>>({});
  const [detailsProduct, setDetailsProduct] = useState<PosProduct | null>(null);
  const [detailsVariantId, setDetailsVariantId] = useState("");
  const [detailsPriceType, setDetailsPriceType] = useState<"standard" | "second" | "custom">("standard");
  const [detailsCustomPrice, setDetailsCustomPrice] = useState("");
  const [priceEditIndex, setPriceEditIndex] = useState<number | null>(null);
  const [priceEditValue, setPriceEditValue] = useState("");
  const [selectedOptionIds, setSelectedOptionIds] = useState<string[]>([]);
  const [confirmNewOrder, setConfirmNewOrder] = useState(false);
  const [showOrderTypeDialog, setShowOrderTypeDialog] = useState(false);
  const [showShiftDialog, setShowShiftDialog] = useState(false);
  const [showNotificationsDialog, setShowNotificationsDialog] = useState(false);
  const [showDiscountDialog, setShowDiscountDialog] = useState(false);
  const [appliedDiscount, setAppliedDiscount] = useState<AppliedDiscount | null>(null);
  const [saleDiscount, setSaleDiscount] = useState("");
  const [redeemPoints, setRedeemPoints] = useState("");
  const [numPad, setNumPad] = useState<{
    mode: "quantity" | "cash" | "discount";
    lineIndex: number | null;
    draft: string;
    itemKind?: PosItemKind;
  } | null>(null);
  const [activeCartIndex, setActiveCartIndex] = useState(-1);
  const [heldOrders, setHeldOrders] = useState<HeldOrder[]>([]);
  const [heldHydrated, setHeldHydrated] = useState(false);
  const [showHeldDialog, setShowHeldDialog] = useState(false);
  const [customer, setCustomer] = useState<PosCustomer | null>(null);
  const [showCustomerDialog, setShowCustomerDialog] = useState(false);
  const [customerSearch, setCustomerSearch] = useState("");
  const [customerSearchTerm, setCustomerSearchTerm] = useState("");
  const [newCustomerName, setNewCustomerName] = useState("");
  const [newCustomerPhone, setNewCustomerPhone] = useState("");
  const [showBarcodeDialog, setShowBarcodeDialog] = useState(false);
  const [showPhoneScan, setShowPhoneScan] = useState(false);
  const [barcodeEntry, setBarcodeEntry] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [online, setOnline] = useState(() =>
    typeof navigator === "undefined" ? true : navigator.onLine,
  );
  const [cartNavActive, setCartNavActive] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutStep, setCheckoutStep] = useState<1 | 2>(1);
  const [showShortcutHelp, setShowShortcutHelp] = useState(false);
  const [pendingRemoveIndex, setPendingRemoveIndex] = useState<number | null>(null);
  const [customerHighlight, setCustomerHighlight] = useState(-1);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const barcodeInputRef = useRef<HTMLInputElement>(null);
  const cartListRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (cart.length === 0) setCheckoutStep(1);
  }, [cart.length]);

  useEffect(() => {
    if (wasNavigationMenuOpen.current && !navigationMenu.isOpen) {
      menuButtonRef.current?.focus();
    }
    wasNavigationMenuOpen.current = navigationMenu.isOpen;
  }, [navigationMenu.isOpen]);

  useEffect(() => {
    setCartHydrated(false);
    if (!tenantId || !terminalId) return;
    const storageKey = `brathamatu.pos.cart.${tenantId}.${terminalId}`;
    try {
      const stored = localStorage.getItem(storageKey);
      if (stored) {
        const savedCart = JSON.parse(stored) as Array<
          Partial<CartLine> &
            Pick<
              CartLine,
              | "variant_id"
              | "product_name"
              | "sku"
              | "barcode"
              | "quantity"
              | "unit"
              | "unit_price"
              | "tax_amount"
              | "discount_amount"
            >
        >;
        setCart(
          savedCart.map((line) => ({
            ...line,
            options: line.options ?? [],
            item_kind: line.item_kind ?? classifyPosItem(null, line.unit),
          })),
        );
      }
    } catch {
      setCart([]);
      localStorage.removeItem(storageKey);
    }
    setCartHydrated(true);
  }, [tenantId, terminalId]);

  useEffect(() => {
    if (!tenantId || !terminalId || !cartHydrated) return;
    const storageKey = `brathamatu.pos.cart.${tenantId}.${terminalId}`;
    localStorage.setItem(storageKey, JSON.stringify(cart));
  }, [tenantId, terminalId, cart]);

  useEffect(() => {
    try {
      localStorage.setItem("brathamatu.pos.autoprint", autoPrintReceipt ? "1" : "0");
    } catch {
      // Storage unavailable — the preference just will not persist.
    }
  }, [autoPrintReceipt]);

  // The receipt notice stays up while printing and for a few seconds after
  // the print job finishes, then retires itself.
  useEffect(() => {
    if (receiptPrintedAt === null) return;
    const timeout = window.setTimeout(() => setReceiptPopupDismissed(true), 5000);
    return () => window.clearTimeout(timeout);
  }, [receiptPrintedAt]);

  const activeTerminal =
    visibleTerminals.find((terminal) => terminal.id === terminalId) ?? visibleTerminals[0];
  const posHours = activeTerminal?.operating_hours;
  const posClosed = Boolean(posHours?.enabled && !posHours.open);
  const activeSettings =
    activeTerminal?.profile_settings && !Array.isArray(activeTerminal.profile_settings)
      ? activeTerminal.profile_settings
      : {};
  const activeCategory = industryCategories.find(
    (category) => category.slug === activeSettings.industry_category_slug,
  );
  const orderTypeOptions = getPosOrderTypes(activeTerminal?.profile_key);
  const selectedOrderType =
    typeof profileContext.order_type === "string" ? profileContext.order_type : orderTypeOptions[0];
  const registeredActivitySlugs = new Set(
    (activitiesQuery.data ?? [])
      .filter((activity) => activity.status === "active" && activity.category)
      .map((activity) => activity.category!.slug),
  );
  const registeredIndustryCategories = industryCategories.filter((category) =>
    registeredActivitySlugs.has(category.slug),
  );
  const primaryRegisteredCategorySlug = (activitiesQuery.data ?? []).find(
    (activity) => activity.status === "active" && activity.is_primary,
  )?.category?.slug;
  useEffect(() => {
    setProfileContext({});
  }, [activeTerminal?.id]);
  useEffect(() => {
    if (!newTerminalCategory && primaryRegisteredCategorySlug) {
      setNewTerminalCategory(primaryRegisteredCategorySlug);
    }
  }, [newTerminalCategory, primaryRegisteredCategorySlug]);
  const productsQuery = usePosProducts(
    tenantId,
    {
      terminalId: activeTerminal?.id ?? "",
      activityId: activityId || undefined,
      search: searchTerm || undefined,
      brand: brandTerm || undefined,
      category: categoryTerm || undefined,
      letter: letterTerm || undefined,
      page: searchPage,
      perPage: 24,
    },
    posEnabled,
  );
  const categoriesQuery = usePosCategories(tenantId, posEnabled);
  const activitiesListQuery = usePosActivities(
    tenantId,
    activeTerminal?.id,
    posEnabled && Boolean(activeTerminal?.id),
  );
  const activityOptions =
    activitiesListQuery.data?.activities ?? productsQuery.data?.activities ?? [];
  const resolvedActivityId =
    activityId ||
    activitiesListQuery.data?.default_activity_id ||
    productsQuery.data?.activity?.id ||
    "";
  const resolvedActivity =
    productsQuery.data?.activity?.id === resolvedActivityId
      ? productsQuery.data.activity
      : (activityOptions.find((activity) => activity.id === resolvedActivityId) ?? null);
  const requiresActivitySelection =
    activityOptions.length > 1 &&
    !resolvedActivityId &&
    (activitiesListQuery.data?.selection_required ??
      productsQuery.data?.activity_selection_required ??
      true);
  useEffect(() => {
    setActivityId("");
    setPendingActivityId(null);
  }, [activeTerminal?.id]);

  const customersQuery = usePosCustomers(
    tenantId,
    posEnabled ? { search: customerSearchTerm || undefined, per_page: 50 } : undefined,
  );
  const createCustomer = useCreatePosCustomer(tenantId);
  const heldStorageKey =
    tenantId && activeTerminal?.id ? `brathamatu.pos.held.${tenantId}.${activeTerminal.id}` : null;

  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  // Single central shortcut listener. The handler is refreshed every render via
  // posKeyHandler so it always sees the latest cart/dialog state; the listener
  // itself is bound once.
  const posKeyHandler = useRef<(event: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    const listener = (event: KeyboardEvent) => posKeyHandler.current(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  // Keep the keyboard-active cart line visible while arrowing through it.
  useEffect(() => {
    if (!cartNavActive) return;
    document
      .getElementById(`pos-cart-line-${activeCartIndex}`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [activeCartIndex, cartNavActive, cart.length]);

  useEffect(() => {
    setHeldHydrated(false);
    if (!heldStorageKey) {
      setHeldOrders([]);
      return;
    }
    try {
      const stored = localStorage.getItem(heldStorageKey);
      const parsed = stored ? (JSON.parse(stored) as HeldOrder[]) : [];
      setHeldOrders(Array.isArray(parsed) ? parsed : []);
    } catch {
      setHeldOrders([]);
      localStorage.removeItem(heldStorageKey);
    }
    setHeldHydrated(true);
  }, [heldStorageKey]);

  useEffect(() => {
    if (!heldStorageKey || !heldHydrated) return;
    localStorage.setItem(heldStorageKey, JSON.stringify(heldOrders));
  }, [heldStorageKey, heldHydrated, heldOrders]);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setCustomerSearchTerm(customerSearch.trim());
    }, 250);
    return () => window.clearTimeout(timeout);
  }, [customerSearch]);

  useEffect(() => {
    setCustomerHighlight(-1);
  }, [showCustomerDialog, customerSearchTerm]);

  useEffect(() => {
    if (!showCustomerDialog || customerHighlight < 0) return;
    const item = (customersQuery.data?.customers ?? [])[customerHighlight];
    if (item) {
      document.getElementById(`pos-customer-${item.id}`)?.scrollIntoView?.({ block: "nearest" });
    }
  }, [customerHighlight, showCustomerDialog, customersQuery.data]);
  function applyActivity(nextActivityId: string) {
    setActivityId(nextActivityId);
    setSearchPage(1);
    setSelectedProductIndex(-1);
    setError(null);
  }
  function requestActivityChange(nextActivityId: string) {
    if (nextActivityId === resolvedActivityId) return;
    if (cart.length > 0) {
      setPendingActivityId(nextActivityId);
      return;
    }
    applyActivity(nextActivityId);
  }
  useEffect(() => {
    const timeout = window.setTimeout(() => {
      const nextSearch = search.trim();
      if (nextSearch === searchTerm) return;
      setSearchTerm(nextSearch);
      setSearchPage(1);
      setSelectedProductIndex(-1);
    }, 250);
    return () => window.clearTimeout(timeout);
  }, [search, searchTerm]);
  const openShift = shifts.find(
    (shift) => shift.status === "open" && shift.terminal_id === activeTerminal?.id,
  );
  const canCloseThisShift = !openShift?.opened_by_id || openShift.opened_by_id === user?.id;
  const openShiftMutation = useOpenPosShift(tenantId, activeTerminal?.id);
  const closeShiftMutation = useClosePosShift(tenantId);

  useEffect(() => {
    if (!terminalId && visibleTerminals.length > 0) {
      setTerminalId(visibleTerminals[0].id);
    }
  }, [terminalId, visibleTerminals]);

  const subtotal = cart.reduce(
    (sum, line) =>
      sum +
      line.quantity *
        (line.unit_price + line.options.reduce((optionSum, option) => optionSum + option.price, 0)),
    0,
  );
  const taxTotal = cart.reduce((sum, line) => sum + line.tax_amount, 0);
  const discountTotal = cart.reduce((sum, line) => sum + line.discount_amount, 0);
  // An approved discount stays with its cart — including held orders that are
  // resumed and added to — instead of going stale on every cart change.
  // Percentage discounts are recomputed against the current cart; fixed
  // amounts stay as approved. Only a line discount whose product left the
  // cart (or an emptied cart) is no longer applicable.
  const appliedDiscountScope = appliedDiscount?.scope ?? null;
  const appliedDiscountLineBasis =
    appliedDiscountScope === "line" && appliedDiscount?.variant_id
      ? cart
          .filter((line) => line.variant_id === appliedDiscount.variant_id)
          .reduce(
            (sum, line) =>
              sum +
              line.quantity *
                (line.unit_price +
                  line.options.reduce((optionSum, option) => optionSum + option.price, 0)),
            0,
          )
      : 0;
  const freshAppliedDiscount =
    appliedDiscount !== null &&
    (appliedDiscountScope === "sale"
      ? cart.length > 0
      : appliedDiscountScope === "line" && appliedDiscountLineBasis > 0)
      ? appliedDiscount
      : null;
  const discountStale = appliedDiscount !== null && freshAppliedDiscount === null;
  const discountBasis = appliedDiscountScope === "line" ? appliedDiscountLineBasis : subtotal;
  const effectiveAppliedDiscount =
    freshAppliedDiscount === null
      ? null
      : {
          ...freshAppliedDiscount,
          amount:
            (freshAppliedDiscount.discount_type ?? "fixed") === "percentage"
              ? Math.min(
                  Math.round(discountBasis * ((freshAppliedDiscount.value ?? 0) / 100) * 100) / 100,
                  discountBasis,
                )
              : Math.min(freshAppliedDiscount.amount, discountBasis),
        };
  const approvedDiscountTotal = effectiveAppliedDiscount?.amount ?? 0;
  // Direct whole-checkout discount keyed in at the till. Clamped to what the
  // backend accepts: at most the subtotal, and never pushing the combined
  // discounts past the sale total.
  const saleDiscountAmount = Math.min(
    Math.max(0, Number(saleDiscount) || 0),
    Math.max(0, Math.min(subtotal, subtotal + taxTotal - discountTotal)),
  );
  const discountAllowanceQuery = usePosDiscountAllowance(
    tenantId,
    activeTerminal?.id,
    posEnabled && Boolean(activeTerminal?.id),
  );
  const discountAllowance = discountAllowanceQuery.data;
  // Watch this terminal's discount requests so an approval — whether it lands
  // here or on the Back office page — applies itself to the open checkout.
  const terminalDiscountRequestsQuery = usePosDiscountRequests(
    tenantId,
    { terminal_id: activeTerminal?.id ?? "" },
    posEnabled && Boolean(activeTerminal?.id),
    15000,
  );
  const loyaltyQuery = usePosLoyalty(tenantId);
  // The backend allows one authorised discount per checkout: the allowance is
  // held only while an approved request awaits its sale. The request that
  // produced this cart's applied discount is exempt so a resumed held sale
  // keeps working; every other cart is blocked until it completes.
  const discountAllowanceBlocked = Boolean(
    discountAllowance?.used && discountAllowance.request_id !== freshAppliedDiscount?.id,
  );
  const canOpenDiscountDialog =
    cart.length > 0 &&
    (canGiveDiscount || appliedDiscount !== null) &&
    (!discountAllowanceBlocked || appliedDiscount !== null);

  // Approved discount requests apply themselves to the open checkout — the
  // cashier never has to reopen the discount dialog to pick them up. Requests
  // the cashier explicitly removed stay dismissed for this session.
  const dismissedDiscountIds = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (appliedDiscount !== null || cart.length === 0) return;
    const usable = (terminalDiscountRequestsQuery.data ?? []).find(
      (request) =>
        request.status === "approved" &&
        request.consumed_at === null &&
        (!request.expires_at || new Date(request.expires_at).getTime() > Date.now()) &&
        !dismissedDiscountIds.current.has(request.id),
    );
    if (!usable) return;
    setAppliedDiscount({
      id: usable.id,
      amount: usable.approved_amount ?? usable.discount_amount,
      scope: usable.scope === "line" ? "line" : "sale",
      discount_type: usable.discount_type === "percentage" ? "percentage" : "fixed",
      value: usable.value,
      variant_id: usable.variant_id,
      label:
        usable.scope === "line"
          ? `Line discount on ${usable.variant_name ?? "item"}`
          : "Sale discount",
    });
  }, [terminalDiscountRequestsQuery.data, appliedDiscount, cart.length]);

  function removeAppliedDiscount() {
    if (appliedDiscount) {
      dismissedDiscountIds.current.add(appliedDiscount.id);
    }
    setAppliedDiscount(null);
  }
  const total =
    subtotal + taxTotal - discountTotal - saleDiscountAmount - approvedDiscountTotal;
  // Loyalty redemption: reward members spend points as a checkout discount.
  // The backend re-validates everything, so the till only needs a faithful
  // client-side estimate — clamped to the member's balance, the programme
  // minimum and the amount actually due.
  const loyaltyConfig = loyaltyQuery.data?.config;
  const loyaltyRedeemAvailable = Boolean(
    loyaltyConfig?.enabled && customer?.reward_member && (customer.points_balance ?? 0) > 0,
  );
  const requestedRedeemPoints = Math.max(0, Math.floor(Number(redeemPoints) || 0));
  const loyaltyPointValue = loyaltyConfig?.point_value ?? 0;
  const loyaltyMinRedeem = loyaltyConfig?.min_redeem_points ?? 0;
  const memberPoints = Math.floor(customer?.points_balance ?? 0);
  const affordablePoints =
    loyaltyPointValue > 0 ? Math.floor(Math.max(0, total - 0.01) / loyaltyPointValue) : 0;
  const cappedRedeemPoints = Math.min(requestedRedeemPoints, memberPoints, affordablePoints);
  const loyaltyRedeemPoints =
    cappedRedeemPoints >= loyaltyMinRedeem && cappedRedeemPoints > 0 ? cappedRedeemPoints : 0;
  const loyaltyDiscountAmount = loyaltyRedeemPoints * loyaltyPointValue;
  const payableTotal = Math.max(0, total - loyaltyDiscountAmount);
  const cashAllocation =
    paymentMethod === "mixed"
      ? mixedPayments.reduce(
          (sum, line) => sum + (line.method === "cash" ? Number(line.amount || 0) : 0),
          0,
        )
      : payableTotal;
  const cashReceived = Number(
    cashTendered || (paymentMethod === "mixed" ? cashAllocation : payableTotal),
  );
  const change =
    paymentMethod === "cash" || paymentMethod === "mixed"
      ? Math.max(0, cashReceived - cashAllocation)
      : 0;
  const mixedTotalCents = mixedPayments.reduce(
    (sum, line) => sum + Math.round(Number(line.amount || 0) * 100),
    0,
  );
  const mixedHasDistinctMethods = new Set(mixedPayments.map((line) => line.method)).size >= 2;
  const mixedPaymentValid =
    paymentMethod !== "mixed" ||
    (mixedHasDistinctMethods &&
      mixedPayments.every((line) => Number(line.amount) > 0) &&
      mixedTotalCents === Math.round(payableTotal * 100) &&
      cashReceived >= cashAllocation);
  const paymentValid =
    paymentMethod === "cash" ? cashReceived >= payableTotal : mixedPaymentValid;
  const mpesaChannelInfo = activeTerminal?.mpesa_stk
    ? {
        shortcode: activeTerminal.mpesa_stk.shortcode ?? null,
        account_reference: activeTerminal.mpesa_stk.account_reference ?? null,
        transaction_type: activeTerminal.mpesa_stk.transaction_type,
        stk_configured: activeTerminal.mpesa_stk.configured,
      }
    : undefined;
  const currency = lastSale?.currency ?? "KES";

  const searchResults = productsQuery.data?.products ?? [];
  const cartQuantityByVariant = useMemo(() => {
    const quantities = new Map<string, number>();
    const firstIndex = new Map<string, number>();
    cart.forEach((line, index) => {
      quantities.set(line.variant_id, (quantities.get(line.variant_id) ?? 0) + line.quantity);
      if (!firstIndex.has(line.variant_id)) firstIndex.set(line.variant_id, index);
    });
    return { quantities, firstIndex };
  }, [cart]);
  useEffect(() => {
    const selectedProduct = searchResults[selectedProductIndex];
    if (selectedProduct) {
      document
        .getElementById(`pos-product-${selectedProduct.id}`)
        ?.scrollIntoView?.({ block: "nearest" });
    }
  }, [searchResults, selectedProductIndex]);
  const detailsVariant = detailsProduct?.variants.find(
    (variant) => variant.id === detailsVariantId,
  );
  const detailsPrice =
    detailsPriceType === "custom"
      ? Number(detailsCustomPrice) > 0
        ? Number(detailsCustomPrice)
        : null
      : detailsPriceType === "second"
        ? (detailsVariant?.second_price ?? null)
        : (detailsVariant?.selling_price ?? null);
  const detailsBelowCost = atOrBelowCostPrice(
    detailsPrice,
    variantCostPrice(detailsVariant?.attributes, detailsProduct?.cost_price),
  );
  const detailsOptions = detailsProduct?.pos_options ?? [];
  const checkoutGuide = getCheckoutOptionGuide(activeCategory);
  const cartInsights = cartItemInsights(cart);
  const deliverySuggestion = orderTypeSuggestion({
    categorySlug: activeCategory?.slug ?? null,
    categoryParentSlug: activeCategory?.parent_slug ?? null,
    currentOrderType: selectedOrderType,
    options: orderTypeOptions,
  });

  function runSearch() {
    setSearchTerm(search.trim());
    setBrandTerm(brand.trim());
    setLetterTerm(letter.trim());
    setSearchPage(1);
    setSelectedProductIndex(-1);
  }

  /**
   * Deliberate selection from the search combobox: Enter on a highlighted row,
   * a click on a suggestion, or an exact barcode/SKU match. Products with
   * checkout options open the details dialog instead of bypassing it.
   */
  function handleSearchSelect(product: PosProduct, scannedBarcode?: string) {
    const activeVariants = product.variants.filter((variant) => variant.status === "active");
    // Never bypass the variant/option workflow: ambiguous products open the
    // details dialog so the cashier picks deliberately.
    if (product.pos_options.length > 0 || (activeVariants.length > 1 && !scannedBarcode)) {
      openProductDetails(product);
      return;
    }
    const variant = activeVariants.find((item) => item.selling_price !== null);
    if (!variant) {
      // No catalogue price — open the details dialog so the cashier can
      // enter a custom price instead of hitting a dead-end error.
      openProductDetails(product);
      return;
    }
    addToCart(product, scannedBarcode, variant.id);
    searchInputRef.current?.focus();
  }

  function addToCart(
    product: PosProduct,
    scannedBarcode?: string,
    selectedVariantId?: string,
    selectedOptionIds: string[] = [],
    requestedPriceType: "standard" | "second" | "custom" = "standard",
    customPrice?: number | null,
  ): boolean {
    setError(null);
    const variants = product.variants.filter((variant) => variant.status === "active");
    const variant =
      (scannedBarcode
        ? variants.find((candidate) =>
            candidate.barcodes.some((code) => code.barcode === scannedBarcode),
          )
        : selectedVariantId
          ? variants.find((candidate) => candidate.id === selectedVariantId)
          : undefined) ?? variants[0];

    if (!variant) {
      setError(`${product.name} has no active variant to sell.`);
      return false;
    }
    const priceOverridden = requestedPriceType === "custom";
    const standardPrice = variant.selling_price;
    const secondPrice = variant.second_price ?? null;
    let priceType: "standard" | "second" = requestedPriceType === "second" ? "second" : "standard";
    let unitPrice: number;
    if (priceOverridden) {
      // Custom prices work even when the catalogue has no price configured.
      const custom = customPrice !== null && customPrice !== undefined ? Number(customPrice) : NaN;
      if (!Number.isFinite(custom) || custom <= 0) {
        setError("Enter a selling price greater than zero for the custom price.");
        return false;
      }
      unitPrice = Math.round(custom * 100) / 100;
      priceType = "standard";
    } else if (priceType === "second") {
      if (secondPrice === null || secondPrice <= 0) {
        setError(
          `No second price is configured for ${product.name}. Set a second price on the product's catalogue details first.`,
        );
        return false;
      }
      unitPrice = secondPrice;
    } else {
      if (standardPrice === null || standardPrice <= 0) {
        setError(
          `No selling price is configured for ${product.name}. Open the product options and choose Custom price, or set a catalogue price first.`,
        );
        return false;
      }
      unitPrice = standardPrice;
    }
    const lineCostPrice = variantCostPrice(variant.attributes, product.cost_price);
    const options = product.pos_options.filter((option) => selectedOptionIds.includes(option.id));
    if (options.length !== new Set(selectedOptionIds).size) {
      setError(
        "One or more selected checkout options are no longer available. Refresh the product list and try again.",
      );
      return false;
    }

    const barcodeValue =
      scannedBarcode ??
      variant.barcodes.find((code) => code.is_primary)?.barcode ??
      variant.barcodes[0]?.barcode ??
      null;
    const optionKey = options
      .map((option) => option.id)
      .sort()
      .join("|");
    const existingIndex = cart.findIndex(
      (line) =>
        line.variant_id === variant.id &&
        (line.price_type ?? "standard") === priceType &&
        (line.price_overridden === true) === priceOverridden &&
        (!priceOverridden || Math.abs(line.unit_price - unitPrice) < 0.005) &&
        line.options
          .map((option) => option.id)
          .sort()
          .join("|") === optionKey,
    );
    setActiveCartIndex(existingIndex >= 0 ? existingIndex : cart.length);
    setCart((current) => {
      const next = [...current];
      if (existingIndex >= 0) {
        next[existingIndex] = {
          ...next[existingIndex],
          quantity: next[existingIndex].quantity + 1,
        };
        return next;
      }
      const unit = variant.base_unit ?? product.base_unit ?? "pcs";
      return [
        ...current,
        {
          variant_id: variant.id,
          product_name:
            product.variants.length > 1 && variant.name
              ? `${product.name} — ${variant.name}`
              : product.name,
          sku: variant.sku ?? product.sku ?? null,
          barcode: barcodeValue,
          image_url: product.image_url ?? null,
          quantity: 1,
          unit,
          item_kind: classifyPosItem(product.tracking_mode, unit),
          unit_price: unitPrice,
          below_cost: atOrBelowCostPrice(unitPrice, lineCostPrice),
          price_type: priceType,
          price_overridden: priceOverridden || undefined,
          standard_price: standardPrice,
          second_price: secondPrice,
          cost_price: lineCostPrice,
          options,
          tax_amount: 0,
          discount_amount: 0,
        },
      ];
    });
    setLastSale(null);
    setSearch("");
    setSearchTerm("");
    return true;
  }

  function openProductDetails(product: PosProduct) {
    setDetailsCustomPrice("");
    const firstVariant = product.variants.find((variant) => variant.status === "active");
    setDetailsProduct(product);
    setDetailsVariantId(firstVariant?.id ?? "");
    // Unpriced products default to the custom-price picker so the cashier
    // can sell immediately instead of hitting a dead-end "not set" state.
    setDetailsPriceType(
      firstVariant && (firstVariant.selling_price ?? 0) > 0 ? "standard" : "custom",
    );
    setSelectedOptionIds([]);
  }

  async function lookupBarcode(scannedCode: string) {
    const code = scannedCode.trim();
    if (!tenantId || !activeTerminal || code === "") return;
    setLookupBusy(true);
    setError(null);
    setUnknownBarcode(null);
    try {
      const result = await fetchPosProducts(tenantId, {
        terminalId: activeTerminal.id,
        activityId: resolvedActivityId || undefined,
        search: code,
        perPage: 50,
      });
      const match = result.products.find((product) =>
        product.variants.some((variant) =>
          variant.barcodes.some((candidate) => candidate.barcode === code),
        ),
      );
      if (!match) {
        setUnknownBarcode(code);
        return;
      }
      const barcodeVariant = match.variants.find((variant) =>
        variant.barcodes.some((candidate) => candidate.barcode === code),
      );
      if (
        barcodeVariant &&
        (barcodeVariant.selling_price === null || barcodeVariant.selling_price <= 0)
      ) {
        // Unpriced product — open details so the cashier can set a custom price.
        openProductDetails(match);
        return;
      }
      addToCart(match, code);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Barcode lookup failed.");
    } finally {
      setLookupBusy(false);
    }
  }

  function submitBarcodeEntry() {
    const code = barcodeEntry.trim();
    if (code === "" || lookupBusy) return;
    setBarcodeEntry("");
    void lookupBarcode(code);
  }

  function updateLine(index: number, value: number) {
    setCart((current) => {
      const next = [...current];
      next[index] = { ...next[index], quantity: value };
      return next;
    });
  }

  function removeLine(index: number) {
    setCart((current) => current.filter((_, position) => position !== index));
  }

  function toggleLinePriceType(index: number) {
    setCart((current) => {
      const next = [...current];
      const line = next[index];
      const switchingToSecond = (line.price_type ?? "standard") !== "second";
      const targetPrice = switchingToSecond ? line.second_price : line.standard_price;
      if (targetPrice === null || targetPrice === undefined || targetPrice <= 0) return current;
      next[index] = {
        ...line,
        price_type: switchingToSecond ? "second" : "standard",
        unit_price: targetPrice,
        below_cost: atOrBelowCostPrice(targetPrice, line.cost_price ?? null),
      };
      return next;
    });
  }

  function applyLinePrice(index: number, rawValue: string) {
    const value = Number(rawValue);
    setCart((current) => {
      const next = [...current];
      const line = next[index];
      if (!Number.isFinite(value) || value <= 0) return current;
      next[index] = {
        ...line,
        unit_price: Math.round(value * 100) / 100,
        price_type: "standard",
        price_overridden: true,
        below_cost: atOrBelowCostPrice(value, line.cost_price ?? null),
      };
      return next;
    });
    setPriceEditIndex(null);
    setPriceEditValue("");
  }

  function resetLinePrice(index: number) {
    setCart((current) => {
      const next = [...current];
      const line = next[index];
      const restored =
        line.second_price !== null && line.second_price !== undefined && line.second_price > 0
          ? (line.price_type ?? "standard") === "second"
            ? line.second_price
            : line.standard_price
          : line.standard_price;
      if (restored === null || restored === undefined || restored <= 0) return current;
      next[index] = {
        ...line,
        unit_price: restored,
        price_overridden: undefined,
        below_cost: atOrBelowCostPrice(restored, line.cost_price ?? null),
      };
      return next;
    });
  }

  function handleCreateTerminal() {
    if (newTerminalName.trim() === "") return;
    setError(null);
    createTerminal.mutate(
      {
        name: newTerminalName.trim(),
        industry_category_slug: newTerminalCategory || undefined,
      },
      {
        onSuccess: (terminal) => {
          setNewTerminalName("");
          setNewTerminalCategory("");
          setTerminalId(terminal.id);
        },
        onError: (err) =>
          setError(err instanceof ApiError ? err.message : "Could not create the terminal."),
      },
    );
  }

  function handleOpenShift() {
    if (!activeTerminal) return;
    setError(null);
    openShiftMutation.mutate(
      {
        opening_float: Number(openingFloat || 0),
        idempotency_key:
          typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
            ? `shift-${crypto.randomUUID()}`
            : `shift-${tenantId}-${activeTerminal.id}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      },
      {
        onSuccess: () => setShowShiftDialog(false),
        onError: (err) =>
          setError(err instanceof ApiError ? err.message : "Could not open the shift."),
      },
    );
  }

  function handleCloseShift() {
    if (!openShift) return;
    setError(null);
    closeShiftMutation.mutate(
      {
        shiftId: openShift.id,
        input: {
          actual_cash: Number(closingCash || 0),
          ...(closingNotes.trim() !== "" ? { notes: closingNotes.trim() } : {}),
        },
      },
      {
        onSuccess: (shift) => {
          setShowCloseShiftDialog(false);
          setClosingCash("");
          setClosingNotes("");
          setNotice(
            `Shift closed — counted ${money(shift.actual_cash ?? 0, currency)}, expected ${money(
              shift.expected_cash,
              currency,
            )}, variance ${money(shift.cash_variance ?? 0, currency)}. Reconcile it from POS back office when ready.`,
          );
        },
        onError: (err) =>
          setError(err instanceof ApiError ? err.message : "Could not close the shift."),
      },
    );
  }

  function handleCheckout() {
    if (!activeTerminal) {
      setError("Create or select a POS terminal first.");
      return;
    }
    if (!openShift) {
      setError("Open a shift before making sales.");
      return;
    }
    if (cart.length === 0) {
      setError("The cart is empty.");
      return;
    }
    if (requiresActivitySelection) {
      setError("Select the activity for this sale before checking out.");
      return;
    }
    if (cart.some((line) => line.unit_price <= 0)) {
      setError("Set a unit price above zero for every cart line.");
      return;
    }
    if (discountStale) {
      setError(
        "The discounted product is no longer in the cart. Remove the discount or request a new one.",
      );
      return;
    }
    if (!paymentValid) {
      setError(
        paymentMethod === "cash"
          ? "Cash tendered must be at least the sale total."
          : "Split payments must use at least two methods and add up exactly to the sale total.",
      );
      return;
    }
    const mpesaInvolved =
      paymentMethod === "mpesa" ||
      (paymentMethod === "mixed" && mixedPayments.some((payment) => payment.method === "mpesa"));
    const stkTenderUsed =
      paymentMethod === "mpesa"
        ? mpesaChannel === "stk"
        : paymentMethod === "mixed" &&
          mixedPayments.some(
            (payment) => payment.method === "mpesa" && payment.mpesa_channel === "stk",
          );
    if (stkTenderUsed && mpesaPhone.trim() === "") {
      setError("Enter the customer's M-Pesa phone number to send the STK push.");
      return;
    }

    const input: CreateSaleInput = {
      terminal_id: activeTerminal.id,
      activity_id: resolvedActivityId || undefined,
      discount_request_id: freshAppliedDiscount?.id,
      customer_id: customer?.id,
      sale_discount_amount: saleDiscountAmount > 0 ? saleDiscountAmount : undefined,
      loyalty_redeem_points: loyaltyRedeemPoints > 0 ? loyaltyRedeemPoints : undefined,
      profile_context: {
        ...profileContext,
        order_type: selectedOrderType,
      },
      notes: orderNote.trim() || undefined,
      idempotency_key:
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `pos-${tenantId}-${activeTerminal.id}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      payment_method: paymentMethod,
      mpesa_phone:
        mpesaInvolved && stkTenderUsed ? mpesaPhone.trim() || undefined : undefined,
      mpesa_channel: paymentMethod === "mpesa" ? mpesaChannel : undefined,
      mpesa_reference:
        paymentMethod === "mpesa" && mpesaChannel !== "stk"
          ? mpesaReference.trim() || undefined
          : undefined,
      cash_tendered:
        paymentMethod === "cash"
          ? Number(cashTendered || payableTotal)
          : paymentMethod === "mixed" && cashAllocation > 0
            ? cashReceived
            : undefined,
      payments:
        paymentMethod === "mixed"
          ? mixedPayments.map((line) => ({
              method: line.method,
              amount: Number(line.amount),
              reference: line.reference.trim() || undefined,
              mpesa_channel: line.method === "mpesa" ? line.mpesa_channel : undefined,
            }))
          : undefined,
      items: cart.map((line) => ({
        variant_id: line.variant_id,
        barcode: line.barcode ?? undefined,
        quantity: line.quantity,
        options: line.options.map((option) => option.id),
        tax_amount: line.tax_amount,
        discount_amount: line.discount_amount,
        price_type: line.price_type ?? "standard",
        unit_price: line.price_overridden ? line.unit_price : undefined,
      })),
    };

    setError(null);
    createSale.mutate(input, {
      onSuccess: (sale) => {
        setLastSale(sale);
        setReceiptPopupDismissed(false);
        setReceiptPrintedAt(null);
        setCart([]);
        setAppliedDiscount(null);
        setSaleDiscount("");
        setRedeemPoints("");
        setCustomer(null);
        setActiveCartIndex(-1);
        setNumPad(null);
        if (tenantId && terminalId) {
          localStorage.removeItem(`brathamatu.pos.cart.${tenantId}.${terminalId}`);
        }
        setCashTendered("");
        setMpesaPhone("");
        setMpesaChannel("stk");
        setMpesaReference("");
        setPaymentMethod("cash");
        setOrderNote("");
        setShowOrderNote(false);
        setCartNavActive(false);
        setCartOpen(false);
        if (autoPrintReceipt) {
          printReceipt(sale);
        }
        // Return focus to product search so the next customer can be served
        // without reaching for the mouse.
        window.setTimeout(() => searchInputRef.current?.focus(), 0);
      },
      onError: (err) => setError(err instanceof ApiError ? err.message : "Checkout failed."),
    });
  }

  function printReceipt(sale: PosSale) {
    if (!sale.receipt) {
      setError(
        "This sale has no generated receipt. Please refresh the sale record or contact support.",
      );
      return;
    }
    const branding = brandingQuery.data;
    const receiptHtml = buildReceiptHtml(
      sale,
      branding,
      user?.current_tenant?.name ?? "BrathaMatu",
      { paperWidthMm: deviceConfig.printer.paper_width_mm },
    );
    void printReceiptDocument(
      `Receipt ${sale.receipt.receipt_number}`,
      receiptHtml,
      deviceConfig,
    ).then((outcome) => {
      if (outcome === "skipped") {
        setError("Receipt printing is disabled or the print window was blocked.");
        return;
      }
      setReceiptPrintedAt(Date.now());
    });
    // Failsafe so the notice still retires if the print path never resolves.
    window.setTimeout(() => {
      setReceiptPrintedAt((printed) => printed ?? Date.now());
    }, 12000);
  }

  if (tenantsQuery.isPending) {
    return <div className="py-16 text-center text-gray-500">Loading POS…</div>;
  }

  if (tenantsQuery.isError) {
    return (
      <Alert kind="error">
        Business registration details could not be loaded. Refresh and try again.
      </Alert>
    );
  }
  if (!tenantRegistration) {
    return (
      <Alert kind="error">
        The selected business could not be found. Select a business and try again.
      </Alert>
    );
  }
  if (!hasPosModule) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 p-6">
        <Alert kind="info">
          POS was not selected during this business’s registration. Update the business settings
          before using the POS terminal.
        </Alert>
        <Link
          to="/settings"
          className="inline-flex rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800"
        >
          Open business settings
        </Link>
      </div>
    );
  }
  if (!hasPosModule) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 p-6">
        <Alert kind="info">
          This business is registered for {tenantRegistration.operating_mode.replace(/_/g, " ")},
          not BrathaMatu POS. Change the operating mode in settings to use this terminal.
        </Alert>
        <Link
          to="/settings"
          className="inline-flex rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800"
        >
          Open business settings
        </Link>
      </div>
    );
  }
  if (!canSell) {
    return <Alert kind="error">Your role does not have permission to create POS sales.</Alert>;
  }
  if (terminalsQuery.isError) {
    return (
      <Alert kind="error">
        POS terminals could not be loaded. Check your connection or ask an administrator.
      </Alert>
    );
  }
  if (terminalsQuery.isLoading || ((canOpenShift || canManagePos) && shiftsQuery.isLoading)) {
    return <div className="py-16 text-center text-gray-500">Loading POS…</div>;
  }

  const cashierInitials =
    user?.name
      .split(" ")
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "BM";
  const cashierRoleLabel =
    Array.from(
      new Set(
        (user?.roles ?? [])
          .filter((role) => role.scope === "tenant")
          .map((role) => role.name),
      ),
    )[0] ??
    Array.from(
      new Set(
        (user?.roles ?? [])
          .filter((role) => role.scope !== "workforce")
          .map((role) => role.name),
      ),
    )[0] ??
    "Staff";

  function startNewOrder() {
    if (cart.length > 0) {
      setConfirmNewOrder(true);
      return;
    }
    resetOrder();
  }

  function resetOrder() {
    setCart([]);
    setLastSale(null);
    setSaleDiscount("");
    setRedeemPoints("");
    setPaymentMethod("cash");
    setCashTendered("");
    setMpesaPhone("");
    setMpesaChannel("stk");
    setMpesaReference("");
    setOrderNote("");
    setShowOrderNote(false);
    setCustomer(null);
    setActiveCartIndex(-1);
    setNumPad(null);
    setNotice(null);
    setError(null);
  }

  const padLineIndex =
    activeCartIndex >= 0 && activeCartIndex < cart.length ? activeCartIndex : cart.length - 1;
  const padLine = padLineIndex >= 0 ? cart[padLineIndex] : null;
  const cartItemCount = cart.reduce((sum, line) => sum + line.quantity, 0);
  const customers = customersQuery.data?.customers ?? [];
  const numPadDoneDisabled = numPad?.mode === "quantity" ? !(Number(numPad.draft) > 0) : false;

  function openQuantityPad(index: number) {
    const line = cart[index];
    setActiveCartIndex(index);
    setNumPad({
      mode: "quantity",
      lineIndex: index,
      draft: line ? formatQuantityPick(line.quantity) : "1",
      itemKind: line ? resolveLineKind(line) : undefined,
    });
  }

  function openCashPad() {
    setNumPad({ mode: "cash", lineIndex: null, draft: cashTendered });
  }

  // lineIndex null targets the whole checkout; a number targets that cart line.
  function openDiscountPad(lineIndex: number | null) {
    if (lineIndex !== null) setActiveCartIndex(lineIndex);
    const current =
      lineIndex === null
        ? saleDiscountAmount > 0
          ? String(saleDiscountAmount)
          : ""
        : (cart[lineIndex]?.discount_amount ?? 0) > 0
          ? String(cart[lineIndex].discount_amount)
          : "";
    setNumPad({ mode: "discount", lineIndex, draft: current });
  }

  function handleNumPadKey(key: string) {
    setNumPad((current) => {
      if (!current) return current;
      if (key === "back") return { ...current, draft: current.draft.slice(0, -1) };
      if (!/^[0-9.]$/.test(key)) return current;
      if (key === "." && current.itemKind && !kindAllowsDecimal(current.itemKind)) return current;
      const next = current.draft === "" && key === "." ? "0." : current.draft + key;
      if ((next.match(/\./g) ?? []).length > 1 || next.length > 10) return current;
      if ((next.split(".")[1]?.length ?? 0) > 2) return current;
      return { ...current, draft: next };
    });
  }

  function handleNumPadDone() {
    if (!numPad) return;
    if (numPad.mode === "quantity") {
      let quantity = Number(numPad.draft);
      if (numPad.itemKind && numPad.itemKind !== "measured") {
        quantity = Math.round(quantity);
      }
      if (numPad.lineIndex === null || !Number.isFinite(quantity) || quantity <= 0) {
        setError("Enter a quantity greater than zero.");
        return;
      }
      updateLine(numPad.lineIndex, quantity);
    } else if (numPad.mode === "discount") {
      const amount = Math.round((Number(numPad.draft) || 0) * 100) / 100;
      if (!Number.isFinite(amount) || amount < 0) {
        setError("Enter a valid discount amount.");
        return;
      }
      if (numPad.lineIndex === null) {
        setSaleDiscount(amount > 0 ? String(amount) : "");
      } else {
        const line = cart[numPad.lineIndex];
        if (!line) {
          setNumPad(null);
          return;
        }
        const unitTotal =
          line.unit_price + line.options.reduce((sum, option) => sum + option.price, 0);
        const lineTotal = line.quantity * unitTotal;
        const clamped = Math.min(amount, lineTotal);
        setCart((current) =>
          current.map((entry, position) =>
            position === numPad.lineIndex
              ? { ...entry, discount_amount: clamped > 0 ? clamped : 0 }
              : entry,
          ),
        );
      }
    } else {
      const amount = numPad.draft.trim();
      if (amount !== "" && (!Number.isFinite(Number(amount)) || Number(amount) < 0)) {
        setError("Enter a valid cash amount.");
        return;
      }
      setCashTendered(amount);
    }
    setNumPad(null);
  }

  function holdCurrentOrder() {
    if (cart.length === 0 || !activeTerminal) return;
    const held: HeldOrder = {
      id:
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `held-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      saved_at: new Date().toISOString(),
      label: `${cartItemCount} item${cartItemCount === 1 ? "" : "s"} · ${money(total, currency)}`,
      cart: cart.map((line) => ({ ...line, options: [...line.options] })),
      applied_discount: freshAppliedDiscount,
      sale_discount: saleDiscountAmount > 0 ? String(saleDiscountAmount) : "",
      redeem_points: redeemPoints,
      profile_context: { ...profileContext },
      customer: customer
        ? {
            id: customer.id,
            name: customer.name,
            reward_member: customer.reward_member,
            points_balance: customer.points_balance,
          }
        : null,
      order_note: orderNote,
    };
    resetOrder();
    setHeldOrders((current) => [...current, held]);
    setNotice(`Order held (${held.label}). Resume it any time from Held orders.`);
  }

  function resumeHeldOrder(held: HeldOrder) {
    if (cart.length > 0) holdCurrentOrder();
    setCart(held.cart.map((line) => ({ ...line, options: line.options ?? [] })));
    setAppliedDiscount(held.applied_discount);
    setSaleDiscount(held.sale_discount ?? "");
    setRedeemPoints(held.redeem_points ?? "");
    setProfileContext({ ...held.profile_context });
    setOrderNote(held.order_note);
    setShowOrderNote(held.order_note.trim() !== "");
    setCustomer(
      held.customer
        ? {
            id: held.customer.id,
            name: held.customer.name,
            phone: null,
            email: null,
            loyalty_id: null,
            reward_member: held.customer.reward_member ?? false,
            points_balance: held.customer.points_balance ?? 0,
            active: true,
            notes: null,
            created_at: null,
          }
        : null,
    );
    setLastSale(null);
    setHeldOrders((current) => current.filter((item) => item.id !== held.id));
    setNumPad(null);
    setNotice("Held order restored to the cart.");
  }

  function deleteHeldOrder(id: string) {
    setHeldOrders((current) => current.filter((item) => item.id !== id));
  }

  function handleCreateCustomer() {
    const name = newCustomerName.trim();
    if (!name || !tenantId) return;
    createCustomer.mutate(
      { name, phone: newCustomerPhone.trim() || undefined },
      {
        onSuccess: (created) => {
          setCustomer(created);
          setShowCustomerDialog(false);
          setNewCustomerName("");
          setNewCustomerPhone("");
          setCustomerSearch("");
          setCustomerSearchTerm("");
        },
        onError: (err) =>
          setError(err instanceof ApiError ? err.message : "Could not create the customer."),
      },
    );
  }

  function selectCustomerItem(item: PosCustomer) {
    setCustomer(item);
    setShowCustomerDialog(false);
  }

  function handleCustomerListKeyDown(event: ReactKeyboardEvent<HTMLElement>) {
    const list = customersQuery.data?.customers ?? [];
    if (list.length === 0) return;
    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        setCustomerHighlight((current) =>
          current < 0 ? 0 : Math.min(list.length - 1, current + 1),
        );
        return;
      case "ArrowUp":
        event.preventDefault();
        setCustomerHighlight((current) =>
          current < 0 ? list.length - 1 : Math.max(0, current - 1),
        );
        return;
      case "Home":
        event.preventDefault();
        setCustomerHighlight(0);
        return;
      case "End":
        event.preventDefault();
        setCustomerHighlight(list.length - 1);
        return;
      case "Enter": {
        const item = list[customerHighlight];
        if (customerHighlight >= 0 && item) {
          event.preventDefault();
          selectCustomerItem(item);
        }
        return;
      }
    }
  }

  const brandName = brandingQuery.data?.receipt_title || user?.current_tenant?.name || "BrathaMatu";
  const posAd = brandingQuery.data?.advertisement ?? null;
  const posAdHref = posAd?.link_url || null;

  function activeCartLineIndex(): number {
    return activeCartIndex >= 0 && activeCartIndex < cart.length ? activeCartIndex : -1;
  }

  function moveCartActive(delta: number) {
    setActiveCartIndex((current) => {
      const base = current >= 0 && current < cart.length ? current : delta > 0 ? -1 : cart.length;
      return Math.min(cart.length - 1, Math.max(0, base + delta));
    });
  }

  function adjustActiveCart(delta: number) {
    const index = activeCartLineIndex() >= 0 ? activeCartLineIndex() : cart.length - 1;
    if (index < 0) return;
    const line = cart[index];
    if (delta < 0 && line.quantity <= 1) {
      setPendingRemoveIndex(index);
      return;
    }
    const step = quantityStep(resolveLineKind(line), line.unit);
    updateLine(index, Math.round((line.quantity + delta * step) * 1000) / 1000);
  }

  posKeyHandler.current = (event: KeyboardEvent) => {
    const dialogOpen =
      pendingActivityId !== null ||
      confirmNewOrder ||
      showOrderTypeDialog ||
      showShiftDialog ||
      showNotificationsDialog ||
      showDiscountDialog ||
      showHeldDialog ||
      showCustomerDialog ||
      showBarcodeDialog ||
      detailsProduct !== null ||
      showShortcutHelp ||
      pendingRemoveIndex !== null;
    const action = resolvePosShortcut(event, {
      dialogOpen,
      numPadOpen: numPad !== null,
      cartNavActive,
      cartLength: cart.length,
    }) as PosShortcutAction | null;
    if (!action) return;
    event.preventDefault();
    switch (action) {
      case "focus-search":
        setCartNavActive(false);
        searchInputRef.current?.focus();
        break;
      case "focus-customer":
        setShowCustomerDialog(true);
        break;
      case "quantity": {
        const index = activeCartLineIndex() >= 0 ? activeCartLineIndex() : cart.length - 1;
        if (index >= 0) openQuantityPad(index);
        break;
      }
      case "discount":
        if (cart.length > 0) {
          if (discountAllowanceBlocked && appliedDiscount === null) {
            setError(DISCOUNT_LIMIT_MESSAGE);
          } else {
            setShowDiscountDialog(true);
          }
        }
        break;
      case "refresh":
        void productsQuery.refetch();
        break;
      case "focus-cart":
        if (cart.length === 0) break;
        setCartNavActive(true);
        setActiveCartIndex((current) => (current >= 0 && current < cart.length ? current : 0));
        window.setTimeout(() => cartListRef.current?.focus(), 0);
        break;
      case "hold":
        if (cart.length > 0) holdCurrentOrder();
        break;
      case "checkout":
        if (cart.length > 0) handleCheckout();
        break;
      case "barcode":
        setShowBarcodeDialog(true);
        break;
      case "print-receipt":
        if (lastSale) printReceipt(lastSale);
        break;
      case "shortcut-help":
        setShowShortcutHelp((current) => !current);
        break;
      case "cart-prev":
        moveCartActive(-1);
        break;
      case "cart-next":
        moveCartActive(1);
        break;
      case "cart-plus":
        adjustActiveCart(1);
        break;
      case "cart-minus":
        adjustActiveCart(-1);
        break;
      case "cart-remove": {
        const index = activeCartLineIndex();
        if (index >= 0) setPendingRemoveIndex(index);
        break;
      }
      case "cart-activate": {
        const index = activeCartLineIndex();
        if (index >= 0) openQuantityPad(index);
        break;
      }
      case "cart-exit":
        setCartNavActive(false);
        searchInputRef.current?.focus();
        break;
      case "numpad-input":
        handleNumPadKey(event.key === "Backspace" ? "back" : event.key);
        break;
      case "numpad-done":
        handleNumPadDone();
        break;
      case "numpad-cancel":
        setNumPad(null);
        break;
    }
  };

  return (
    <div className="pos-terminal flex h-screen w-full supports-[height:100dvh]:h-dvh flex-col overflow-hidden bg-slate-100 text-slate-900">
      <header className="flex flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-3 py-2 sm:px-4 lg:border-b-2 lg:border-blue-300 lg:pr-[408px]">
        <button
          type="button"
          ref={menuButtonRef}
          onClick={navigationMenu.open}
          aria-label="Open menu"
          aria-haspopup="dialog"
          aria-expanded={navigationMenu.isOpen}
          aria-controls="app-navigation-drawer"
          title="Menu"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-slate-200 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-2 focus-visible:outline-amber-500"
        >
          <Menu className="h-4 w-4" aria-hidden="true" />
        </button>
        <div className="flex min-w-0 items-center gap-2.5">
          {brandingQuery.data?.logo_url ? (
            <img
              src={brandingQuery.data.logo_url}
              alt=""
              className="h-9 w-9 shrink-0 rounded-xl bg-white object-contain p-1 ring-1 ring-slate-200"
            />
          ) : (
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-400 text-slate-900">
              <Store className="h-4 w-4" aria-hidden="true" />
            </span>
          )}
          <span className="min-w-0">
            <span className="block max-w-40 truncate text-sm font-bold sm:max-w-56">
              {brandName}
            </span>
            <span className="block max-w-40 truncate text-[10px] font-medium uppercase tracking-wide text-slate-400 sm:max-w-56">
              {terminals.length > 0 ? "Point of sale" : "No terminal yet"}
            </span>
          </span>
        </div>

        {visibleTerminals.length > 0 && (
          <div className="flex items-center gap-1.5">
            <span className="hidden text-[10px] font-bold uppercase tracking-wide text-slate-400 xl:inline">
              Terminal
            </span>
            <select
              aria-label="Terminal"
              title="Terminal"
              name="terminal"
              value={activeTerminal?.id ?? ""}
              onChange={(event) => setTerminalId(event.target.value)}
              className="h-9 w-28 truncate rounded-full border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 outline-none transition hover:border-slate-300 focus:border-amber-400 sm:w-36 xl:w-44"
            >
              {visibleTerminals.map((terminal) => (
                <option key={terminal.id} value={terminal.id}>
                  {terminal.name}
                </option>
              ))}
            </select>
          </div>
        )}
        {activeTerminal && activityOptions.length > 0 && (
          <div className="flex items-center gap-1.5">
            <span className="hidden text-[10px] font-bold uppercase tracking-wide text-slate-400 xl:inline">
              Activity
            </span>
            <select
              aria-label="Activity"
              title="Activity"
              name="activity"
              value={resolvedActivityId}
              disabled={activityOptions.length === 1}
              onChange={(event) => requestActivityChange(event.target.value)}
              className="h-9 w-28 truncate rounded-full border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 outline-none transition hover:border-slate-300 focus:border-amber-400 disabled:opacity-60 sm:w-36 xl:w-44"
            >
              {!resolvedActivityId && <option value="">Select activity</option>}
              {activityOptions.map((activity) => (
                <option key={activity.id} value={activity.id}>
                  {activity.name}
                  {activity.assigned_to_terminal ? " · assigned" : ""}
                </option>
              ))}
            </select>
          </div>
        )}
        {activitiesQuery.isError && (
          <span
            role="alert"
            className="rounded-full bg-red-50 px-2.5 py-1 text-[11px] font-semibold text-red-600"
          >
            Activities unavailable
          </span>
        )}

        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <div
            className="flex h-9 items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 px-3 text-xs font-semibold"
            title={online ? "Connected" : "Offline — checkout requires a connection"}
          >
            {online ? (
              <Wifi className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
            ) : (
              <WifiOff className="h-3.5 w-3.5 text-red-500" aria-hidden="true" />
            )}
            <span
              className={
                online ? "hidden text-emerald-700 sm:inline" : "hidden text-red-600 sm:inline"
              }
            >
              {online ? "Online" : "Offline"}
            </span>
          </div>
          <ModuleGuide />
          <button
            type="button"
            onClick={() => setShowShortcutHelp(true)}
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (F12)"
            className="flex h-9 w-9 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
          >
            <Keyboard className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setShowNotificationsDialog(true)}
            aria-label={`Notifications${(notificationsQuery.data?.unread_count ?? 0) > 0 ? `, ${notificationsQuery.data?.unread_count} unread` : ""}`}
            aria-haspopup="dialog"
            aria-expanded={showNotificationsDialog}
            title="Notifications"
            className="relative flex h-9 w-9 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
          >
            <Bell className="h-4 w-4" aria-hidden="true" />
            {(notificationsQuery.data?.unread_count ?? 0) > 0 && (
              <span className="absolute -right-0.5 -top-0.5 flex min-h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-bold text-slate-900">
                {notificationsQuery.data?.unread_count}
              </span>
            )}
          </button>
          <Link
            to="/profile"
            aria-label={`Cashier ${user?.name ?? ""}`}
            title={user?.name ? `${user.name} — ${cashierRoleLabel}` : "Cashier profile"}
            className="flex h-9 items-center gap-2 rounded-full border border-slate-200 bg-slate-50 py-1 pl-1 pr-3 transition hover:bg-slate-100"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-amber-400 text-[10px] font-bold text-slate-900">
              {cashierInitials}
            </span>
            <span className="hidden min-w-0 text-left sm:block">
              <span className="block max-w-28 truncate text-[11px] font-bold leading-tight text-slate-800 lg:max-w-36">
                {user?.name ?? "Cashier"}
              </span>
              <span className="block max-w-28 truncate text-[9px] font-semibold uppercase tracking-wide text-slate-400 lg:max-w-36">
                {cashierRoleLabel}
              </span>
            </span>
          </Link>
        </div>
      </header>

      {(notice ||
        error ||
        unknownBarcode ||
        posClosed ||
        brandingQuery.isError ||
        taxonomyQuery.isError) && (
        <div className="shrink-0 space-y-2 bg-white px-3 py-2 sm:px-4 lg:pr-[408px]">
          {notice && (
            <div
              className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-800"
              role="status"
            >
              <span className="inline-flex items-center gap-2">
                <BadgeCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                {notice}
              </span>
              <button
                type="button"
                aria-label="Dismiss notice"
                title="Dismiss"
                onClick={() => setNotice(null)}
                className="text-emerald-500 hover:text-emerald-800"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}
          {error && <Alert kind="error">{error}</Alert>}
          {posClosed && posHours && (
            <Alert kind="warning">
              POS is closed — {posHours.message}. You can browse products, but sales, shifts and
              returns are disabled until opening time. An administrator has been notified if this
              keeps happening.
            </Alert>
          )}
          {unknownBarcode && (
            <Alert kind="warning">
              <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
                <span>
                  Barcode <strong>{unknownBarcode}</strong> is not in your catalogue. Set it up so
                  it can be sold.
                </span>
                {!isPosCashier(user) && (
                  <Link
                    to="/business/catalogue"
                    search={{ search: unknownBarcode, add_barcode: unknownBarcode }}
                    className="font-semibold underline underline-offset-2"
                  >
                    Add to catalogue
                  </Link>
                )}
              </span>
            </Alert>
          )}
          {brandingQuery.isError && (
            <Alert kind="error">
              Receipt branding could not be loaded. Printed receipts may not include your saved
              customization.
            </Alert>
          )}
          {taxonomyQuery.isError && (
            <Alert kind="error">
              Could not load the business category directory. Refresh and retry before choosing a
              category.
            </Alert>
          )}
        </div>
      )}

      <main className="grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-cols-[minmax(0,1fr)_400px] lg:overflow-hidden">
        <section className="flex min-w-0 flex-col lg:min-h-0 lg:overflow-hidden">
          <div className="flex flex-wrap items-end gap-x-3 gap-y-2 border-b border-slate-200 bg-white px-3 py-2 sm:px-4 lg:border-b-2 lg:border-blue-300">
            {terminals.length === 0 &&
              (canManagePos ? (
                <div className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-slate-50 p-2">
                  <div className="w-36 sm:w-44">
                    <Field
                      label="New terminal"
                      name="terminal_name"
                      value={newTerminalName}
                      onChange={(event) => setNewTerminalName(event.target.value)}
                      placeholder="Till 1"
                    />
                  </div>
                  <div className="w-44 sm:w-52">
                    <Select
                      label="Business category"
                      name="new_terminal_category"
                      value={newTerminalCategory}
                      disabled={
                        activitiesQuery.isLoading ||
                        activitiesQuery.isError ||
                        taxonomyQuery.isLoading ||
                        taxonomyQuery.isError
                      }
                      onChange={(event) => setNewTerminalCategory(event.target.value)}
                    >
                      <option value="">General POS</option>
                      {registeredIndustryCategories.map((category) => {
                        const parent = industryCategories.find(
                          (candidate) => candidate.slug === category.parent_slug,
                        );
                        return (
                          <option key={category.slug} value={category.slug}>
                            {parent ? `${parent.name} / ${category.name}` : category.name}
                          </option>
                        );
                      })}
                    </Select>
                  </div>
                  <Button
                    onClick={handleCreateTerminal}
                    loading={createTerminal.isPending}
                    disabled={
                      newTerminalName.trim() === "" ||
                      activitiesQuery.isLoading ||
                      activitiesQuery.isError
                    }
                  >
                    Create till
                  </Button>
                </div>
              ) : (
                <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-500">
                  No terminal is set up yet. Ask a POS manager to create one.
                </p>
              ))}

            <div className="flex w-full min-w-0 items-end gap-2 sm:w-auto sm:flex-1 sm:max-w-lg">
              <div className="min-w-0 flex-1">
                <PosSearchBox
                  value={search}
                  onValueChange={(value) => {
                    setSearch(value);
                    setSelectedProductIndex(-1);
                  }}
                  results={searchResults}
                  isFetching={productsQuery.isFetching}
                  isError={productsQuery.isError}
                  activeIndex={selectedProductIndex}
                  onActiveIndexChange={setSelectedProductIndex}
                  onSelect={handleSearchSelect}
                  onCodeMiss={(code) => {
                    // Keyboard-wedge scanners (USB/Bluetooth guns) type the code then
                    // press Enter. Only treat barcode-shaped input as a missed scan —
                    // ordinary product-name searches stay silent.
                    if (/^(?=.*\d)[A-Za-z0-9\-_.]{4,29}$/.test(code)) {
                      setSearch("");
                      setSearchTerm("");
                      setSelectedProductIndex(-1);
                      setUnknownBarcode(code);
                    }
                  }}
                  inputRef={searchInputRef}
                />
              </div>
              <div className="w-32 shrink-0 sm:w-44">
                <Field
                  label="Barcode"
                  name="pos_barcode_entry"
                  value={barcodeEntry}
                  onChange={(event) => setBarcodeEntry(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      submitBarcodeEntry();
                    }
                  }}
                  placeholder="Scan or type…"
                  autoComplete="off"
                  disabled={!activeTerminal || lookupBusy}
                  hint={lookupBusy ? "Looking up…" : undefined}
                  inputRef={barcodeInputRef}
                />
              </div>
              <button
                type="button"
                onClick={() => {
                  barcodeInputRef.current?.focus();
                  setShowBarcodeDialog(true);
                }}
                aria-label="Scan barcode"
                title="Scan barcode — camera, scanner or manual entry"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-100 sm:h-10 sm:w-auto sm:gap-1.5 sm:px-3"
              >
                <ScanLine className="h-4 w-4" aria-hidden="true" />
                <span className="hidden text-xs font-semibold sm:inline">Barcode</span>
              </button>
              {deviceConfig.scanner.phone_enabled && (
                <button
                  type="button"
                  onClick={() => setShowPhoneScan(true)}
                  aria-label="Scan with phone"
                  title="Scan with phone — show a QR code and scan with any phone camera"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-700 transition hover:bg-emerald-100 sm:h-10 sm:w-auto sm:gap-1.5 sm:px-3"
                >
                  <Smartphone className="h-4 w-4" aria-hidden="true" />
                  <span className="hidden text-xs font-semibold sm:inline">Phone scan</span>
                </button>
              )}
            </div>
            <p className="sr-only" aria-live="polite">
              {searchResults[selectedProductIndex]
                ? `Highlighted ${searchResults[selectedProductIndex].name}. Press Enter to add it to the order.`
                : "Use the up and down arrow keys to highlight a product, then press Enter to add it."}
            </p>

            <div className="ml-auto flex flex-wrap items-center gap-1.5">
              {activeTerminal && (
                <>
                  <Button
                    variant="secondary"
                    className="h-9 px-3 text-xs font-semibold"
                    aria-haspopup="dialog"
                    aria-expanded={showOrderTypeDialog}
                    onClick={() => setShowOrderTypeDialog(true)}
                  >
                    {selectedOrderType}
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                  <span className="mx-1 hidden h-6 w-px bg-slate-200 lg:block" aria-hidden="true" />
                </>
              )}
              <div className="flex items-center gap-0.5 rounded-full border border-slate-200 bg-slate-50 p-0.5">
                {canManagePos && (
                  <Link
                    to="/pos/back-office"
                    className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-white hover:text-slate-700"
                    aria-label="POS back office"
                    title="POS back office"
                  >
                    <ClipboardList className="h-4 w-4" aria-hidden="true" />
                  </Link>
                )}
                {(canOpenShift || canManagePos) && (
                  <Link
                    to="/pos/shifts"
                    className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-white hover:text-slate-700"
                    aria-label="POS shifts"
                    title="POS shifts"
                  >
                    <Store className="h-4 w-4" aria-hidden="true" />
                  </Link>
                )}
                {canManagePos && hasStocktakingModule && (
                  <Link
                    to="/pos/stocktake"
                    className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-white hover:text-slate-700"
                    aria-label="POS stock-taking"
                    title="POS stock-taking"
                  >
                    <Tags className="h-4 w-4" aria-hidden="true" />
                  </Link>
                )}
              </div>
              <div className="flex items-center gap-2">
                <div className="flex h-9 items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 text-[11px]">
                  <span
                    className={`h-2 w-2 rounded-full ${openShift ? "bg-emerald-500" : "bg-amber-500"}`}
                  />
                  <span className="font-semibold text-slate-700">
                    {openShift ? "Shift open" : "Shift closed"}
                  </span>
                  {openShift && (
                    <span className="text-slate-400">
                      · {money(openShift.opening_float, currency)}
                    </span>
                  )}
                </div>
                {openShift && canCloseShift && canCloseThisShift && (
                  <Button
                    variant="secondary"
                    className="h-9 px-3 text-xs text-red-600 hover:bg-red-50"
                    onClick={() => {
                      setClosingCash("");
                      setClosingNotes("");
                      setShowCloseShiftDialog(true);
                    }}
                  >
                    End shift
                  </Button>
                )}
                {openShift && !canCloseThisShift && (
                  <span
                    className="text-[11px] text-slate-400"
                    title={`Opened by ${openShift.opened_by ?? "another cashier"}`}
                  >
                    Only {openShift.opened_by ?? "the opener"} can close
                  </span>
                )}
                {activeTerminal && !openShift && canOpenShift && (
                  <Button
                    className="h-9 px-3 text-xs"
                    onClick={() => setShowShiftDialog(true)}
                    disabled={posClosed}
                    title={posClosed ? posHours?.message : undefined}
                  >
                    Open shift
                  </Button>
                )}
                {activeTerminal && !openShift && !canOpenShift && (
                  <span className="text-[11px] text-slate-400">Manager required</span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 px-3 pb-1 pt-2 sm:px-4 sm:pt-3">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                {activeTerminal?.profile_key === "restaurant" ? "Menu" : "Products"}
              </h2>
              <p className="text-xs text-slate-400">
                {resolvedActivity ? `${resolvedActivity.name} · ` : ""}
                {productsQuery.data
                  ? `${productsQuery.data.pagination.total} items`
                  : "Browse the catalogue"}
              </p>
            </div>
            <details className="relative">
              <summary className="flex h-9 cursor-pointer list-none items-center rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 transition hover:bg-slate-50">
                Filters
              </summary>
              <div className="absolute right-0 z-20 mt-1 grid w-64 gap-2 rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
                <Field
                  label="Brand"
                  name="pos_brand_filter"
                  value={brand}
                  onChange={(event) => setBrand(event.target.value)}
                  placeholder="Any brand"
                />
                <Select
                  label="Letter"
                  name="pos_letter_filter"
                  value={letter}
                  onChange={(event) => setLetter(event.target.value)}
                >
                  <option value="">All letters</option>
                  {"ABCDEFGHIJKLMNOPQRSTUVWXYZ#".split("").map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </Select>
                <Button
                  variant="secondary"
                  onClick={runSearch}
                  disabled={search.trim() === "" && brand.trim() === "" && letter.trim() === ""}
                >
                  Apply filters
                </Button>
              </div>
            </details>
          </div>

          {(categoriesQuery.data?.length ?? 0) > 0 && (
            <div
              className="flex items-center gap-1.5 overflow-x-auto border-b border-slate-200 bg-white px-3 py-2 sm:px-4"
              role="group"
              aria-label="Browse products by section"
            >
              <button
                type="button"
                onClick={() => {
                  setCategoryTerm("");
                  setSearchPage(1);
                  setSelectedProductIndex(-1);
                }}
                className={`flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition ${
                  categoryTerm === ""
                    ? "border-amber-500 bg-amber-500 text-slate-900"
                    : "border-slate-200 bg-white text-slate-600 hover:border-amber-400 hover:text-slate-900"
                }`}
              >
                All sections
              </button>
              {categoriesQuery.data!.map((category) => {
                const active = categoryTerm === category.id;
                return (
                  <button
                    key={category.id}
                    type="button"
                    onClick={() => {
                      setCategoryTerm(active ? "" : category.id);
                      setSearchPage(1);
                      setSelectedProductIndex(-1);
                    }}
                    className={`flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition ${
                      active
                        ? "border-amber-500 bg-amber-500 text-slate-900"
                        : "border-slate-200 bg-white text-slate-600 hover:border-amber-400 hover:text-slate-900"
                    }`}
                  >
                    <span className="max-w-40 truncate">{category.name}</span>
                    <span
                      className={`rounded-full px-1.5 py-px text-[9px] font-bold ${
                        active ? "bg-slate-900/15 text-slate-900" : "bg-slate-100 text-slate-400"
                      }`}
                    >
                      {category.products_count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-24 pt-2 sm:px-4 lg:pb-3">
            {productsQuery.isFetching && (
              <p role="status" className="mb-2 text-sm text-slate-400">
                Searching…
              </p>
            )}
            <p className="sr-only" aria-live="polite">
              {productsQuery.data && !productsQuery.isFetching
                ? `${productsQuery.data.pagination.total} product${productsQuery.data.pagination.total === 1 ? "" : "s"} found, page ${productsQuery.data.pagination.current_page} of ${productsQuery.data.pagination.last_page}.`
                : ""}
            </p>
            {productsQuery.isError && (
              <Alert kind="error">
                {requiresActivitySelection
                  ? "Select the activity for this sale before searching for products."
                  : "Products could not be loaded. Check the connection and try the search again."}
              </Alert>
            )}
            {(searchTerm !== "" || brandTerm !== "" || letterTerm !== "" || categoryTerm !== "") &&
              !productsQuery.isFetching &&
              searchResults.length === 0 && (
                <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-400">
                  No active products matched this search.
                </p>
              )}
            {searchResults.length === 0 &&
              !productsQuery.isFetching &&
              searchTerm === "" &&
              brandTerm === "" &&
              letterTerm === "" &&
              categoryTerm === "" && (
                <p className="rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-400">
                  No active catalogue products are available for this terminal.
                </p>
              )}
            {searchResults.length > 0 && (
              <ul
                id="pos-product-results"
                className="grid grid-cols-1 gap-2.5 min-[420px]:grid-cols-2 sm:grid-cols-3 xl:grid-cols-4"
                aria-label="Products"
              >
                {searchResults.map((product, index) => {
                  const variant = product.variants.find(
                    (item) => item.status === "active" && item.selling_price !== null,
                  );
                  const price = variant?.selling_price;
                  const belowCost = atOrBelowCostPrice(
                    price,
                    variantCostPrice(variant?.attributes, product.cost_price),
                  );
                  const canAdd = typeof price === "number" && price > 0;
                  const cartQuantity = product.variants.reduce(
                    (quantity, item) =>
                      quantity + (cartQuantityByVariant.quantities.get(item.id) ?? 0),
                    0,
                  );
                  const variantLineIndices = product.variants
                    .map((item) => cartQuantityByVariant.firstIndex.get(item.id))
                    .filter((index): index is number => index !== undefined);
                  const firstLineIndex =
                    variantLineIndices.length > 0 ? Math.min(...variantLineIndices) : -1;
                  return (
                    <li
                      key={product.id}
                      id={`pos-product-${product.id}`}
                      className={`flex flex-col overflow-hidden rounded-2xl border bg-white shadow-sm transition ${
                        selectedProductIndex === index
                          ? "border-amber-500 ring-2 ring-amber-300"
                          : "border-slate-200"
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => openProductDetails(product)}
                        aria-label={`Options for ${product.name}`}
                        title="Product options"
                        className="relative block aspect-[4/3] w-full shrink-0 bg-slate-100"
                      >
                        <ProductImage
                          imageUrl={product.image_url}
                          name={product.name}
                          className="h-full w-full object-cover"
                        />
                        {product.tracking_mode === "service" && (
                          <span className="absolute -right-0.5 -top-0.5 rounded-full bg-sky-600 px-1.5 py-0.5 text-[8px] font-semibold text-white">
                            Svc
                          </span>
                        )}
                      </button>
                      <div className="flex min-h-0 flex-1 flex-col gap-1.5 p-2.5">
                      <button
                        type="button"
                        onClick={() => openProductDetails(product)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="line-clamp-2 break-words text-[15px] font-semibold leading-5 text-slate-800 lg:text-base">
                          {product.name}
                        </p>
                        <p className="mt-0.5 truncate text-xs text-slate-400 lg:text-sm">
                          {product.variants.length > 1
                            ? `${product.variants.length} variants`
                            : (variant?.name ?? product.sku ?? product.base_unit ?? "")}
                          {product.sku ? ` · ${product.sku}` : ""}
                        </p>
                      </button>
                      <div className="flex items-center justify-between gap-2">
                        <p
                          className={`whitespace-nowrap text-sm font-bold leading-none ${belowCost ? "text-red-600" : "text-[#43b02a]"}`}
                          title={belowCost ? "Selling price is at or below cost" : undefined}
                        >
                          {canAdd ? money(price) : "No price"}
                        </p>
                        {cartQuantity > 0 ? (
                          <div
                            className="flex items-center gap-1"
                            aria-label={`${cartQuantity} in current order`}
                          >
                            <button
                              type="button"
                              aria-label={`Remove one ${product.name}`}
                              title="Decrease quantity"
                              onClick={() => {
                                if (firstLineIndex < 0) return;
                                setActiveCartIndex(firstLineIndex);
                                const line = cart[firstLineIndex];
                                const step = quantityStep(resolveLineKind(line), line.unit);
                                if (line.quantity - step <= 0) removeLine(firstLineIndex);
                                else
                                  updateLine(
                                    firstLineIndex,
                                    Math.round((line.quantity - step) * 1000) / 1000,
                                  );
                              }}
                              className="flex h-9 w-9 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-100 active:bg-slate-200"
                            >
                              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <span className="min-w-6 text-center text-xs font-bold text-slate-800">
                              {cartQuantity}
                            </span>
                            <button
                              type="button"
                              aria-label={`Add one ${product.name}`}
                              title="Increase quantity"
                              onClick={() =>
                                variant
                                  ? addToCart(product, undefined, variant.id)
                                  : openProductDetails(product)
                              }
                              disabled={lookupBusy}
                              className="flex h-9 w-9 items-center justify-center rounded-full bg-amber-500 text-slate-900 transition hover:bg-amber-400 active:bg-amber-300 disabled:opacity-50"
                            >
                              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            aria-label={`Add ${product.name}`}
                            onClick={() =>
                              variant
                                ? addToCart(product, undefined, variant.id)
                                : openProductDetails(product)
                            }
                            disabled={lookupBusy}
                            className="flex h-9 shrink-0 items-center gap-1 rounded-full bg-amber-500 px-3 text-xs font-bold text-slate-900 shadow-sm transition hover:bg-amber-400 active:bg-amber-300 disabled:opacity-50"
                          >
                            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            Add
                          </button>
                        )}
                      </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {productsQuery.data && productsQuery.data.pagination.total > 0 && (
              <div className="mt-4 flex flex-col gap-3 border-t border-slate-200 pt-4 text-sm text-slate-500 sm:flex-row sm:items-center sm:justify-between">
                <span>
                  Page {productsQuery.data.pagination.current_page} of{" "}
                  {productsQuery.data.pagination.last_page} · {productsQuery.data.pagination.total}{" "}
                  products
                </span>
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    disabled={searchPage <= 1 || productsQuery.isFetching}
                    onClick={() => setSearchPage((page) => page - 1)}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={
                      searchPage >= productsQuery.data.pagination.last_page ||
                      productsQuery.isFetching
                    }
                    onClick={() => setSearchPage((page) => page + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </div>
        </section>

        <aside
          aria-labelledby="pos-cart-heading"
          className={`flex min-h-0 w-full flex-col overflow-hidden bg-white transition-[transform,visibility] duration-300 ease-out max-lg:fixed max-lg:inset-x-0 max-lg:bottom-0 max-lg:top-auto max-lg:z-40 max-lg:h-[85dvh] max-lg:rounded-t-3xl max-lg:shadow-2xl lg:fixed lg:inset-y-0 lg:right-0 lg:left-auto lg:z-30 lg:w-[400px] lg:rounded-none lg:border-l-2 lg:border-blue-300 lg:shadow-none ${
            cartOpen
              ? "max-lg:visible max-lg:translate-y-0"
              : "max-lg:invisible max-lg:translate-y-full"
          }`}
        >
          <div
            className={`flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 lg:border-b-2 lg:border-blue-300 ${cartOpen ? "" : "max-lg:cursor-pointer"}`}
            onClick={() => {
              if (!cartOpen) setCartOpen(true);
            }}
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
                <ShoppingCart className="h-4 w-4" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2
                  id="pos-cart-heading"
                  className="text-sm font-bold uppercase tracking-wide text-slate-900"
                >
                  Cart
                </h2>
                <p className="truncate text-xs font-medium text-slate-500">
                  {activeTerminal?.name ?? "No terminal"} · {cartItemCount} item
                  {cartItemCount === 1 ? "" : "s"}
                </p>
              </div>
            </div>
            {!cartOpen && (
              <span className="shrink-0 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-800 lg:hidden">
                {money(total, currency)}
              </span>
            )}
            <div
              className={`${cartOpen ? "flex" : "hidden"} items-center gap-1 lg:flex`}
              onClick={(event) => event.stopPropagation()}
            >
              <button
                type="button"
                onClick={startNewOrder}
                disabled={cart.length === 0}
                aria-label="Start a new order"
                title="New order — parks nothing, asks before discarding"
                className="flex h-8 items-center gap-1 rounded-full px-2 text-xs font-bold text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden xl:inline">New</span>
              </button>
              <button
                type="button"
                onClick={holdCurrentOrder}
                disabled={cart.length === 0}
                aria-label="Hold order"
                title="Hold this order"
                className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-40"
              >
                <Pause className="h-4 w-4" aria-hidden="true" />
              </button>
              {heldOrders.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowHeldDialog(true)}
                  aria-label={`Held orders (${heldOrders.length})`}
                  title="Resume a held order"
                  className="relative flex h-8 w-8 items-center justify-center rounded-full bg-amber-100 text-amber-800 transition hover:bg-amber-200"
                >
                  <Play className="h-4 w-4" aria-hidden="true" />
                  <span className="absolute -right-0.5 -top-0.5 flex min-h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-bold text-slate-900">
                    {heldOrders.length}
                  </span>
                </button>
              )}
              <Link
                to="/app"
                aria-label="Exit POS — the current cart is kept on this device"
                title="Exit POS (cart is kept on this device)"
                className="flex h-8 w-8 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-800"
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
              </Link>
            </div>
            {cartOpen && (
              <button
                type="button"
                aria-label="Close cart"
                title="Close cart"
                onClick={(event) => {
                  event.stopPropagation();
                  setCartOpen(false);
                }}
                className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 lg:hidden"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          <div
            id="pos-checkout-scroll"
            className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-3"
          >
            <div className={checkoutStep === 2 ? "max-lg:hidden space-y-3" : "space-y-3"}>
              <div
                className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 transition ${
                  customer
                    ? "border-amber-200 bg-amber-50"
                    : "border-slate-200 bg-slate-50 hover:border-amber-400 hover:bg-amber-50/60"
                }`}
              >
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                    customer ? "bg-amber-200 text-amber-800" : "bg-slate-200 text-slate-500"
                  }`}
                >
                  <User className="h-4 w-4" aria-hidden="true" />
                </div>
                <button
                  type="button"
                  onClick={() => setShowCustomerDialog(true)}
                  className="min-w-0 flex-1 text-left"
                  aria-label={
                    customer
                      ? `Customer ${customer.name} — tap to change`
                      : "Attach a customer — currently a walk-in sale"
                  }
                >
                  <p className="text-[10px] font-bold uppercase tracking-wide text-slate-400">
                    Customer
                  </p>
                  <p className="truncate text-xs font-bold text-slate-800">
                    {customer ? customer.name : "Walk-in customer"}
                  </p>
                  {!customer && (
                    <p className="truncate text-[10px] font-medium text-slate-400">
                      Tap to attach a customer
                    </p>
                  )}
                </button>
                {customer ? (
                  <>
                    <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-emerald-700">
                      Attached
                    </span>
                    <button
                      type="button"
                      aria-label={`Remove customer ${customer.name}`}
                      onClick={() => setCustomer(null)}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-amber-100 hover:text-slate-700"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </>
                ) : (
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" aria-hidden="true" />
                )}
              </div>

              {activeTerminal?.profile_key === "restaurant" && selectedOrderType === "Dine in" && (
                <Field
                  label="Select table"
                  name="pos_table_reference"
                  value={profileContext.table_reference ?? ""}
                  onChange={(event) =>
                    setProfileContext((current) => ({
                      ...current,
                      table_reference: event.target.value,
                    }))
                  }
                  placeholder="Table 12"
                />
              )}
              {activeTerminal?.profile_key === "wholesale" && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <Field
                    label="Customer reference"
                    name="pos_wholesale_customer_reference"
                    value={profileContext.customer_reference ?? ""}
                    onChange={(event) =>
                      setProfileContext((current) => ({
                        ...current,
                        customer_reference: event.target.value,
                      }))
                    }
                  />
                  <Field
                    label="Delivery mode"
                    name="pos_delivery_mode"
                    value={profileContext.delivery_mode ?? ""}
                    onChange={(event) =>
                      setProfileContext((current) => ({
                        ...current,
                        delivery_mode: event.target.value,
                      }))
                    }
                    placeholder="delivery / collection"
                  />
                </div>
              )}
              {activeTerminal?.profile_key === "salon" && (
                <div className="grid gap-2 sm:grid-cols-2">
                  <Field
                    label="Customer reference"
                    name="pos_salon_customer_reference"
                    value={profileContext.customer_reference ?? ""}
                    onChange={(event) =>
                      setProfileContext((current) => ({
                        ...current,
                        customer_reference: event.target.value,
                      }))
                    }
                  />
                  <Field
                    label="Service type"
                    name="pos_service_type"
                    value={profileContext.service_type ?? ""}
                    onChange={(event) =>
                      setProfileContext((current) => ({
                        ...current,
                        service_type: event.target.value,
                      }))
                    }
                  />
                </div>
              )}
              {activeTerminal?.profile_key === "hardware" && (
                <Field
                  label="Measurement unit"
                  name="pos_measurement_unit"
                  value={profileContext.measurement_unit ?? ""}
                  onChange={(event) =>
                    setProfileContext((current) => ({
                      ...current,
                      measurement_unit: event.target.value,
                    }))
                  }
                  placeholder="metres"
                />
              )}
              {activeTerminal?.profile_key === "pharmacy" && (
                <Field
                  label="Dispensing reference"
                  name="pos_dispensing_reference"
                  value={profileContext.dispensing_reference ?? ""}
                  onChange={(event) =>
                    setProfileContext((current) => ({
                      ...current,
                      dispensing_reference: event.target.value,
                    }))
                  }
                />
              )}
              {activeTerminal?.profile_key === "hotel" && (
                <Field
                  label="Room or booking reference"
                  name="pos_room_or_booking_reference"
                  value={profileContext.room_or_booking_reference ?? ""}
                  onChange={(event) =>
                    setProfileContext((current) => ({
                      ...current,
                      room_or_booking_reference: event.target.value,
                    }))
                  }
                />
              )}
              {activeTerminal?.profile_key === "fuel" && (
                <Field
                  label="Pump or meter reference"
                  name="pos_pump_or_meter_reference"
                  value={profileContext.pump_or_meter_reference ?? ""}
                  onChange={(event) =>
                    setProfileContext((current) => ({
                      ...current,
                      pump_or_meter_reference: event.target.value,
                    }))
                  }
                />
              )}

              {cart.length === 0 ? (
                <div className="flex min-h-28 flex-col items-center justify-center rounded-2xl border border-dashed border-slate-300 bg-slate-50 px-3 py-6 text-center">
                  <ShoppingCart className="mb-2 h-6 w-6 text-slate-300" aria-hidden="true" />
                  <p className="text-sm font-semibold text-slate-500">Cart is empty</p>
                  <p className="mt-1 text-xs text-slate-400">
                    Tap a product to add it to the order.
                  </p>
                </div>
              ) : (
                <ul
                  ref={cartListRef}
                  tabIndex={-1}
                  aria-label="Current order lines"
                  className="space-y-2 rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                  onFocus={() => setCartNavActive(true)}
                >
                  {cart.map((line, index) => {
                    const unitTotal =
                      line.unit_price + line.options.reduce((sum, option) => sum + option.price, 0);
                    const isPadTarget = index === padLineIndex;
                    const isKeyTarget = cartNavActive && index === activeCartIndex;
                    return (
                      <li
                        key={`${line.variant_id}:${line.price_type ?? "standard"}:${line.price_overridden ? `custom:${line.unit_price}` : "catalogue"}:${line.options
                          .map((option) => option.id)
                          .sort()
                          .join("|")}`}
                        id={`pos-cart-line-${index}`}
                        className={`rounded-xl border p-2.5 transition ${
                          isKeyTarget
                            ? "border-amber-500 bg-amber-50 ring-2 ring-amber-300"
                            : isPadTarget
                              ? "border-amber-400 bg-amber-50/60"
                              : "border-slate-200 bg-white"
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <ProductImage
                              imageUrl={line.image_url}
                              name={line.product_name}
                              className="h-9 w-9 shrink-0 rounded-lg object-cover"
                            />
                            <div className="min-w-0">
                              <p className="truncate text-xs font-bold text-slate-800">
                                {line.product_name}
                                {resolveLineKind(line) === "service" && (
                                  <span className="ml-1.5 rounded-full bg-violet-100 px-1.5 py-0.5 align-middle text-[9px] font-bold uppercase tracking-wide text-violet-700">
                                    Service
                                  </span>
                                )}
                              </p>
                              <p className="mt-0.5 truncate text-[10px] font-medium text-slate-500">
                                {[line.sku, line.unit].filter(Boolean).join(" · ")}
                                {line.options.length > 0
                                  ? ` · ${line.options.map((option) => option.label).join(", ")}`
                                  : ""}
                              </p>
                              {line.price_overridden && (
                                <p className="mt-0.5 text-[10px] font-bold text-amber-600">
                                  Custom price
                                  {line.standard_price
                                    ? ` · catalogue ${money(line.standard_price, currency)}`
                                    : ""}
                                </p>
                              )}
                            </div>
                          </div>
                          <button
                            type="button"
                            aria-label={`Remove ${line.product_name} from order`}
                            title="Remove item"
                            onClick={() => removeLine(index)}
                            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-red-50 hover:text-red-500"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              aria-label={`Decrease quantity of ${line.product_name}`}
                              title="Decrease quantity"
                              onClick={() => {
                                setActiveCartIndex(index);
                                const step = quantityStep(resolveLineKind(line), line.unit);
                                if (line.quantity - step <= 0) removeLine(index);
                                else
                                  updateLine(
                                    index,
                                    Math.round((line.quantity - step) * 1000) / 1000,
                                  );
                              }}
                              className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 text-slate-600 transition hover:bg-slate-100"
                            >
                              <Minus className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              aria-label={`Set quantity for ${line.product_name}`}
                              title="Set quantity"
                              onClick={() => openQuantityPad(index)}
                              className="h-8 min-w-12 rounded-lg border border-slate-200 bg-white px-2 text-center text-xs font-bold text-slate-800 transition hover:border-amber-400 focus-visible:outline-2 focus-visible:outline-amber-500"
                            >
                              {formatQuantityPick(line.quantity)}
                            </button>
                            <button
                              type="button"
                              aria-label={`Increase quantity of ${line.product_name}`}
                              title="Increase quantity"
                              onClick={() => {
                                setActiveCartIndex(index);
                                const step = quantityStep(resolveLineKind(line), line.unit);
                                updateLine(index, Math.round((line.quantity + step) * 1000) / 1000);
                              }}
                              className="flex h-8 w-8 items-center justify-center rounded-full border border-slate-200 text-slate-600 transition hover:bg-slate-100"
                            >
                              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          </div>
                          <div className="text-right">
                            <p
                              className={`text-[10px] font-medium ${line.below_cost ? "text-red-600" : "text-slate-500"}`}
                              title={
                                line.below_cost ? "Selling price is at or below cost" : undefined
                              }
                            >
                              {money(unitTotal, currency)} each
                            </p>
                            <p
                              className={`text-xs font-bold ${line.below_cost ? "text-red-600" : "text-slate-800"}`}
                            >
                              {money(line.quantity * unitTotal, currency)}
                            </p>
                          </div>
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          {line.second_price !== null &&
                            line.second_price !== undefined &&
                            line.second_price > 0 && (
                              <button
                                type="button"
                                aria-pressed={(line.price_type ?? "standard") === "second"}
                                title={
                                  (line.price_type ?? "standard") === "second"
                                    ? `Switch back to standard price ${money(line.standard_price ?? 0, currency)}`
                                    : `Charge the second price ${money(line.second_price, currency)} instead`
                                }
                                onClick={() => toggleLinePriceType(index)}
                                className={`rounded-full border px-2.5 py-1 text-[10px] font-bold transition ${
                                  (line.price_type ?? "standard") === "second"
                                    ? "border-indigo-300 bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
                                    : "border-slate-200 text-slate-500 hover:border-indigo-300 hover:text-indigo-700"
                                }`}
                              >
                                {(line.price_type ?? "standard") === "second"
                                  ? "2nd price"
                                  : `Use 2nd price · ${money(line.second_price, currency)}`}
                              </button>
                            )}
                          <button
                            type="button"
                            aria-pressed={priceEditIndex === index}
                            title={
                              line.price_overridden
                                ? "Change the custom price or reset to catalogue price"
                                : "Sell this line at a different price"
                            }
                            onClick={() => {
                              setPriceEditIndex(priceEditIndex === index ? null : index);
                              setPriceEditValue(String(line.unit_price));
                            }}
                            className={`rounded-full border px-2.5 py-1 text-[10px] font-bold transition ${
                              line.price_overridden
                                ? "border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100"
                                : "border-slate-200 text-slate-500 hover:border-amber-400 hover:text-slate-800"
                            }`}
                          >
                            {line.price_overridden ? "Custom price" : "Set price"}
                          </button>
                          {canGiveDiscount && (
                            <button
                              type="button"
                              disabled={discountAllowanceBlocked}
                              title={
                                discountAllowanceBlocked
                                  ? DISCOUNT_LIMIT_MESSAGE
                                  : "Apply a discount to this item"
                              }
                              onClick={() => openDiscountPad(index)}
                              className={`rounded-full border px-2.5 py-1 text-[10px] font-bold transition disabled:opacity-40 ${
                                line.discount_amount > 0
                                  ? "border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                                  : "border-slate-200 text-slate-500 hover:border-amber-400 hover:text-slate-800"
                              }`}
                            >
                              {line.discount_amount > 0
                                ? `Discount −${money(line.discount_amount, currency)}`
                                : "Add discount"}
                            </button>
                          )}
                        </div>
                        {priceEditIndex === index && (
                          <div className="mt-2 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/60 px-2.5 py-2">
                            <span className="text-[10px] font-bold uppercase tracking-wide text-amber-700">
                              Unit price
                            </span>
                            <input
                              type="number"
                              min="0"
                              step="any"
                              inputMode="decimal"
                              autoFocus
                              value={priceEditValue}
                              onChange={(event) => setPriceEditValue(event.target.value)}
                              onKeyDown={(event) => {
                                if (event.key === "Enter") applyLinePrice(index, priceEditValue);
                                if (event.key === "Escape") {
                                  setPriceEditIndex(null);
                                  setPriceEditValue("");
                                }
                              }}
                              className="h-8 w-28 rounded-lg border border-amber-300 bg-white px-2 text-xs font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-400"
                              aria-label={`Custom unit price for ${line.product_name}`}
                            />
                            <button
                              type="button"
                              onClick={() => applyLinePrice(index, priceEditValue)}
                              className="rounded-lg bg-amber-500 px-2.5 py-1.5 text-[10px] font-bold text-white hover:bg-amber-600"
                            >
                              Apply
                            </button>
                            {line.price_overridden && (
                              <button
                                type="button"
                                onClick={() => resetLinePrice(index)}
                                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-[10px] font-bold text-slate-600 hover:bg-white"
                              >
                                Reset
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setPriceEditIndex(null);
                                setPriceEditValue("");
                              }}
                              className="text-[10px] font-bold text-slate-400 hover:text-slate-600"
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}

              <button
                type="button"
                aria-expanded={showOrderNote}
                onClick={() => setShowOrderNote((show) => !show)}
                className="inline-flex min-h-8 items-center rounded-full border border-slate-200 bg-slate-50 px-3 text-[10px] font-bold text-slate-600 transition hover:bg-slate-100"
              >
                {activeTerminal?.profile_key === "restaurant" ? "Cooking request" : "Order note"}
              </button>
              {showOrderNote && (
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-slate-700">
                    {activeTerminal?.profile_key === "restaurant"
                      ? "Kitchen or delivery instructions"
                      : "Order note"}
                  </span>
                  <textarea
                    value={orderNote}
                    maxLength={1000}
                    rows={2}
                    onChange={(event) => setOrderNote(event.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-800 focus:outline-2 focus:outline-amber-400"
                  />
                </label>
              )}
            </div>
            <div className={checkoutStep === 1 ? "max-lg:hidden space-y-3" : "space-y-3"}>
              {(cartInsights.length > 0 || deliverySuggestion) && (
                <div className="space-y-1.5 rounded-xl border border-sky-200 bg-sky-50 p-3">
                  {cartInsights.map((insight) => (
                    <p key={insight} className="text-xs font-semibold text-sky-900">
                      {insight}
                    </p>
                  ))}
                  {deliverySuggestion && (
                    <button
                      type="button"
                      onClick={() => setShowOrderTypeDialog(true)}
                      className="text-xs font-bold text-sky-800 underline underline-offset-2 hover:text-sky-950"
                    >
                      Heavy order? Switch order type to {deliverySuggestion} →
                    </button>
                  )}
                </div>
              )}

              <div className="space-y-1.5 rounded-xl bg-slate-50 p-3">
                <div className="flex justify-between text-sm font-bold text-slate-700">
                  <span>Subtotal</span>
                  <span>{money(subtotal, currency)}</span>
                </div>
                <div className="flex justify-between text-sm font-bold text-slate-700">
                  <span>Tax</span>
                  <span>{money(taxTotal, currency)}</span>
                </div>
                <div className="flex justify-between text-sm font-bold text-slate-700">
                  <span>Discount</span>
                  <span>
                    -{money(discountTotal + saleDiscountAmount + approvedDiscountTotal, currency)}
                  </span>
                </div>
                {canGiveDiscount && cart.length > 0 && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-600">Sale discount</span>
                    <button
                      type="button"
                      disabled={discountAllowanceBlocked}
                      title={
                        discountAllowanceBlocked
                          ? DISCOUNT_LIMIT_MESSAGE
                          : "Apply a discount to the whole checkout"
                      }
                      onClick={() => openDiscountPad(null)}
                      className={`rounded-full border px-2.5 py-1 text-[11px] font-bold transition disabled:opacity-40 ${
                        saleDiscountAmount > 0
                          ? "border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                          : "border-slate-200 text-slate-500 hover:border-amber-400 hover:text-slate-800"
                      }`}
                    >
                      {saleDiscountAmount > 0
                        ? `−${money(saleDiscountAmount, currency)} · edit`
                        : "Add"}
                    </button>
                  </div>
                )}
                {saleDiscountAmount > 0 && (
                  <p className="text-xs font-semibold text-emerald-600">
                    Sale discount −{money(saleDiscountAmount, currency)}
                  </p>
                )}
                {effectiveAppliedDiscount && (
                  <p className="text-xs font-semibold text-emerald-600">
                    Approved discount: {effectiveAppliedDiscount.label} −
                    {money(effectiveAppliedDiscount.amount, currency)}
                  </p>
                )}
                {discountStale && (
                  <div
                    className="flex items-center justify-between gap-2 text-xs font-semibold text-amber-600"
                    role="alert"
                  >
                    <span>
                      The discounted product left the cart — remove or re-request the discount.
                    </span>
                    <button
                      type="button"
                      className="shrink-0 rounded-full border border-amber-300 px-2 py-0.5"
                      onClick={removeAppliedDiscount}
                    >
                      Remove
                    </button>
                  </div>
                )}
                {loyaltyRedeemAvailable && (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-600">
                        Loyalty points ({memberPoints.toLocaleString()} available)
                      </span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={0}
                          step={1}
                          inputMode="numeric"
                          value={redeemPoints}
                          onChange={(event) => setRedeemPoints(event.target.value)}
                          placeholder="0"
                          aria-label="Points to redeem"
                          className="w-20 rounded-lg border border-slate-200 bg-white px-2 py-1 text-right text-xs font-bold text-slate-800 focus:border-amber-400 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setRedeemPoints(String(memberPoints))}
                          className="rounded-full border border-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-500 hover:border-amber-400 hover:text-slate-800"
                        >
                          Max
                        </button>
                      </div>
                    </div>
                    {requestedRedeemPoints > 0 && loyaltyRedeemPoints === 0 && (
                      <p className="text-[11px] font-semibold text-amber-600">
                        Minimum redemption is {loyaltyMinRedeem} points
                        {loyaltyPointValue > 0
                          ? ` (${money(loyaltyMinRedeem * loyaltyPointValue, currency)} off)`
                          : ""}
                        .
                      </p>
                    )}
                    {loyaltyDiscountAmount > 0 && (
                      <p className="text-xs font-semibold text-emerald-600">
                        Points discount −{money(loyaltyDiscountAmount, currency)} (
                        {loyaltyRedeemPoints.toLocaleString()} pts)
                      </p>
                    )}
                  </div>
                )}
                <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-bold text-slate-900 lg:border-t-2 lg:border-blue-300">
                  <span>Total</span>
                  <span>{money(payableTotal, currency)}</span>
                </div>
                {discountAllowanceBlocked && (
                  <p className="text-xs font-semibold text-amber-600">{DISCOUNT_LIMIT_MESSAGE}</p>
                )}
              </div>

              <div className="space-y-3 border-t border-slate-100 pt-3 lg:border-t-2 lg:border-blue-300">
                <Select
                  label="Payment method"
                  name="payment_method"
                  value={paymentMethod}
                  onChange={(event) => {
                    setPaymentMethod(event.target.value as "cash" | "mpesa" | "card" | "mixed");
                    setError(null);
                  }}
                >
                  <option value="cash">Cash</option>
                  <option value="mpesa">M-Pesa</option>
                  <option value="card">Card</option>
                  <option value="mixed">Mixed / split</option>
                </Select>
                {paymentMethod === "mpesa" && (
                  <MpesaChannelSelect
                    value={mpesaChannel}
                    onChange={setMpesaChannel}
                    info={mpesaChannelInfo}
                    name="mpesa_channel"
                  />
                )}
                {paymentMethod === "mpesa" && mpesaChannel === "stk" && (
                  <Field
                    label="M-Pesa phone number"
                    name="mpesa_phone"
                    type="tel"
                    inputMode="tel"
                    value={mpesaPhone}
                    onChange={(event) => setMpesaPhone(event.target.value)}
                    placeholder="0712 345 678"
                    hint="An STK push prompt will be sent to this number to approve the payment."
                  />
                )}
                {paymentMethod === "mpesa" && mpesaChannel !== "stk" && (
                  <Field
                    label="M-Pesa confirmation code"
                    name="mpesa_reference"
                    value={mpesaReference}
                    onChange={(event) => setMpesaReference(event.target.value)}
                    placeholder="e.g. QGH7X2KM4P"
                    hint="The code the customer receives after paying — kept for reconciliation."
                  />
                )}
                {paymentMethod === "mpesa" &&
                  mpesaChannel === "stk" &&
                  activeTerminal?.mpesa_stk?.configured === false && (
                    <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
                      M-Pesa STK is not configured for this business — the sale will be recorded
                      without an STK prompt. Ask a manager to add Daraja credentials in Settings →
                      M-Pesa.
                    </p>
                  )}
                {paymentMethod === "cash" && (
                  <div className="grid gap-2 sm:grid-cols-[1fr_auto] sm:items-end">
                    <Field
                      label="Cash tendered"
                      name="cash_tendered"
                      type="number"
                      min={0}
                      step="0.01"
                      value={cashTendered}
                      onChange={(event) => setCashTendered(event.target.value)}
                      placeholder={total.toFixed(2)}
                      hint={
                        cashReceived < total
                          ? "Below the sale total."
                          : `Change: ${money(change, currency)}`
                      }
                    />
                    <Button variant="secondary" onClick={openCashPad} disabled={cart.length === 0}>
                      Keypad
                    </Button>
                  </div>
                )}
                {paymentMethod === "mixed" && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-sm font-bold text-slate-800">Split tender</p>
                      <Button
                        variant="secondary"
                        disabled={mixedPayments.length >= 3}
                        onClick={() =>
                          setMixedPayments((current) => [
                            ...current,
                            { method: "card", amount: "", reference: "", mpesa_channel: "stk" },
                          ])
                        }
                      >
                        Add method
                      </Button>
                    </div>
                    {mixedPayments.map((line, index) => (
                      <div
                        key={index}
                        className="grid grid-cols-1 items-end gap-2 rounded-xl border border-slate-200 p-3 sm:grid-cols-2"
                      >
                        <Select
                          label={`Method ${index + 1}`}
                          name={`mixed_payment_method_${index}`}
                          value={line.method}
                          onChange={(event) =>
                            setMixedPayments((current) =>
                              current.map((item, row) =>
                                row === index
                                  ? {
                                      ...item,
                                      method: event.target.value as MixedPaymentLine["method"],
                                    }
                                  : item,
                              ),
                            )
                          }
                        >
                          <option value="cash">Cash</option>
                          <option value="mpesa">M-Pesa</option>
                          <option value="card">Card</option>
                        </Select>
                        <Field
                          label={`Amount ${index + 1}`}
                          name={`mixed_payment_amount_${index}`}
                          type="number"
                          min={0.01}
                          step="0.01"
                          value={line.amount}
                          onChange={(event) =>
                            setMixedPayments((current) =>
                              current.map((item, row) =>
                                row === index ? { ...item, amount: event.target.value } : item,
                              ),
                            )
                          }
                        />
                        <Field
                          label={`Reference ${index + 1}`}
                          name={`mixed_payment_reference_${index}`}
                          value={line.reference}
                          onChange={(event) =>
                            setMixedPayments((current) =>
                              current.map((item, row) =>
                                row === index ? { ...item, reference: event.target.value } : item,
                              ),
                            )
                          }
                          hint={
                            line.method === "mpesa" && line.mpesa_channel !== "stk"
                              ? "M-Pesa confirmation code"
                              : undefined
                          }
                        />
                        {line.method === "mpesa" && (
                          <MpesaChannelSelect
                            label={`M-Pesa channel ${index + 1}`}
                            name={`mixed_mpesa_channel_${index}`}
                            value={line.mpesa_channel}
                            info={mpesaChannelInfo}
                            onChange={(channel) =>
                              setMixedPayments((current) =>
                                current.map((item, row) =>
                                  row === index ? { ...item, mpesa_channel: channel } : item,
                                ),
                              )
                            }
                          />
                        )}
                        <Button
                          variant="danger"
                          disabled={mixedPayments.length <= 2}
                          onClick={() =>
                            setMixedPayments((current) => current.filter((_, row) => row !== index))
                          }
                        >
                          Remove
                        </Button>
                      </div>
                    ))}
                    {mixedPayments.some(
                      (line) => line.method === "mpesa" && line.mpesa_channel === "stk",
                    ) && (
                      <Field
                        label="M-Pesa phone number"
                        name="mpesa_phone"
                        type="tel"
                        inputMode="tel"
                        value={mpesaPhone}
                        onChange={(event) => setMpesaPhone(event.target.value)}
                        placeholder="0712 345 678"
                        hint="An STK push prompt will be sent to this number for each STK tender."
                      />
                    )}
                    {mixedPayments.some(
                      (line) => line.method === "mpesa" && line.mpesa_channel === "stk",
                    ) &&
                      activeTerminal?.mpesa_stk?.configured === false && (
                        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
                          M-Pesa STK is not configured for this business — the sale will be
                          recorded without an STK prompt. Ask a manager to add Daraja credentials
                          in Settings → M-Pesa.
                        </p>
                      )}
                    <p className="text-xs text-slate-400">
                      Split total: {money(mixedTotalCents / 100, currency)} of{" "}
                      {money(payableTotal, currency)}.
                      {!mixedPaymentValid &&
                        " Amounts must match the total and use different methods."}
                    </p>
                    {cashAllocation > 0 && (
                      <Field
                        label="Cash received for split"
                        name="mixed_cash_tendered"
                        type="number"
                        min={cashAllocation}
                        step="0.01"
                        value={cashTendered}
                        onChange={(event) => setCashTendered(event.target.value)}
                        placeholder={cashAllocation.toFixed(2)}
                        hint={`Cash change: ${money(change, currency)}`}
                      />
                    )}
                  </div>
                )}
                <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                  <div className="min-w-0">
                    {effectiveAppliedDiscount ? (
                      <>
                        <p className="truncate text-xs font-semibold text-emerald-700">
                          {effectiveAppliedDiscount.label}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Discount −{money(effectiveAppliedDiscount.amount, currency)}
                        </p>
                      </>
                    ) : discountTotal + saleDiscountAmount > 0 ? (
                      <>
                        <p className="truncate text-xs font-semibold text-emerald-700">
                          Direct discounts applied
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Discount −{money(discountTotal + saleDiscountAmount, currency)}
                        </p>
                      </>
                    ) : (
                      <p className="text-xs font-semibold text-slate-600">No discount applied</p>
                    )}
                    {discountStale && (
                      <p className="text-[11px] text-amber-600">
                        The discounted item left the cart — remove or re-request the discount.
                      </p>
                    )}
                  </div>
                  {effectiveAppliedDiscount ? (
                    <Button variant="secondary" onClick={removeAppliedDiscount}>
                      Remove
                    </Button>
                  ) : (
                    <Button
                      variant="secondary"
                      disabled={!canOpenDiscountDialog}
                      onClick={() => {
                        if (discountAllowanceBlocked && appliedDiscount === null) {
                          setError(DISCOUNT_LIMIT_MESSAGE);
                        } else {
                          setShowDiscountDialog(true);
                        }
                      }}
                    >
                      Discount
                    </Button>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="sticky bottom-0 z-10 shrink-0 border-t border-slate-200 bg-white px-4 py-3 shadow-[0_-4px_12px_-6px_rgb(0_0_0/0.15)] lg:static lg:shadow-none">
            {numPad && numPad.mode !== "discount" ? (
              <PosNumPad
                title={
                  numPad.mode === "quantity"
                    ? `Quantity — ${padLine?.product_name ?? "item"}`
                    : "Cash tendered"
                }
                value={numPad.draft}
                onKey={handleNumPadKey}
                onCancel={() => setNumPad(null)}
                onDone={handleNumPadDone}
                doneDisabled={numPadDoneDisabled}
                decimalAllowed={
                  numPad.mode !== "quantity" ||
                  !numPad.itemKind ||
                  kindAllowsDecimal(numPad.itemKind)
                }
                quickPicks={
                  numPad.mode === "quantity" && numPad.itemKind && padLine
                    ? quantityQuickPicks(numPad.itemKind, padLine.unit)
                    : undefined
                }
                onPick={(picked) =>
                  setNumPad((current) => (current ? { ...current, draft: picked } : current))
                }
              />
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 px-1 lg:hidden">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                    {checkoutStep === 1 ? "Step 1 of 2 · Review order" : "Step 2 of 2 · Payment"}
                  </span>
                  {checkoutStep === 2 && (
                    <button
                      type="button"
                      onClick={() => {
                        setCheckoutStep(1);
                        document.getElementById("pos-checkout-scroll")?.scrollTo({ top: 0 });
                      }}
                      className="text-xs font-semibold text-sky-700"
                    >
                      ← Review items
                    </button>
                  )}
                </div>
                {!paymentValid && checkoutStep === 2 && (
                  <p className="px-1 text-[11px] font-medium text-amber-600 lg:hidden">
                    {paymentMethod === "cash"
                      ? "Cash tendered is below the sale total."
                      : "Split payments must add up to the total with different methods."}
                  </p>
                )}
                <label className="flex items-center gap-2 px-1 text-xs font-medium text-slate-600">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-slate-300"
                    checked={autoPrintReceipt}
                    onChange={(event) => setAutoPrintReceipt(event.target.checked)}
                  />
                  Print receipt automatically after payment
                </label>
                <button
                  type="button"
                  onClick={() => setShowCustomerDialog(true)}
                  className="flex h-12 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 text-sm font-semibold text-slate-500 transition hover:border-amber-400 hover:text-amber-700"
                >
                  <User className="h-4 w-4" aria-hidden="true" />
                  {customer ? `Customer · ${customer.name}` : "Add customer"}
                </button>
                <div className="grid grid-cols-[auto_minmax(0,1fr)] gap-2">
                  <button
                    type="button"
                    onClick={startNewOrder}
                    disabled={cart.length === 0}
                    className="flex h-12 items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-4 text-sm font-bold text-red-600 transition hover:bg-red-100 disabled:opacity-40"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    Clear
                  </button>
                  <div className="min-w-0">
                    <Button
                      className="hidden h-12 w-full !bg-amber-500 !text-slate-900 hover:!bg-amber-400 lg:flex"
                      onClick={handleCheckout}
                      loading={createSale.isPending}
                      disabled={
                        cart.length === 0 ||
                        !openShift ||
                        !activeTerminal ||
                        !paymentValid ||
                        requiresActivitySelection ||
                        discountStale ||
                        posClosed ||
                        !online
                      }
                      aria-label="Complete sale"
                    >
                      Pay {money(payableTotal, currency)}
                    </Button>
                    <Button
                      className="h-12 w-full !bg-amber-500 !text-slate-900 hover:!bg-amber-400 lg:hidden"
                      onClick={() => {
                        if (checkoutStep === 1) {
                          setCheckoutStep(2);
                          document.getElementById("pos-checkout-scroll")?.scrollTo({ top: 0 });
                        } else {
                          handleCheckout();
                        }
                      }}
                      loading={createSale.isPending}
                      disabled={
                        cart.length === 0 ||
                        !openShift ||
                        !activeTerminal ||
                        requiresActivitySelection ||
                        discountStale ||
                        posClosed ||
                        !online ||
                        (checkoutStep === 2 && !paymentValid)
                      }
                      aria-label={checkoutStep === 1 ? "Continue to payment" : "Complete sale"}
                    >
                      {checkoutStep === 1 ? "Continue to payment" : `Pay ${money(payableTotal, currency)}`}
                    </Button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </aside>

        {!cartOpen && (
          <button
            type="button"
            onClick={() => setCartOpen(true)}
            aria-label={
              cartItemCount > 0
                ? `Open cart — ${cartItemCount} item${cartItemCount === 1 ? "" : "s"}, total ${money(total, currency)}`
                : "Open cart — cart is empty"
            }
            className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-3 border-t border-slate-200 bg-white/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 text-left shadow-[0_-10px_30px_rgba(15,23,42,0.10)] backdrop-blur transition-transform active:scale-[0.99] lg:hidden"
          >
            <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
              <ShoppingCart className="h-5 w-5" aria-hidden="true" />
              {cartItemCount > 0 && (
                <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-amber-500 px-1 text-[10px] font-bold text-slate-900">
                  {cartItemCount}
                </span>
              )}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Cart · {activeTerminal?.name ?? "No terminal"}
              </span>
              <span className="block truncate text-sm font-bold text-slate-900">
                {cartItemCount > 0
                  ? `${cartItemCount} item${cartItemCount === 1 ? "" : "s"} · ${money(total, currency)}`
                  : "Cart is empty"}
              </span>
            </span>
            <span className="flex h-11 shrink-0 items-center gap-1.5 rounded-2xl bg-amber-500 px-4 text-sm font-bold text-slate-900">
              {cartItemCount > 0 ? "Checkout" : "View cart"}
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </span>
          </button>
        )}
      </main>

      <Dialog
        open={pendingActivityId !== null}
        onOpenChange={(open) => !open && setPendingActivityId(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Switch activity?</DialogTitle>
            <DialogDescription>
              The current unsent order was built for {resolvedActivity?.name ?? "another activity"}.
              Switching starts a new order under the selected activity.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setPendingActivityId(null)}>
              Keep current activity
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                const next = pendingActivityId;
                setPendingActivityId(null);
                if (next) {
                  resetOrder();
                  applyActivity(next);
                }
              }}
            >
              Discard and switch
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={confirmNewOrder} onOpenChange={setConfirmNewOrder}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Start a new order?</DialogTitle>
            <DialogDescription>
              This will discard the current unsent order saved on this device.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setConfirmNewOrder(false)}>
              Keep order
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                resetOrder();
                setConfirmNewOrder(false);
              }}
            >
              Discard and start new
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showHeldDialog} onOpenChange={setShowHeldDialog}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Held orders</DialogTitle>
            <DialogDescription>
              Orders parked on this terminal. Resuming restores the cart, discount, customer and
              note.
            </DialogDescription>
          </DialogHeader>
          {heldOrders.length === 0 ? (
            <p className="text-sm text-slate-500">No held orders on this terminal.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {heldOrders.map((held) => (
                <li key={held.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-800">{held.label}</p>
                    <p className="text-xs text-slate-400">
                      {new Date(held.saved_at).toLocaleString("en-KE")}
                      {held.customer ? ` · ${held.customer.name}` : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <Button
                      variant="secondary"
                      className="px-3 py-1.5 text-xs"
                      onClick={() => resumeHeldOrder(held)}
                    >
                      Resume
                    </Button>
                    <Button
                      variant="danger"
                      className="px-3 py-1.5 text-xs"
                      onClick={() => deleteHeldOrder(held.id)}
                    >
                      Delete
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </DialogContent>
      </Dialog>

      <Dialog open={showCustomerDialog} onOpenChange={setShowCustomerDialog}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Select customer</DialogTitle>
            <DialogDescription>
              Attach a customer to this sale, or continue as a walk-in customer.
            </DialogDescription>
          </DialogHeader>
          <Field
            label="Search customers"
            name="customer_search"
            value={customerSearch}
            onChange={(event) => setCustomerSearch(event.target.value)}
            placeholder="Name, phone or email"
          />
          {customersQuery.isLoading ? (
            <p className="text-sm text-slate-500">Loading customers…</p>
          ) : customers.length === 0 ? (
            <p className="text-sm text-slate-500">No customers found.</p>
          ) : (
            <ul
              role="listbox"
              aria-label="Customers"
              tabIndex={0}
              onKeyDown={handleCustomerListKeyDown}
              className="max-h-56 divide-y divide-slate-100 overflow-y-auto rounded-xl border border-slate-200 outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              {customers.map((item, index) => (
                <li key={item.id} id={`pos-customer-${item.id}`} role="presentation">
                  <button
                    type="button"
                    role="option"
                    aria-selected={customerHighlight === index}
                    onClick={() => selectCustomerItem(item)}
                    onMouseEnter={() => setCustomerHighlight(index)}
                    className={`flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left transition ${
                      customerHighlight === index ? "bg-amber-100" : "hover:bg-amber-50"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-800">{item.name}</p>
                      <p className="truncate text-xs text-slate-400">
                        {displayPhone(item.phone) ?? displayEmail(item.email) ?? "No contact"}
                      </p>
                    </div>
                    <span className="shrink-0 text-xs font-semibold text-amber-600">Select</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="space-y-2 rounded-xl border border-slate-200 p-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              New customer
            </p>
            <div className="grid gap-2 sm:grid-cols-2">
              <Field
                label="Name"
                name="new_customer_name"
                value={newCustomerName}
                onChange={(event) => setNewCustomerName(event.target.value)}
                placeholder="Customer name"
              />
              <Field
                label="Phone (optional)"
                name="new_customer_phone"
                value={newCustomerPhone}
                onChange={(event) => setNewCustomerPhone(event.target.value)}
                placeholder="07…"
              />
            </div>
            <Button
              variant="secondary"
              onClick={handleCreateCustomer}
              loading={createCustomer.isPending}
              disabled={newCustomerName.trim() === ""}
            >
              Create and select
            </Button>
          </div>
          {customer && (
            <Button
              variant="secondary"
              onClick={() => {
                setCustomer(null);
                setShowCustomerDialog(false);
              }}
            >
              Clear customer (walk-in)
            </Button>
          )}
        </DialogContent>
      </Dialog>

      <BarcodeScanDialog
        open={showBarcodeDialog}
        onOpenChange={setShowBarcodeDialog}
        busy={lookupBusy}
        onCode={(code) => {
          setShowBarcodeDialog(false);
          void lookupBarcode(code);
        }}
      />

      <PhoneScanDialog
        open={showPhoneScan}
        onOpenChange={setShowPhoneScan}
        mode="pos"
        tenantId={tenantId}
        onScan={(code) => void lookupBarcode(code)}
      />

      <Dialog open={showOrderTypeDialog} onOpenChange={setShowOrderTypeDialog}>
        <DialogContent className="border-ws-line bg-ws-surface text-ws-text">
          <DialogHeader>
            <DialogTitle>Choose order type</DialogTitle>
            <DialogDescription>
              Select the type registered for this terminal. It will be saved with the sale.
            </DialogDescription>
          </DialogHeader>
          <div role="group" aria-label="Order type" className="grid gap-2 sm:grid-cols-2">
            {orderTypeOptions.map((orderType) => (
              <button
                key={orderType}
                type="button"
                aria-pressed={selectedOrderType === orderType}
                onClick={() => {
                  setProfileContext((current) => {
                    const next: Record<string, string> = { ...current, order_type: orderType };
                    if (orderType !== "Dine in") delete next.table_reference;
                    return next;
                  });
                  setShowOrderTypeDialog(false);
                }}
                className={`min-h-11 rounded-lg border px-4 py-2 text-left text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-amber-500 ${
                  selectedOrderType === orderType
                    ? "border-amber-500 bg-amber-500 text-slate-900"
                    : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                }`}
              >
                {orderType}
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={numPad?.mode === "discount"}
        onOpenChange={(open) => {
          if (!open) setNumPad(null);
        }}
      >
        <DialogContent className="border-ws-line bg-ws-surface text-ws-text sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Discount</DialogTitle>
            <DialogDescription>
              {numPad?.mode === "discount" && numPad.lineIndex !== null
                ? `Applied to ${padLine?.product_name ?? "this item"}. Enter the amount to take off.`
                : "Applied to the whole checkout. Enter the amount to take off."}
            </DialogDescription>
          </DialogHeader>
          {numPad?.mode === "discount" && (
            <PosNumPad
              title={
                numPad.lineIndex === null
                  ? "Sale discount — whole checkout"
                  : `Discount — ${padLine?.product_name ?? "item"}`
              }
              value={numPad.draft}
              onKey={handleNumPadKey}
              onCancel={() => setNumPad(null)}
              onDone={handleNumPadDone}
              doneDisabled={numPadDoneDisabled}
              decimalAllowed
            />
          )}
        </DialogContent>
      </Dialog>

      <PosDiscountDialog
        tenantId={tenantId ?? ""}
        terminalId={activeTerminal?.id ?? ""}
        activityId={resolvedActivityId || undefined}
        cart={cart}
        currency={currency}
        canApprove={canApproveDiscount}
        open={showDiscountDialog}
        onOpenChange={setShowDiscountDialog}
        applied={freshAppliedDiscount}
        onApply={setAppliedDiscount}
        onRemoveApplied={removeAppliedDiscount}
        allowanceExhausted={discountAllowanceBlocked}
      />

      <Dialog
        open={pendingRemoveIndex !== null}
        onOpenChange={(open) => {
          if (!open) setPendingRemoveIndex(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove item?</DialogTitle>
            <DialogDescription>
              {pendingRemoveIndex !== null && pendingRemoveIndex < cart.length
                ? `${cart[pendingRemoveIndex].product_name} will be removed from this order.`
                : "This line will be removed from the order."}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setPendingRemoveIndex(null)}>
              Keep item
            </Button>
            <Button
              variant="danger"
              onClick={() => {
                if (pendingRemoveIndex !== null) {
                  removeLine(pendingRemoveIndex);
                  setActiveCartIndex((current) =>
                    current >= cart.length - 1 ? Math.max(-1, cart.length - 2) : current,
                  );
                }
                setPendingRemoveIndex(null);
              }}
            >
              Remove
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showShortcutHelp} onOpenChange={setShowShortcutHelp}>
        <DialogContent className="max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Keyboard shortcuts</DialogTitle>
            <DialogDescription>
              Every POS action available from the keyboard. Shortcuts pause while you type in a
              field or while a dialog is open, and they never bypass permissions or manager
              approvals.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {POS_SHORTCUT_GROUPS.map((group) => {
              const entries = POS_SHORTCUT_HELP.filter((entry) => entry.group === group.id);
              if (entries.length === 0) return null;
              return (
                <section key={group.id}>
                  <h3 className="mb-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-400">
                    {group.label}
                  </h3>
                  <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200">
                    {entries.map((entry) => (
                      <li
                        key={`${entry.keys}-${entry.action}`}
                        className="flex items-center gap-3 px-3 py-2"
                      >
                        <kbd className="w-32 shrink-0 truncate rounded-md border border-slate-200 bg-slate-50 px-1.5 py-0.5 text-center font-mono text-[11px] font-semibold text-slate-700">
                          {entry.keys}
                        </kbd>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium text-slate-700">
                            {entry.action}
                          </span>
                          {entry.permission && (
                            <span className="block text-[10px] text-slate-400">
                              {entry.permission === "pos.sales.create"
                                ? "Available to anyone who can sell"
                                : `Requires ${entry.permission}`}
                            </span>
                          )}
                        </span>
                        <span className="hidden shrink-0 text-[10px] text-slate-400 sm:block">
                          {entry.context}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
          <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
            Tip: press <kbd className="rounded border border-amber-300 bg-white px-1 font-mono">F6</kbd>{" "}
            to enter cart mode, then use the arrow keys, <kbd className="rounded border border-amber-300 bg-white px-1 font-mono">+</kbd>{" "}
            <kbd className="rounded border border-amber-300 bg-white px-1 font-mono">-</kbd> and{" "}
            <kbd className="rounded border border-amber-300 bg-white px-1 font-mono">Del</kbd> to
            edit the order without touching the mouse.
          </p>
        </DialogContent>
      </Dialog>

      <Dialog open={showShiftDialog} onOpenChange={setShowShiftDialog}>
        <DialogContent className="border-ws-line bg-ws-surface text-ws-text">
          <DialogHeader>
            <DialogTitle>Open shift</DialogTitle>
            <DialogDescription>
              {activeTerminal
                ? `Start a shift on ${activeTerminal.name} before checkout.`
                : "Select a terminal first."}
            </DialogDescription>
          </DialogHeader>
          <Field
            label="Opening float"
            name="opening_float"
            type="number"
            min={0}
            step="0.01"
            value={openingFloat}
            onChange={(event) => setOpeningFloat(event.target.value)}
          />
          <DialogFooter>
            <Button variant="secondary" onClick={() => setShowShiftDialog(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleOpenShift}
              loading={openShiftMutation.isPending}
              disabled={!activeTerminal || Number(openingFloat || 0) < 0}
            >
              Start shift
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showCloseShiftDialog} onOpenChange={setShowCloseShiftDialog}>
        <DialogContent className="border-ws-line bg-ws-surface text-ws-text">
          <DialogHeader>
            <DialogTitle>End shift</DialogTitle>
            <DialogDescription>
              Count the cash in the drawer, then close the shift on{" "}
              {activeTerminal?.name ?? "this terminal"}. No more sales can be completed until a new
              shift is opened.
            </DialogDescription>
          </DialogHeader>
          {openShift && (
            <div className="space-y-1.5 rounded-xl bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
              <div className="flex justify-between">
                <span>Opening float</span>
                <span className="font-medium">{money(openShift.opening_float, currency)}</span>
              </div>
              <div className="flex justify-between">
                <span>Cash sales this shift</span>
                <span className="font-medium">{money(openShift.total_cash_sales, currency)}</span>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-1.5 font-semibold text-slate-800">
                <span>Expected in drawer</span>
                <span>{money(openShift.opening_float + openShift.total_cash_sales, currency)}</span>
              </div>
              <p className="pt-1 text-[10px] text-slate-400">
                Estimated — any refunds are deducted when the shift closes.
              </p>
            </div>
          )}
          <Field
            label="Counted cash in drawer"
            name="closing_cash"
            type="number"
            min={0}
            step="0.01"
            value={closingCash}
            onChange={(event) => setClosingCash(event.target.value)}
            hint="Enter the physical cash counted at end of shift."
          />
          {closingCash.trim() !== "" && openShift && (
            <p
              className={`text-xs font-medium ${
                Number(closingCash) - (openShift.opening_float + openShift.total_cash_sales) === 0
                  ? "text-emerald-600"
                  : "text-amber-600"
              }`}
            >
              Variance vs expected:{" "}
              {money(
                Number(closingCash) - (openShift.opening_float + openShift.total_cash_sales),
                currency,
              )}
            </p>
          )}
          <Field
            label="Notes (optional)"
            name="closing_notes"
            value={closingNotes}
            onChange={(event) => setClosingNotes(event.target.value)}
            placeholder="e.g. End of day count"
          />
          <DialogFooter>
            <Button variant="secondary" onClick={() => setShowCloseShiftDialog(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleCloseShift}
              loading={closeShiftMutation.isPending}
              disabled={!openShift || closingCash.trim() === ""}
            >
              End shift
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={showNotificationsDialog} onOpenChange={setShowNotificationsDialog}>
        <DialogContent className="max-h-[85vh] overflow-y-auto border-ws-line bg-ws-surface text-ws-text">
          <DialogHeader>
            <DialogTitle>Notifications</DialogTitle>
            <DialogDescription>
              {notificationsQuery.data?.unread_count ?? 0} unread notifications.
            </DialogDescription>
          </DialogHeader>
          {notificationsQuery.isError && (
            <Alert kind="error">
              Notifications could not be loaded. Close this panel and try again.
            </Alert>
          )}
          {notificationsQuery.isLoading ? (
            <p className="text-sm text-ws-muted">Loading notifications…</p>
          ) : (notificationsQuery.data?.notifications.length ?? 0) === 0 ? (
            <p className="text-sm text-ws-muted">No notifications yet.</p>
          ) : (
            <ul className="divide-y divide-ws-line">
              {notificationsQuery.data?.notifications.slice(0, 6).map((notification) => (
                <li key={notification.id} className="flex items-start justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p
                      className={`text-sm ${notification.read_at ? "font-medium" : "font-semibold"}`}
                    >
                      {notification.title}
                    </p>
                    {notification.body && (
                      <p className="mt-1 text-xs text-ws-muted">{notification.body}</p>
                    )}
                  </div>
                  {!notification.read_at && (
                    <Button
                      variant="secondary"
                      className="px-3 py-1.5 text-xs"
                      loading={markNotificationRead.isPending}
                      onClick={() =>
                        markNotificationRead.mutate(notification.id, {
                          onError: (err) =>
                            setError(
                              err instanceof ApiError
                                ? err.message
                                : "Could not mark notification as read.",
                            ),
                        })
                      }
                    >
                      Mark read
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
          <DialogFooter>
            <Button
              variant="secondary"
              disabled={(notificationsQuery.data?.unread_count ?? 0) === 0}
              loading={markAllNotificationsRead.isPending}
              onClick={() =>
                markAllNotificationsRead.mutate(undefined, {
                  onError: (err) =>
                    setError(
                      err instanceof ApiError
                        ? err.message
                        : "Could not mark notifications as read.",
                    ),
                })
              }
            >
              Mark all read
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={detailsProduct !== null}
        onOpenChange={(open) => {
          if (!open) setDetailsProduct(null);
        }}
      >
        <DialogContent className="max-h-[90vh] overflow-y-auto border-ws-line bg-ws-surface text-ws-text">
          <DialogHeader>
            <DialogTitle>{detailsProduct?.name ?? "Product details"}</DialogTitle>
            <DialogDescription>
              Product description and checkout options. Option prices are charged per item.
            </DialogDescription>
          </DialogHeader>
          {detailsProduct && (
            <ProductImage
              imageUrl={detailsProduct.image_url}
              name={detailsProduct.name}
              className="h-40 w-full rounded-xl object-cover"
            />
          )}
          {detailsProduct?.description && (
            <p className="whitespace-pre-wrap text-sm text-ws-muted">
              {detailsProduct.description}
            </p>
          )}
          {detailsProduct &&
            (() => {
              const kind = classifyPosItem(
                detailsProduct.tracking_mode,
                detailsVariant?.base_unit ?? detailsProduct.base_unit,
              );
              const unit = detailsVariant?.base_unit ?? detailsProduct.base_unit ?? "unit";
              const hint =
                kind === "service"
                  ? "Service — sells without touching stock. Quantity is a count of services."
                  : kind === "measured"
                    ? `Sold by ${unit} — fractional quantities allowed (e.g. 0.5 ${unit}).`
                    : `Sold by ${unit} — whole quantities only.`;
              return (
                <p className="rounded-lg border border-ws-line bg-ws-sunken/60 px-3 py-2 text-xs text-ws-muted">
                  {hint}
                </p>
              );
            })()}
          {detailsProduct &&
            detailsProduct.variants.filter((variant) => variant.status === "active").length > 1 && (
              <Select
                label="Variety"
                name="pos_details_variant"
                value={detailsVariantId}
                onChange={(event) => {
                  setDetailsVariantId(event.target.value);
                  const nextVariant = detailsProduct?.variants.find(
                    (variant) => variant.id === event.target.value,
                  );
                  setDetailsPriceType(
                    nextVariant && (nextVariant.selling_price ?? 0) > 0 ? "standard" : "custom",
                  );
                  setSelectedOptionIds([]);
                }}
              >
                {detailsProduct.variants
                  .filter((variant) => variant.status === "active")
                  .map((variant) => (
                    <option key={variant.id} value={variant.id}>
                      {[
                        variant.name,
                        variant.sku,
                        variant.selling_price === null ? null : money(variant.selling_price),
                        atOrBelowCostPrice(
                          variant.selling_price,
                          variantCostPrice(variant.attributes, detailsProduct.cost_price),
                        )
                          ? "below cost"
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </option>
                  ))}
              </Select>
            )}
          {detailsVariant && (
            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold text-ws-text">Price</legend>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  aria-pressed={detailsPriceType === "standard"}
                  onClick={() => setDetailsPriceType("standard")}
                  className={`rounded-lg border px-3 py-2 text-left text-sm transition ${
                    detailsPriceType === "standard"
                      ? "border-amber-500 bg-amber-50 font-bold text-amber-900"
                      : "border-ws-line bg-white text-ws-text hover:border-ws-line-strong"
                  }`}
                >
                  Standard
                  <span className="block text-xs font-medium text-ws-muted">
                    {detailsVariant.selling_price !== null
                      ? money(detailsVariant.selling_price)
                      : "not set"}
                  </span>
                </button>
                {(detailsVariant.second_price ?? 0) > 0 && (
                  <button
                    type="button"
                    aria-pressed={detailsPriceType === "second"}
                    onClick={() => setDetailsPriceType("second")}
                    className={`rounded-lg border px-3 py-2 text-left text-sm transition ${
                      detailsPriceType === "second"
                        ? "border-amber-500 bg-amber-50 font-bold text-amber-900"
                        : "border-ws-line bg-white text-ws-text hover:border-ws-line-strong"
                    }`}
                  >
                    Second price
                    <span className="block text-xs font-medium text-ws-muted">
                      {money(detailsVariant.second_price ?? 0)}
                    </span>
                  </button>
                )}
                <button
                  type="button"
                  aria-pressed={detailsPriceType === "custom"}
                  onClick={() => setDetailsPriceType("custom")}
                  className={`rounded-lg border px-3 py-2 text-left text-sm transition ${
                    detailsPriceType === "custom"
                      ? "border-amber-500 bg-amber-50 font-bold text-amber-900"
                      : "border-ws-line bg-white text-ws-text hover:border-ws-line-strong"
                  }`}
                >
                  Custom price
                  <span className="block text-xs font-medium text-ws-muted">Enter any amount</span>
                </button>
              </div>
              {detailsPriceType === "custom" && (
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-ws-muted">
                    Custom unit price ({currency})
                  </span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    inputMode="decimal"
                    autoFocus
                    value={detailsCustomPrice}
                    onChange={(event) => setDetailsCustomPrice(event.target.value)}
                    placeholder={
                      detailsVariant.selling_price !== null
                        ? String(detailsVariant.selling_price)
                        : "0.00"
                    }
                    className="w-full rounded-lg border border-ws-line bg-white px-3 py-2 text-sm text-ws-text focus:border-amber-500 focus:outline-none"
                  />
                </label>
              )}
              {detailsPriceType === "second" && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
                  This line will be recorded and reported to your admins as a second-price sale.
                </p>
              )}
              {detailsPriceType === "custom" && (
                <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">
                  The custom price is recorded on the sale and your admins are notified.
                </p>
              )}
            </fieldset>
          )}
          {detailsProduct && detailsBelowCost && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              This selling price is at or below the cost price — the sale will run at zero or
              negative margin.
            </p>
          )}
          {detailsOptions.length > 0 ? (
            <fieldset className="space-y-2">
              <legend className="text-sm font-semibold text-ws-text">Available options</legend>
              {detailsOptions.map((option) => (
                <label
                  key={option.id}
                  className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-ws-line px-3 py-2 text-sm"
                >
                  <span className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={selectedOptionIds.includes(option.id)}
                      onChange={(event) =>
                        setSelectedOptionIds((current) =>
                          event.target.checked
                            ? [...current, option.id]
                            : current.filter((id) => id !== option.id),
                        )
                      }
                    />
                    {option.label}
                  </span>
                  <span className="text-ws-muted">
                    {option.price > 0 ? `+${money(option.price)}` : "No charge"}
                  </span>
                </label>
              ))}
            </fieldset>
          ) : (
            <p className="rounded-lg border border-dashed border-ws-line-strong p-3 text-sm text-ws-muted">
              No product-specific checkout options have been configured yet. Add options from the
              product’s catalogue details.
            </p>
          )}
          <section className="rounded-lg bg-ws-sunken/70 p-3">
            <h3 className="text-sm font-semibold text-ws-text">
              Suggested for {checkoutGuide.category}
            </h3>
            <p className="mt-1 text-xs text-ws-muted">{checkoutGuide.suggestions.join(" · ")}</p>
            <p className="mt-2 text-xs text-ws-faint">
              Suggestions apply to this category and its subcategories. Configure the options
              relevant to each product.
            </p>
          </section>
          <DialogFooter>
            <Button
              disabled={!detailsProduct || !detailsVariant}
              onClick={() => {
                if (
                  detailsProduct &&
                  addToCart(
                    detailsProduct,
                    undefined,
                    detailsVariantId,
                    selectedOptionIds,
                    detailsPriceType,
                    detailsPriceType === "custom" ? Number(detailsCustomPrice) : null,
                  )
                ) {
                  setDetailsProduct(null);
                }
              }}
            >
              Add selected options
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {lastSale && !receiptPopupDismissed && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-x-4 bottom-4 z-[95] mx-auto w-auto max-w-md lg:inset-x-auto lg:bottom-6 lg:right-6"
        >
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl ring-1 ring-slate-900/5">
            <div
              className={`flex items-center gap-3 px-4 py-2.5 ${posAdHref ? "cursor-pointer transition hover:brightness-110" : ""}`}
              style={{
                backgroundColor: brandingQuery.data?.primary_color || "#0f1f1a",
              }}
              {...(posAdHref
                ? {
                    role: "link",
                    tabIndex: 0,
                    title: posAd?.title ?? "Advertisement",
                    onClick: () => window.open(posAdHref, "_blank", "noopener,noreferrer"),
                    onKeyDown: (event: React.KeyboardEvent) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        window.open(posAdHref, "_blank", "noopener,noreferrer");
                      }
                    },
                  }
                : {})}
            >
              {posAd?.image_url || brandingQuery.data?.logo_url ? (
                <img
                  src={posAd?.image_url || brandingQuery.data?.logo_url || ""}
                  alt=""
                  className="h-8 w-8 shrink-0 rounded-lg bg-white/90 object-contain p-0.5"
                />
              ) : (
                <Store className="h-8 w-8 shrink-0 text-white/90" aria-hidden="true" />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-white">
                  {posAd?.title ||
                    brandingQuery.data?.receipt_title ||
                    user?.current_tenant?.name ||
                    "BrathaMatu POS"}
                </p>
                <p className="truncate text-[10px] text-white/75">
                  {posAd?.body ||
                    `POS powered by BrathaMatu${brandingQuery.data?.footer_text ? ` · ${brandingQuery.data.footer_text}` : ""}`}
                </p>
              </div>
              <span className="shrink-0 rounded-full bg-white/15 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-white">
                Ad
              </span>
            </div>
            <div className="flex items-center gap-3 p-3.5">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-slate-900">
                  Sale {lastSale.reference} completed — receipt{" "}
                  {lastSale.receipt_number ?? "missing"}
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  Total {money(lastSale.total_amount, lastSale.currency)}
                  {lastSale.cash_change !== null && lastSale.cash_change > 0
                    ? ` · change ${money(lastSale.cash_change, lastSale.currency)}`
                    : ""}
                  {lastSale.mpesa?.status === "pending" &&
                    " · M-Pesa STK push sent — waiting for phone approval"}
                  {lastSale.mpesa?.status === "failed" &&
                    ` · M-Pesa STK push failed${lastSale.mpesa.message ? `: ${lastSale.mpesa.message}` : ""}`}
                </p>
              </div>
              <Button onClick={() => printReceipt(lastSale)}>
                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                Print receipt
              </Button>
              <button
                type="button"
                aria-label="Dismiss receipt notice"
                title="Dismiss"
                onClick={() => setReceiptPopupDismissed(true)}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
