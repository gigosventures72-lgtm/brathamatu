import { Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  Bell,
  ChevronDown,
  ClipboardList,
  Home,
  Info,
  Menu,
  Minus,
  Plus,
  ScanLine,
  Search,
  Settings,
  ShoppingBasket,
  ShoppingCart,
  Store,
  Tags,
  X,
} from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { Alert, Badge, Button, Field, Select } from '../../components/ui'
import { useAppShellNavigationMenu } from '../../components/AppShellNavigationMenu'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog'
import { ProductImage } from '../../components/ProductImage'
import { useCurrentUser, useTenantActivities, useTenants } from '../../lib/auth/hooks'
import { api, ApiError } from '../../lib/api/client'
import { fetchTenantBranding } from '../../lib/api/tenant-settings'
import { industryTaxonomySchema } from '../../lib/api/schemas'
import { fetchPosProducts, type PosProduct } from '../../lib/api/pos'
import {
  useCreatePosSale,
  useCreatePosTerminal,
  useOpenPosShift,
  usePosCategories,
  usePosProducts,
  usePosShifts,
  usePosTerminals,
} from '../../lib/pos/hooks'
import type { CreateSaleInput, PosCategory, PosSale } from '../../lib/api/pos'
import { getCheckoutOptionGuide } from '../../lib/pos/industryOptions'
import { getCategoryIcon, getPosOrderTypes } from '../../lib/pos/categoryPresentation'
import {
  useMarkAllNotificationsRead,
  useMarkNotificationRead,
  useNotifications,
} from '../../lib/reporting/hooks'

interface CartLine {
  variant_id: string
  product_name: string
  sku: string | null
  barcode: string | null
  quantity: number
  unit: string
  unit_price: number
  options: Array<{ id: string; label: string; price: number }>
  tax_amount: number
  discount_amount: number
}

interface MixedPaymentLine {
  method: 'cash' | 'mpesa' | 'card'
  amount: string
  reference: string
}

function money(value: number, currency = 'KES'): string {
  return `${currency} ${value.toLocaleString('en-KE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character] ?? character)
}

export function PosTerminalPage() {
  const navigationMenu = useAppShellNavigationMenu()
  const menuButtonRef = useRef<HTMLButtonElement>(null)
  const wasNavigationMenuOpen = useRef(false)
  const { data: user } = useCurrentUser()
  const tenantId = user?.current_tenant?.id
  const tenantsQuery = useTenants()
  const tenantRegistration = tenantsQuery.data?.find((tenant) => tenant.id === tenantId)
  const canOpenShift = user?.permissions.includes('pos.shift.open') ?? false
  const canManagePos = user?.permissions.includes('pos.manage') ?? false
  const canSell = user?.permissions.includes('pos.sales.create') ?? false
  const hasPosModule = tenantRegistration?.requested_modules.includes('pos') ?? false
  const posConfigured = tenantRegistration?.operating_mode === 'brathamatu_pos'
  const posEnabled = Boolean(hasPosModule && posConfigured && canSell)
  const activitiesQuery = useTenantActivities(tenantId, posEnabled && canManagePos)
  const brandingQuery = useQuery({
    queryKey: ['tenants', tenantId, 'settings', 'branding'],
    queryFn: () => fetchTenantBranding(tenantId!),
    enabled: Boolean(tenantId),
    retry: false,
  })
  const taxonomyQuery = useQuery({
    queryKey: ['industry-taxonomy'],
    queryFn: async () => industryTaxonomySchema.parse(await api.get('/public/industry-taxonomy')),
    retry: false,
  })

  const terminalsQuery = usePosTerminals(tenantId, posEnabled)
  const shiftsQuery = usePosShifts(tenantId, posEnabled && (canOpenShift || canManagePos))
  const productCategoriesQuery = usePosCategories(tenantId, posEnabled)
  const createTerminal = useCreatePosTerminal(tenantId)
  const createSale = useCreatePosSale(tenantId)
  const notificationsQuery = useNotifications(undefined, posEnabled)
  const markNotificationRead = useMarkNotificationRead()
  const markAllNotificationsRead = useMarkAllNotificationsRead()

  const terminals = terminalsQuery.data ?? []
  const shifts = shiftsQuery.data ?? []
  const industryCategories = taxonomyQuery.data?.categories ?? []

  const [terminalId, setTerminalId] = useState('')
  const [newTerminalName, setNewTerminalName] = useState('')
  const [newTerminalCategory, setNewTerminalCategory] = useState('')
  const [openingFloat, setOpeningFloat] = useState('0')
  const [search, setSearch] = useState('')
  const [searchTerm, setSearchTerm] = useState('')
  const [selectedProductIndex, setSelectedProductIndex] = useState(-1)
  const [brand, setBrand] = useState('')
  const [brandTerm, setBrandTerm] = useState('')
  const [category, setCategory] = useState('')
  const [categoryTerm, setCategoryTerm] = useState('')
  const [selectedProductCategoryId, setSelectedProductCategoryId] = useState('')
  const [expandedCategoryId, setExpandedCategoryId] = useState('')
  const [letter, setLetter] = useState('')
  const [letterTerm, setLetterTerm] = useState('')
  const [searchPage, setSearchPage] = useState(1)
  const [barcode, setBarcode] = useState('')
  const [lookupBusy, setLookupBusy] = useState(false)
  const [cart, setCart] = useState<CartLine[]>([])
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'mpesa' | 'card' | 'mixed'>('cash')
  const [cashTendered, setCashTendered] = useState('')
  const [mixedPayments, setMixedPayments] = useState<MixedPaymentLine[]>([
    { method: 'cash', amount: '', reference: '' },
    { method: 'mpesa', amount: '', reference: '' },
  ])
  const [orderNote, setOrderNote] = useState('')
  const [showOrderNote, setShowOrderNote] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lastSale, setLastSale] = useState<PosSale | null>(null)
  const [cartHydrated, setCartHydrated] = useState(false)
  const [profileContext, setProfileContext] = useState<Record<string, string>>({})
  const [detailsProduct, setDetailsProduct] = useState<PosProduct | null>(null)
  const [detailsVariantId, setDetailsVariantId] = useState('')
  const [selectedOptionIds, setSelectedOptionIds] = useState<string[]>([])
  const [confirmNewOrder, setConfirmNewOrder] = useState(false)
  const [showOrderTypeDialog, setShowOrderTypeDialog] = useState(false)
  const [showShiftDialog, setShowShiftDialog] = useState(false)
  const [showNotificationsDialog, setShowNotificationsDialog] = useState(false)

  useEffect(() => {
    if (wasNavigationMenuOpen.current && !navigationMenu.isOpen) {
      menuButtonRef.current?.focus()
    }
    wasNavigationMenuOpen.current = navigationMenu.isOpen
  }, [navigationMenu.isOpen])

  useEffect(() => {
    setCartHydrated(false)
    if (!tenantId || !terminalId) return
    const storageKey = `brathamatu.pos.cart.${tenantId}.${terminalId}`
    try {
      const stored = localStorage.getItem(storageKey)
      if (stored) {
        const savedCart = JSON.parse(stored) as Array<Partial<CartLine> & Pick<CartLine, 'variant_id' | 'product_name' | 'sku' | 'barcode' | 'quantity' | 'unit' | 'unit_price' | 'tax_amount' | 'discount_amount'>>
        setCart(savedCart.map((line) => ({ ...line, options: line.options ?? [] })))
      }
    } catch {
      setCart([])
      localStorage.removeItem(storageKey)
    }
    setCartHydrated(true)
  }, [tenantId, terminalId])

  useEffect(() => {
    if (!tenantId || !terminalId || !cartHydrated) return
    const storageKey = `brathamatu.pos.cart.${tenantId}.${terminalId}`
    localStorage.setItem(storageKey, JSON.stringify(cart))
  }, [tenantId, terminalId, cart])

  const activeTerminal = terminals.find((terminal) => terminal.id === terminalId) ?? terminals[0]
  const activeSettings = activeTerminal?.profile_settings && !Array.isArray(activeTerminal.profile_settings)
    ? activeTerminal.profile_settings
    : {}
  const activeCategory = industryCategories.find(
    (category) => category.slug === activeSettings.industry_category_slug,
  )
  const orderTypeOptions = getPosOrderTypes(activeTerminal?.profile_key)
  const selectedOrderType = typeof profileContext.order_type === 'string'
    ? profileContext.order_type
    : orderTypeOptions[0]
  const registeredActivitySlugs = new Set(
    (activitiesQuery.data ?? [])
      .filter((activity) => activity.status === 'active' && activity.category)
      .map((activity) => activity.category!.slug),
  )
  const registeredIndustryCategories = industryCategories.filter(
    (category) => registeredActivitySlugs.has(category.slug),
  )
  const primaryRegisteredCategorySlug = (activitiesQuery.data ?? [])
    .find((activity) => activity.status === 'active' && activity.is_primary)
    ?.category?.slug
  const newTerminalCategoryConfig = registeredIndustryCategories.find(
    (category) => category.slug === newTerminalCategory,
  )
  const productCategories = productCategoriesQuery.data ?? []
  useEffect(() => {
    setProfileContext({})
    setSelectedProductCategoryId('')
    setExpandedCategoryId('')
  }, [activeTerminal?.id])
  useEffect(() => {
    if (!newTerminalCategory && primaryRegisteredCategorySlug) {
      setNewTerminalCategory(primaryRegisteredCategorySlug)
    }
  }, [newTerminalCategory, primaryRegisteredCategorySlug])
  const productsQuery = usePosProducts(tenantId, {
    terminalId: activeTerminal?.id ?? '',
    search: searchTerm || undefined,
    brand: brandTerm || undefined,
    category: selectedProductCategoryId || categoryTerm || undefined,
    letter: letterTerm || undefined,
    page: searchPage,
    perPage: 8,
  }, posEnabled)
  useEffect(() => {
    const timeout = window.setTimeout(() => {
      const nextSearch = search.trim()
      if (nextSearch === searchTerm) return
      setSearchTerm(nextSearch)
      setSearchPage(1)
      setSelectedProductIndex(-1)
    }, 250)
    return () => window.clearTimeout(timeout)
  }, [search, searchTerm])
  const openShift = shifts.find(
    (shift) => shift.status === 'open' && shift.terminal_id === activeTerminal?.id,
  )
  const openShiftMutation = useOpenPosShift(tenantId, activeTerminal?.id)

  useEffect(() => {
    if (!terminalId && terminals.length > 0) {
      setTerminalId(terminals[0].id)
    }
  }, [terminalId, terminals])

  const subtotal = cart.reduce(
    (sum, line) => sum + line.quantity * (
      line.unit_price + line.options.reduce((optionSum, option) => optionSum + option.price, 0)
    ),
    0,
  )
  const taxTotal = cart.reduce((sum, line) => sum + line.tax_amount, 0)
  const discountTotal = cart.reduce((sum, line) => sum + line.discount_amount, 0)
  const total = subtotal + taxTotal - discountTotal
  const cashAllocation = paymentMethod === 'mixed'
    ? mixedPayments.reduce((sum, line) => sum + (line.method === 'cash' ? Number(line.amount || 0) : 0), 0)
    : total
  const cashReceived = Number(cashTendered || (paymentMethod === 'mixed' ? cashAllocation : total))
  const change = paymentMethod === 'cash' || paymentMethod === 'mixed'
    ? Math.max(0, cashReceived - cashAllocation)
    : 0
  const mixedTotalCents = mixedPayments.reduce(
    (sum, line) => sum + Math.round(Number(line.amount || 0) * 100),
    0,
  )
  const mixedHasDistinctMethods = new Set(mixedPayments.map((line) => line.method)).size >= 2
  const mixedPaymentValid = paymentMethod !== 'mixed'
    || (mixedHasDistinctMethods
      && mixedPayments.every((line) => Number(line.amount) > 0)
      && mixedTotalCents === Math.round(total * 100)
      && cashReceived >= cashAllocation)
  const paymentValid = paymentMethod === 'cash'
    ? cashReceived >= total
    : mixedPaymentValid
  const currency = lastSale?.currency ?? 'KES'

  const searchResults = productsQuery.data?.products ?? []
  useEffect(() => {
    const selectedProduct = searchResults[selectedProductIndex]
    if (selectedProduct) {
      document.getElementById(`pos-product-${selectedProduct.id}`)?.scrollIntoView({ block: 'nearest' })
    }
  }, [searchResults, selectedProductIndex])
  const detailsVariant = detailsProduct?.variants.find((variant) => variant.id === detailsVariantId)
  const detailsOptions = detailsProduct?.pos_options ?? []
  const checkoutGuide = getCheckoutOptionGuide(activeCategory)

  function runSearch() {
    setSelectedProductCategoryId('')
    setSearchTerm(search.trim())
    setBrandTerm(brand.trim())
    setCategoryTerm(category.trim())
    setLetterTerm(letter.trim())
    setSearchPage(1)
    setSelectedProductIndex(-1)
  }

  function navigateSearchResults(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      const selectedProduct = searchResults[selectedProductIndex]
      if (selectedProduct && !productsQuery.isFetching && search.trim() === searchTerm) {
        event.preventDefault()
        const variant = selectedProduct.variants.find(
          (item) => item.status === 'active' && item.selling_price !== null,
        )
        addToCart(selectedProduct, undefined, variant?.id)
      }
      return
    }

    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    if (search.trim() !== searchTerm) {
      setSearchTerm(search.trim())
      setSearchPage(1)
      setSelectedProductIndex(-1)
      return
    }
    if (productsQuery.isFetching || searchResults.length === 0) return

    const direction = event.key === 'ArrowDown' ? 1 : -1
    if (selectedProductIndex < 0) {
      setSelectedProductIndex(direction > 0 ? 0 : searchResults.length - 1)
      return
    }

    const nextIndex = selectedProductIndex + direction
    if (nextIndex >= 0 && nextIndex < searchResults.length) {
      setSelectedProductIndex(nextIndex)
      return
    }

    const pagination = productsQuery.data?.pagination
    if (!pagination) return
    if (direction > 0 && pagination.current_page < pagination.last_page) {
      setSearchPage((page) => page + 1)
      setSelectedProductIndex(0)
    } else if (direction < 0 && pagination.current_page > 1) {
      setSearchPage((page) => page - 1)
      setSelectedProductIndex(
        Math.min(
          pagination.per_page,
          pagination.total - (pagination.current_page - 2) * pagination.per_page,
        ) - 1,
      )
    }
  }

  function addToCart(
    product: PosProduct,
    scannedBarcode?: string,
    selectedVariantId?: string,
    selectedOptionIds: string[] = [],
  ): boolean {
    setError(null)
    const variants = product.variants.filter((variant) => variant.status === 'active')
    const variant =
      (scannedBarcode
        ? variants.find((candidate) =>
            candidate.barcodes.some((code) => code.barcode === scannedBarcode),
          )
        : selectedVariantId
          ? variants.find((candidate) => candidate.id === selectedVariantId)
          : undefined) ?? variants[0]

    if (!variant) {
      setError(`${product.name} has no active variant to sell.`)
      return false
    }
    if (variant.selling_price === null || variant.selling_price <= 0) {
      setError(
        `No selling price is configured for ${product.name}. Set a catalogue variant retail_price, selling_price, unit_price or price before selling.`,
      )
      return false
    }
    const unitPrice = variant.selling_price
    const options = product.pos_options.filter((option) => selectedOptionIds.includes(option.id))
    if (options.length !== new Set(selectedOptionIds).size) {
      setError('One or more selected checkout options are no longer available. Refresh the product list and try again.')
      return false
    }

    const barcodeValue =
      scannedBarcode ?? variant.barcodes.find((code) => code.is_primary)?.barcode
      ?? variant.barcodes[0]?.barcode ?? null
    setCart((current) => {
      const optionKey = options.map((option) => option.id).sort().join('|')
      const existing = current.findIndex((line) =>
        line.variant_id === variant.id
        && line.options.map((option) => option.id).sort().join('|') === optionKey,
      )
      if (existing >= 0) {
        const next = [...current]
        next[existing] = { ...next[existing], quantity: next[existing].quantity + 1 }
        return next
      }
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
          quantity: 1,
          unit: variant.base_unit ?? product.base_unit ?? 'pcs',
          unit_price: unitPrice,
          options,
          tax_amount: 0,
          discount_amount: 0,
        },
      ]
    })
    setLastSale(null)
    setSearch('')
    setSearchTerm('')
    return true
  }

  function openProductDetails(product: PosProduct) {
    const firstVariant = product.variants.find((variant) => variant.status === 'active')
    setDetailsProduct(product)
    setDetailsVariantId(firstVariant?.id ?? '')
    setSelectedOptionIds([])
  }

  async function handleBarcodeLookup() {
    const code = barcode.trim()
    if (!tenantId || !activeTerminal || code === '') return
    setLookupBusy(true)
    setError(null)
    try {
      const result = await fetchPosProducts(tenantId, {
        terminalId: activeTerminal.id,
        search: code,
        perPage: 50,
      })
      const match = result.products.find((product) =>
        product.variants.some((variant) =>
          variant.barcodes.some((candidate) => candidate.barcode === code),
        ),
      )
      if (!match) {
        setError(`No active product matches “${code}”.`)
        return
      }
      addToCart(match, code)
      setBarcode('')
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Barcode lookup failed.')
    } finally {
      setLookupBusy(false)
    }
  }

  function updateLine(index: number, value: number) {
    setCart((current) => {
      const next = [...current]
      next[index] = { ...next[index], quantity: value }
      return next
    })
  }

  function removeLine(index: number) {
    setCart((current) => current.filter((_, position) => position !== index))
  }

  function handleCreateTerminal() {
    if (newTerminalName.trim() === '') return
    setError(null)
    createTerminal.mutate(
      {
        name: newTerminalName.trim(),
        industry_category_slug: newTerminalCategory || undefined,
      },
      {
        onSuccess: (terminal) => {
          setNewTerminalName('')
          setNewTerminalCategory('')
          setTerminalId(terminal.id)
        },
        onError: (err) =>
          setError(err instanceof ApiError ? err.message : 'Could not create the terminal.'),
      },
    )
  }

  function handleOpenShift() {
    if (!activeTerminal) return
    setError(null)
    openShiftMutation.mutate(
      {
        opening_float: Number(openingFloat || 0),
        idempotency_key: typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? `shift-${crypto.randomUUID()}`
          : `shift-${tenantId}-${activeTerminal.id}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      },
      {
        onSuccess: () => setShowShiftDialog(false),
        onError: (err) =>
          setError(err instanceof ApiError ? err.message : 'Could not open the shift.'),
      },
    )
  }

  function handleCheckout() {
    if (!activeTerminal) {
      setError('Create or select a POS terminal first.')
      return
    }
    if (!openShift) {
      setError('Open a shift before making sales.')
      return
    }
    if (cart.length === 0) {
      setError('The cart is empty.')
      return
    }
    if (cart.some((line) => line.unit_price <= 0)) {
      setError('Set a unit price above zero for every cart line.')
      return
    }
    if (!paymentValid) {
      setError(paymentMethod === 'cash'
        ? 'Cash tendered must be at least the sale total.'
        : 'Split payments must use at least two methods and add up exactly to the sale total.')
      return
    }

    const input: CreateSaleInput = {
      terminal_id: activeTerminal.id,
      profile_context: {
        ...profileContext,
        order_type: selectedOrderType,
      },
      notes: orderNote.trim() || undefined,
      idempotency_key: typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `pos-${tenantId}-${activeTerminal.id}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      payment_method: paymentMethod,
      cash_tendered: paymentMethod === 'cash'
        ? Number(cashTendered || total)
        : paymentMethod === 'mixed' && cashAllocation > 0
          ? cashReceived
          : undefined,
      payments: paymentMethod === 'mixed'
        ? mixedPayments.map((line) => ({
          method: line.method,
          amount: Number(line.amount),
          reference: line.reference.trim() || undefined,
        }))
        : undefined,
      items: cart.map((line) => ({
        variant_id: line.variant_id,
        barcode: line.barcode ?? undefined,
        quantity: line.quantity,
        options: line.options.map((option) => option.id),
        tax_amount: line.tax_amount,
        discount_amount: line.discount_amount,
      })),
    }

    setError(null)
    createSale.mutate(input, {
      onSuccess: (sale) => {
        setLastSale(sale)
        setCart([])
        if (tenantId && terminalId) {
          localStorage.removeItem(`brathamatu.pos.cart.${tenantId}.${terminalId}`)
        }
        setCashTendered('')
        setPaymentMethod('cash')
        setOrderNote('')
        setShowOrderNote(false)
      },
      onError: (err) =>
        setError(err instanceof ApiError ? err.message : 'Checkout failed.'),
    })
  }

  function printReceipt(sale: PosSale) {
    if (!sale.receipt) {
      setError('This sale has no generated receipt. Please refresh the sale record or contact support.')
      return
    }
    const branding = brandingQuery.data
    const brandColor = escapeHtml(branding?.primary_color ?? '#111111')
    const logo = branding?.logo_url
      ? `<img class="logo" src="${escapeHtml(branding.logo_url)}" alt="${escapeHtml(branding.receipt_title)} logo">`
      : ''
    const receiptWindow = window.open('', '_blank', 'width=420,height=720')
    if (!receiptWindow) {
      setError('Allow pop-ups for this site to print the receipt.')
      return
    }

    const rows = sale.items.map((item) => `
      <tr>
        <td>${escapeHtml(item.product_name)}<small>${escapeHtml(item.sku ?? '')}</small>
          ${item.options.map((option) => `<small>${escapeHtml(option.label)}${option.price > 0 ? ` · +${money(option.price, sale.currency)}` : ''}</small>`).join('')}
        </td>
        <td>${item.quantity}</td>
        <td>${money(item.unit_price, sale.currency)}</td>
        <td>${money(item.line_total + item.tax_amount - item.discount_amount, sale.currency)}</td>
      </tr>`).join('')
    const payments = sale.payments.map((payment) => `
      <p><span>${escapeHtml(payment.method.toUpperCase())}${payment.reference ? ` · ${escapeHtml(payment.reference)}` : ''}</span>
      <strong>${money(payment.amount, sale.currency)}</strong></p>`).join('')
    const orderType = typeof sale.profile_context?.order_type === 'string'
      ? sale.profile_context.order_type
      : null
    const tableReference = typeof sale.profile_context?.table_reference === 'string'
      ? sale.profile_context.table_reference
      : null

    receiptWindow.document.write(`<!doctype html>
      <html><head><meta charset="utf-8"><title>Receipt ${escapeHtml(sale.receipt.receipt_number)}</title>
      <style>
        body{font:14px/1.45 Arial,sans-serif;color:#111;max-width:380px;margin:24px auto;padding:0 12px}
        h1,p{text-align:center;margin:0 0 8px}h1{font-size:20px;color:${brandColor}}.muted{color:#555;font-size:12px}
        .logo{display:block;max-width:150px;max-height:72px;object-fit:contain;margin:0 auto 10px}
        .brand-rule{border:0;border-top:2px solid ${brandColor};margin:12px 0}
        table{width:100%;border-collapse:collapse;margin:18px 0}
        th,td{text-align:left;padding:7px 3px;border-bottom:1px solid #ddd;font-size:12px}
        td small{display:block;color:#555} .totals p,.payments p{display:flex;justify-content:space-between;text-align:left;margin:6px 0}
        .grand{font-size:17px;border-top:1px solid #111;padding-top:8px}
        button{display:block;margin:20px auto;padding:10px 18px}
        @media print{body{margin:0 auto}button{display:none}}
      </style></head><body>
      ${logo}
      <h1>${escapeHtml(branding?.receipt_title || user?.current_tenant?.name || 'BrathaMatu POS')}</h1>
      ${branding?.header_text ? `<p>${escapeHtml(branding.header_text)}</p>` : ''}
      <hr class="brand-rule">
      ${branding?.business_address ? `<p class="muted">${escapeHtml(branding.business_address)}</p>` : ''}
      ${branding?.business_phone ? `<p class="muted">${escapeHtml(branding.business_phone)}</p>` : ''}
      ${branding?.business_email ? `<p class="muted">${escapeHtml(branding.business_email)}</p>` : ''}
      <p class="muted">Receipt ${escapeHtml(sale.receipt.receipt_number)}</p>
      <p class="muted">${escapeHtml(sale.reference)} · ${escapeHtml(sale.terminal_name ?? '')}</p>
      <p class="muted">${escapeHtml(sale.created_at ? new Date(sale.created_at).toLocaleString('en-KE') : '')}</p>
      <hr><p>${escapeHtml(sale.customer ?? 'Walk-in customer')}</p>
      ${orderType ? `<p class="muted">${escapeHtml(orderType)}${tableReference ? ` · ${escapeHtml(tableReference)}` : ''}</p>` : ''}
      ${sale.notes ? `<p class="muted"><strong>Order note:</strong> ${escapeHtml(sale.notes)}</p>` : ''}
      <table><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Total</th></tr></thead><tbody>${rows}</tbody></table>
      <div class="totals">
        <p><span>Subtotal</span><strong>${money(sale.subtotal, sale.currency)}</strong></p>
        <p><span>Tax</span><strong>${money(sale.tax_amount, sale.currency)}</strong></p>
        <p><span>Discount</span><strong>-${money(sale.discount_amount, sale.currency)}</strong></p>
        <p class="grand"><span>Total</span><strong>${money(sale.total_amount, sale.currency)}</strong></p>
      </div>
      <div class="payments"><h2>Payment</h2>${payments}</div>
      ${sale.cash_change && sale.cash_change > 0 ? `<p><span>Change</span> <strong>${money(sale.cash_change, sale.currency)}</strong></p>` : ''}
      <p class="muted">${escapeHtml(branding?.footer_text || 'Thank you for shopping with us.')}</p>
      <button onclick="window.print()">Print receipt</button>
      </body></html>`)
    receiptWindow.document.close()
    receiptWindow.opener = null
    window.setTimeout(() => {
      receiptWindow.focus()
      receiptWindow.print()
    }, 250)
  }

  if (tenantsQuery.isPending) {
    return <div className="py-16 text-center text-gray-500">Loading POS…</div>
  }

  if (tenantsQuery.isError) {
    return <Alert kind="error">Business registration details could not be loaded. Refresh and try again.</Alert>
  }
  if (!tenantRegistration) {
    return <Alert kind="error">The selected business could not be found. Select a business and try again.</Alert>
  }
  if (!hasPosModule) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 p-6">
        <Alert kind="info">
          POS was not selected during this business’s registration. Update the business settings before using the POS terminal.
        </Alert>
        <Link to="/settings" className="inline-flex rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800">
          Open business settings
        </Link>
      </div>
    )
  }
  if (!posConfigured) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 p-6">
        <Alert kind="info">
          This business is registered for {tenantRegistration.operating_mode.replace(/_/g, ' ')}, not BrathaMatu POS. Change the operating mode in settings to use this terminal.
        </Alert>
        <Link to="/settings" className="inline-flex rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-800">
          Open business settings
        </Link>
      </div>
    )
  }
  if (!canSell) {
    return <Alert kind="error">Your role does not have permission to create POS sales.</Alert>
  }
  if (terminalsQuery.isError) {
    return <Alert kind="error">POS terminals could not be loaded. Check your connection or ask an administrator.</Alert>
  }
  if (
    terminalsQuery.isLoading
    || ((canOpenShift || canManagePos) && shiftsQuery.isLoading)
    || productCategoriesQuery.isLoading
  ) {
    return <div className="py-16 text-center text-gray-500">Loading POS…</div>
  }

  const rootCategories = productCategories.filter(
    (category) => !category.parent_id || !productCategories.some((candidate) => candidate.id === category.parent_id),
  )
  const categoryChildren = (parentId: string) =>
    productCategories.filter((category) => category.parent_id === parentId)
  const cashierInitials = user?.name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join('') || 'BM'

  function chooseProductCategory(category: PosCategory | null) {
    setSelectedProductCategoryId(category?.id ?? '')
    setCategory('')
    setCategoryTerm('')
    setSearch('')
    setSearchTerm('')
    setSearchPage(1)
    setSelectedProductIndex(-1)
  }

  function startNewOrder() {
    if (cart.length > 0) {
      setConfirmNewOrder(true)
      return
    }
    resetOrder()
  }

  function resetOrder() {
    setCart([])
    setLastSale(null)
    setPaymentMethod('cash')
    setCashTendered('')
    setOrderNote('')
    setShowOrderNote(false)
    setError(null)
  }

  return (
    <div className="pos-kiosk-page flex min-h-screen bg-[#1c1713] text-[#f4eee8]">
      <nav aria-label="POS actions" className="hidden w-[62px] shrink-0 flex-col items-center gap-2 border-r border-[#40352a] bg-[#211b16] py-3 lg:flex">
        <button
          type="button"
          onClick={startNewOrder}
          aria-label="Start a new order"
          className="mb-3 flex h-12 w-12 flex-col items-center justify-center gap-0.5 rounded-xl bg-[#f0aa1b] text-[#2b2116] shadow-sm transition hover:bg-[#ffc14a] focus-visible:outline-2 focus-visible:outline-white"
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span className="text-[8px] font-bold uppercase">New</span>
        </button>
        <Link to="/pos/back-office" aria-label="POS back office" className="flex h-12 w-12 flex-col items-center justify-center gap-1 rounded-xl text-[#b8aa9b] transition hover:bg-[#382d23] hover:text-white">
          <ClipboardList className="h-4 w-4" aria-hidden="true" />
          <span className="text-[8px] font-medium uppercase">Manage</span>
        </Link>
        {(canOpenShift || canManagePos) && (
          <Link to="/pos/shifts" aria-label="POS shifts" className="flex h-12 w-12 flex-col items-center justify-center gap-1 rounded-xl text-[#b8aa9b] transition hover:bg-[#382d23] hover:text-white">
            <Store className="h-4 w-4" aria-hidden="true" />
            <span className="text-[8px] font-medium uppercase">Shifts</span>
          </Link>
        )}
        {canManagePos && (
          <Link to="/pos/stocktake" aria-label="POS stock-taking" className="flex h-12 w-12 flex-col items-center justify-center gap-1 rounded-xl text-[#b8aa9b] transition hover:bg-[#382d23] hover:text-white">
            <Tags className="h-4 w-4" aria-hidden="true" />
            <span className="text-[8px] font-medium uppercase">Stock</span>
          </Link>
        )}
        <Link to="/app" aria-label="Exit POS" className="mt-auto flex h-12 w-12 flex-col items-center justify-center gap-1 rounded-xl text-[#b8aa9b] transition hover:bg-[#382d23] hover:text-white">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span className="text-[8px] font-medium uppercase">Exit</span>
        </Link>
      </nav>

      <aside aria-label="Product categories" className="hidden w-[176px] shrink-0 flex-col border-r border-[#40352a] bg-[#292119] md:flex">
        <div className="border-b border-[#40352a] px-3 py-3">
          <h2 className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#b7a795]">Categories</h2>
        </div>
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
          <button
            type="button"
            aria-pressed={!selectedProductCategoryId && !categoryTerm}
            onClick={() => chooseProductCategory(null)}
            className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition ${
              !selectedProductCategoryId && !categoryTerm
                ? 'bg-[#f0aa1b] font-semibold text-[#2b2116]'
                : 'text-[#d4c8bb] hover:bg-[#3b3025]'
            }`}
          >
            <ShoppingBasket className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span className="truncate">All</span>
          </button>
          {rootCategories.map((rootCategory) => {
            const Icon = getCategoryIcon(rootCategory.name)
            const children = categoryChildren(rootCategory.id)
            const selected = selectedProductCategoryId === rootCategory.id
              || children.some((child) => child.id === selectedProductCategoryId)
            return (
              <div key={rootCategory.id}>
                <div className="flex items-center">
                  <button
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      chooseProductCategory(rootCategory)
                      if (children.length > 0) setExpandedCategoryId(rootCategory.id)
                    }}
                    className={`flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                      selected
                        ? 'bg-[#f0aa1b] font-semibold text-[#2b2116]'
                        : 'text-[#d4c8bb] hover:bg-[#3b3025]'
                    }`}
                  >
                    <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                    <span className="truncate">{rootCategory.name}</span>
                  </button>
                  {children.length > 0 && (
                    <button
                      type="button"
                      aria-label={`${expandedCategoryId === rootCategory.id ? 'Hide' : 'Show'} ${rootCategory.name} subcategories`}
                      aria-expanded={expandedCategoryId === rootCategory.id}
                      onClick={() => setExpandedCategoryId((current) =>
                        current === rootCategory.id ? '' : rootCategory.id,
                      )}
                      className="flex h-8 w-7 shrink-0 items-center justify-center rounded-md text-[#a99a89] hover:bg-[#3b3025] hover:text-white"
                    >
                      <ChevronDown className={`h-3.5 w-3.5 transition-transform ${expandedCategoryId === rootCategory.id ? 'rotate-180' : ''}`} aria-hidden="true" />
                    </button>
                  )}
                </div>
                {expandedCategoryId === rootCategory.id && children.map((child) => {
                  const ChildIcon = getCategoryIcon(child.name)
                  return (
                    <button
                      key={child.id}
                      type="button"
                      aria-pressed={selectedProductCategoryId === child.id}
                      onClick={() => chooseProductCategory(child)}
                      className={`ml-3 flex w-[calc(100%-0.75rem)] items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[11px] transition ${
                        selectedProductCategoryId === child.id
                          ? 'bg-[#60441c] font-semibold text-[#ffd57e]'
                          : 'text-[#b8aa9b] hover:bg-[#3b3025] hover:text-white'
                      }`}
                    >
                      <ChildIcon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{child.name}</span>
                    </button>
                  )
                })}
              </div>
            )
          })}
          {productCategoriesQuery.isError && (
            <p className="px-2 py-3 text-[10px] leading-4 text-red-300">Categories could not be loaded.</p>
          )}
          {productCategories.length === 0 && !productCategoriesQuery.isError && (
            <p className="px-2 py-3 text-[10px] leading-4 text-[#a99a89]">No catalogue categories yet.</p>
          )}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="relative z-10 flex flex-wrap items-center gap-3 border-b border-[#40352a] bg-[#211b16] px-3 py-3 text-white sm:flex-nowrap sm:px-5">
          <button
            type="button"
            ref={menuButtonRef}
            onClick={navigationMenu.open}
            aria-label="Open menu"
            aria-haspopup="dialog"
            aria-expanded={navigationMenu.isOpen}
            aria-controls="app-navigation-drawer"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/20 text-white/80 transition hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#d9d0ff] focus-visible:ring-offset-2 focus-visible:ring-offset-[#17171b]"
          >
            <Menu className="h-4 w-4" aria-hidden="true" />
          </button>
          <div className="flex min-w-0 items-center gap-2.5">
            {brandingQuery.data?.logo_url ? (
              <img
                src={brandingQuery.data.logo_url}
                alt=""
                className="h-8 w-8 shrink-0 rounded-full bg-white object-contain p-1"
              />
            ) : (
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#d8dc9c] text-[#20231a]">
                <Store className="h-4 w-4" aria-hidden="true" />
              </span>
            )}
            <span className="max-w-32 truncate text-sm font-semibold sm:max-w-44">
              {brandingQuery.data?.receipt_title || user?.current_tenant?.name || 'BrathaMatu'}
            </span>
          </div>
          <nav aria-label="POS navigation" className="order-3 flex w-full items-center gap-1 overflow-x-auto sm:order-none sm:w-auto sm:flex-1 sm:justify-center">
            <Link to="/app" className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-2 text-xs text-white/65 transition hover:bg-white/10 hover:text-white">
              <Home className="h-3.5 w-3.5" aria-hidden="true" /> Home
            </Link>
            <Link to="/pos" aria-current="page" className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-[#d9d0ff] px-3 py-2 text-xs font-semibold text-[#221c42] shadow-sm">
              <Store className="h-3.5 w-3.5" aria-hidden="true" /> Menu
            </Link>
            <Link to="/pos/back-office" className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-2 text-xs text-white/65 transition hover:bg-white/10 hover:text-white">
              <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" /> Orders
            </Link>
            {canOpenShift && (
              <Link to="/pos/shifts" className="hidden shrink-0 rounded-full px-3 py-2 text-xs text-white/65 transition hover:bg-white/10 hover:text-white sm:inline-flex">
                Shifts
              </Link>
            )}
            {canManagePos && (
              <>
                <Link to="/pos/terminals" className="hidden shrink-0 rounded-full px-3 py-2 text-xs text-white/65 transition hover:bg-white/10 hover:text-white sm:inline-flex">
                  Terminals
                </Link>
                <Link to="/pos/stocktake" className="hidden shrink-0 rounded-full px-3 py-2 text-xs text-white/65 transition hover:bg-white/10 hover:text-white sm:inline-flex">
                  Stock-taking
                </Link>
              </>
            )}
          </nav>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setShowNotificationsDialog(true)}
              aria-label={`Notifications${(notificationsQuery.data?.unread_count ?? 0) > 0 ? `, ${notificationsQuery.data?.unread_count} unread` : ''}`}
              aria-haspopup="dialog"
              aria-expanded={showNotificationsDialog}
              className="relative flex h-8 w-8 items-center justify-center rounded-full text-white/70 transition hover:bg-white/10 hover:text-white"
            >
              <Bell className="h-4 w-4" aria-hidden="true" />
              {(notificationsQuery.data?.unread_count ?? 0) > 0 && (
                <span className="absolute -right-1 -top-1 flex min-h-4 min-w-4 items-center justify-center rounded-full bg-[#f0aa1b] px-1 text-[9px] font-bold text-[#2b2116]">
                  {notificationsQuery.data?.unread_count}
                </span>
              )}
            </button>
            <Link to="/settings" aria-label="Settings" className="flex h-8 w-8 items-center justify-center rounded-full text-white/70 transition hover:bg-white/10 hover:text-white">
              <Settings className="h-4 w-4" aria-hidden="true" />
            </Link>
            <Link to="/profile" aria-label={`Cashier ${user?.name ?? ''}`} className="flex h-8 w-8 items-center justify-center rounded-full bg-[#d8dc9c] text-[10px] font-bold text-[#20231a]">
              {cashierInitials}
            </Link>
          </div>
        </header>

      <main className="flex min-w-0 flex-1 flex-col">
      <div className="space-y-2 bg-[#211b16] px-3 pt-3 sm:px-5">
      {error && <Alert kind="error">{error}</Alert>}
      {brandingQuery.isError && (
        <Alert kind="error">Receipt branding could not be loaded. Printed receipts may not include your saved customization.</Alert>
      )}
      {taxonomyQuery.isError && (
        <Alert kind="error">
          Could not load the business category directory. Refresh and retry before choosing a category.
        </Alert>
      )}
      {productCategoriesQuery.isError && (
        <Alert kind="error">Catalogue categories could not be loaded. Product search is still available.</Alert>
      )}
      {lastSale && (
        <Alert kind="success">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>
              Sale {lastSale.reference} completed — receipt {lastSale.receipt_number ?? 'missing'}. Total{' '}
              {money(lastSale.total_amount, lastSale.currency)}
              {lastSale.cash_change !== null && lastSale.cash_change > 0
                ? ` · change ${money(lastSale.cash_change, lastSale.currency)}`
                : ''}
            </span>
            <Button variant="secondary" onClick={() => printReceipt(lastSale)}>
              Print receipt
            </Button>
          </div>
        </Alert>
      )}
      </div>

      <div className="grid min-w-0 flex-1 grid-cols-1 md:grid-cols-[minmax(0,1.8fr)_minmax(270px,0.82fr)]">
      <div className="min-w-0 space-y-3 bg-[#241d17] p-2.5 sm:p-3">
      <section
        aria-label="Selling controls"
        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#514235] bg-[#2a2119] px-3 py-2 shadow-sm"
      >
        <div className="min-w-0 flex-1 sm:max-w-64">
          {terminals.length > 0 ? (
            <Select
              label="Terminal"
              name="terminal"
              value={activeTerminal?.id ?? ''}
              onChange={(event) => setTerminalId(event.target.value)}
            >
              {terminals.map((terminal) => (
                <option key={terminal.id} value={terminal.id}>
                  {terminal.name}
                </option>
              ))}
            </Select>
          ) : canManagePos ? (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1">
                <p className="mb-1 text-xs font-medium uppercase tracking-wide text-[#b8aa9b]">New terminal</p>
                <Field
                  label="Terminal name"
                  name="terminal_name"
                  value={newTerminalName}
                  onChange={(event) => setNewTerminalName(event.target.value)}
                  placeholder="Till 1"
                />
                <Select
                  label="Business category"
                  name="new_terminal_category"
                  value={newTerminalCategory}
                  disabled={activitiesQuery.isLoading || activitiesQuery.isError || taxonomyQuery.isLoading || taxonomyQuery.isError}
                  onChange={(event) => setNewTerminalCategory(event.target.value)}
                >
                  <option value="">General POS (no category selected)</option>
                  {registeredIndustryCategories.map((category) => {
                    const parent = industryCategories.find((candidate) => candidate.slug === category.parent_slug)
                    return (
                      <option key={category.slug} value={category.slug}>
                        {parent ? `${parent.name} / ${category.name}` : category.name}
                      </option>
                    )
                  })}
                </Select>
                {newTerminalCategoryConfig && (
                  <div className="mt-2 text-xs text-ws-muted" aria-live="polite">
                    Recommended: {newTerminalCategoryConfig.recommended_features
                      .map((feature) => feature.name).join(', ') || 'standard sales and inventory workflows'}
                  </div>
                )}
              </div>
              <Button
                onClick={handleCreateTerminal}
                loading={createTerminal.isPending}
                disabled={newTerminalName.trim() === '' || activitiesQuery.isLoading || activitiesQuery.isError}
              >
                Create terminal
              </Button>
              {activitiesQuery.isError && (
                <p role="alert" className="text-xs text-red-300">Registered business activities could not be loaded. Refresh before creating a terminal.</p>
              )}
            </div>
          ) : (
            <p className="rounded-lg border border-[#514235] bg-[#241d17] p-3 text-xs text-[#b8aa9b]">
              No terminal is set up yet. Ask a POS manager to create one for this registered business.
            </p>
          )}
          {activeTerminal && (
            <div className="sr-only">
              {activeCategory?.name ?? activeTerminal.profile_key ?? 'general'} · {activeTerminal.cart_mode ?? 'retail'}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button
            variant="secondary"
            className="h-8 px-3 py-1 text-[10px]"
            aria-haspopup="dialog"
            aria-expanded={showOrderTypeDialog}
            onClick={() => setShowOrderTypeDialog(true)}
            disabled={!activeTerminal}
          >
            Order type: {selectedOrderType}
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
          <div className="flex min-h-8 items-center gap-2 rounded-full border border-[#514235] bg-[#241d17] px-3 text-[10px]">
            <span className={`h-2 w-2 rounded-full ${openShift ? 'bg-ws-success' : 'bg-ws-warning'}`} />
            <span className="font-semibold text-white">{openShift ? 'Shift open' : 'Shift closed'}</span>
            {openShift && (
              <span className="text-[#b8aa9b]">
                · Float {money(openShift.opening_float, currency)}
              </span>
            )}
          </div>
          {activeTerminal && !openShift && canOpenShift && (
            <Button className="h-8 px-3 py-1 text-[10px]" onClick={() => setShowShiftDialog(true)}>
              Open shift
            </Button>
          )}
          {activeTerminal && !openShift && !canOpenShift && (
            <span className="text-[10px] text-[#b8aa9b]">Manager required to open</span>
          )}
        </div>
      </section>

        <section
          aria-labelledby="pos-products-heading"
          className="min-w-0 rounded-xl border border-[#514235] bg-[#2a2119] p-3 shadow-sm sm:p-4"
        >
          <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="pos-products-heading" className="text-base font-semibold text-ws-text">
                {activeTerminal?.profile_key === 'restaurant' ? 'Explore Menu' : 'Explore Products'}
              </h2>
              <p className="mt-0.5 text-xs text-[#b8aa9b]">Browse this terminal’s active catalogue.</p>
            </div>
            <Badge tone={openShift ? 'green' : 'amber'}>
              {openShift ? 'Ready to sell' : 'Shift required'}
            </Badge>
          </div>

          <form
            className="flex min-w-0 items-center gap-2 rounded-lg border border-[#9a6c2b] bg-[#211b16] px-3 py-2"
            onSubmit={(event) => {
              event.preventDefault()
              runSearch()
            }}
          >
            <Search className="h-4 w-4 shrink-0 text-[#ad9c89]" aria-hidden="true" />
            <input
              aria-label="Search products by name or SKU"
              aria-controls="pos-product-results"
              aria-keyshortcuts="ArrowDown ArrowUp Enter"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={navigateSearchResults}
              placeholder="Search products by name or SKU…"
              className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none placeholder:text-[#9f9080]"
            />
            <button type="submit" className="rounded-md bg-[#f0aa1b] px-3 py-1.5 text-xs font-bold text-[#2b2116] hover:bg-[#ffc14a]">
              Search
            </button>
          </form>
          <p className="sr-only" aria-live="polite">
            {searchResults[selectedProductIndex]
              ? `Selected ${searchResults[selectedProductIndex].name}. Press Enter to add it to the order.`
              : 'Use the up and down arrow keys to select a product, then press Enter to add it.'}
          </p>

          <div className="space-y-2 rounded-xl border border-[#514235] bg-[#211b16] p-2.5">
            <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <Field
                label="Scan barcode"
                name="barcode"
                value={barcode}
                onChange={(event) => setBarcode(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    void handleBarcodeLookup()
                  }
                }}
                placeholder="Scan barcode and press Enter"
              />
              <Button
                onClick={() => void handleBarcodeLookup()}
                loading={lookupBusy}
                disabled={barcode.trim() === ''}
              >
                <span className="inline-flex items-center gap-2">
                  <ScanLine className="h-4 w-4" aria-hidden="true" />
                  Scan
                </span>
              </Button>
            </div>

            <details className="rounded-lg border border-[#514235] px-3 py-2">
              <summary className="cursor-pointer text-xs font-medium text-[#c5b5a3]">More filters</summary>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <Field
                label="Brand filter"
                name="pos_brand_filter"
                value={brand}
                onChange={(event) => setBrand(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    runSearch()
                  }
                }}
                placeholder="Any brand"
              />
              <Field
                label="Category filter"
                name="pos_category_filter"
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                placeholder="Any category"
              />
              <Select
                label="Letter filter"
                name="pos_letter_filter"
                value={letter}
                onChange={(event) => setLetter(event.target.value)}
              >
                <option value="">All letters</option>
                {'ABCDEFGHIJKLMNOPQRSTUVWXYZ#'.split('').map((item) => (
                  <option key={item} value={item}>{item}</option>
                ))}
              </Select>
              <div className="flex items-end justify-end">
                <Button
                  variant="secondary"
                  onClick={runSearch}
                  disabled={
                    search.trim() === '' &&
                    brand.trim() === '' &&
                    category.trim() === '' &&
                    letter.trim() === ''
                  }
                >
                  <span className="inline-flex items-center gap-2">
                    <Search className="h-4 w-4" aria-hidden="true" />
                    Search
                  </span>
                </Button>
              </div>
              </div>
            </details>
          </div>

          <nav aria-label="Product categories" className="mt-3 flex gap-2 overflow-x-auto pb-1 md:hidden">
            <button
              type="button"
              aria-pressed={!selectedProductCategoryId && !categoryTerm}
              onClick={() => chooseProductCategory(null)}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-ws-gold ${
                !selectedProductCategoryId && !categoryTerm
                  ? 'border-[#f0aa1b] bg-[#f0aa1b] text-[#2b2116]'
                  : 'border-[#665646] bg-[#2a2119] text-[#c5b5a3] hover:text-white'
              }`}
            >
              All
            </button>
              {productCategories.map((productCategory) => {
                const Icon = getCategoryIcon(productCategory.name)
                const selected = selectedProductCategoryId === productCategory.id
                return (
                  <button
                    key={productCategory.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => chooseProductCategory(productCategory)}
                    className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium transition focus-visible:outline-2 focus-visible:outline-ws-gold ${
                      selected
                        ? 'border-[#f0aa1b] bg-[#f0aa1b] text-[#2b2116]'
                        : 'border-[#665646] bg-[#2a2119] text-[#c5b5a3] hover:text-white'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      {productCategory.name}
                    </span>
                  </button>
                )
              })}
          </nav>

          <div className="mt-4 flex items-center justify-between gap-3">
            <h3 className="text-sm font-semibold text-white">
              {activeTerminal?.profile_key === 'restaurant' ? 'Menu' : 'Catalogue'}
            </h3>
            {productsQuery.data && (
              <span className="text-xs text-ws-muted">
                {productsQuery.data.pagination.total} products
              </span>
            )}
          </div>

          {productsQuery.isFetching && <p role="status" className="mt-3 text-sm text-ws-muted">Searching…</p>}
          {productsQuery.isError && (
            <Alert kind="error">Products could not be loaded. Check the connection and try the search again.</Alert>
          )}
          {(searchTerm !== '' || brandTerm !== '' || categoryTerm !== '' || selectedProductCategoryId !== '' || letterTerm !== '') &&
            !productsQuery.isFetching &&
            searchResults.length === 0 && (
              <p className="mt-3 rounded-xl border border-dashed border-ws-line-strong p-6 text-center text-sm text-ws-muted">
                No active products matched this search or category.
              </p>
            )}
          {searchResults.length === 0 && !productsQuery.isFetching && searchTerm === '' && brandTerm === '' && categoryTerm === '' && !selectedProductCategoryId && letterTerm === '' && (
            <p className="mt-3 rounded-xl border border-dashed border-ws-line-strong p-6 text-center text-sm text-ws-muted">
              No active catalogue products are available for this terminal.
            </p>
          )}
          {searchResults.length > 0 && (
            <ul id="pos-product-results" className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(145px,1fr))] gap-3">
              {searchResults.map((product, index) => {
                const variant = product.variants.find(
                  (item) => item.status === 'active' && item.selling_price !== null,
                )
                const price = variant?.selling_price
                const canAdd = typeof price === 'number' && price > 0
                const variantIds = new Set(product.variants.map((item) => item.id))
                const cartQuantity = cart.reduce(
                  (quantity, line) => quantity + (variantIds.has(line.variant_id) ? line.quantity : 0),
                  0,
                )
                const firstLineIndex = cart.findIndex((line) => variantIds.has(line.variant_id))
                return (
                  <li
                    key={product.id}
                    id={`pos-product-${product.id}`}
                    className={`flex min-w-0 max-w-[250px] flex-col overflow-hidden rounded-xl border bg-[#342b23] p-2.5 shadow-[0_6px_18px_-16px_rgba(0,0,0,0.8)] transition hover:-translate-y-0.5 hover:border-[#d59b35] hover:shadow-lg ${
                      selectedProductIndex === index
                        ? 'border-[#f0aa1b] ring-2 ring-[#f0aa1b]'
                        : 'border-[#625548]'
                    }`}
                  >
                    <div className="relative aspect-[1.4] overflow-hidden rounded-lg bg-[#473c31]">
                      <ProductImage
                        imageUrl={product.image_url}
                        name={product.name}
                        className="h-full w-full object-cover"
                      />
                      <span className="absolute bottom-2 left-2 max-w-[75%] truncate rounded-full bg-[#211b16]/90 px-2 py-1 text-[10px] font-medium text-[#e2d6c9] shadow-sm">
                        {product.category?.name ?? product.brand ?? 'Catalogue item'}
                      </span>
                      <button
                        type="button"
                        aria-label={`Details and options for ${product.name}`}
                        onClick={() => openProductDetails(product)}
                        className="absolute right-2 top-2 flex h-8 w-8 items-center justify-center rounded-full bg-[#211b16]/90 text-[#f4eee8] shadow-sm transition hover:bg-[#3b3025] focus-visible:outline-2 focus-visible:outline-[#f0aa1b]"
                      >
                        <Info className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                    <div className="flex min-h-20 flex-1 flex-col pt-2.5">
                      <p className="line-clamp-2 min-h-9 text-xs font-semibold leading-4 text-[#f4eee8]">{product.name}</p>
                      {product.description && (
                        <p className="mt-1 line-clamp-2 text-[10px] leading-4 text-[#b8aa9b]">{product.description}</p>
                      )}
                      <div className="mt-auto flex items-center justify-between gap-1 pt-2">
                        <span className="text-xs font-bold text-[#ffc14a]">
                          {canAdd ? money(price) : 'Price not set'}
                        </span>
                        <span className="truncate text-[9px] text-[#a99a89]">{product.sku ?? 'No SKU'}</span>
                      </div>
                    </div>
                    <div className="mt-2 flex items-center justify-between border-t border-[#514235] pt-2">
                      {cartQuantity > 0 ? (
                        <div className="flex items-center gap-2" aria-label={`${cartQuantity} in current order`}>
                          <button
                            type="button"
                            aria-label={`Remove one ${product.name}`}
                            onClick={() => {
                              if (firstLineIndex < 0) return
                              const line = cart[firstLineIndex]
                              if (line.quantity <= 1) removeLine(firstLineIndex)
                              else updateLine(firstLineIndex, line.quantity - 1)
                            }}
                            className="flex h-7 w-7 items-center justify-center rounded-full border border-[#665646] bg-[#241d17] text-white transition hover:bg-[#473c31] focus-visible:outline-2 focus-visible:outline-[#f0aa1b]"
                          >
                            <Minus className="h-3 w-3" aria-hidden="true" />
                          </button>
                          <span className="min-w-4 text-center text-xs font-semibold text-white">{cartQuantity}</span>
                          <button
                            type="button"
                            aria-label={`Add one ${product.name}`}
                            onClick={() => variant && addToCart(product, undefined, variant.id)}
                            disabled={lookupBusy || !canAdd}
                            className="flex h-7 w-7 items-center justify-center rounded-full bg-[#f0aa1b] text-[#2b2116] transition hover:brightness-105 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-[#f0aa1b]"
                          >
                            <Plus className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                      ) : (
                        <span className="text-[10px] text-[#b8aa9b]">Add to order</span>
                      )}
                      {cartQuantity === 0 && (
                        <button
                          type="button"
                          aria-label={`Add ${product.name}`}
                          onClick={() => variant && addToCart(product, undefined, variant.id)}
                          disabled={lookupBusy || !canAdd}
                          className="flex h-8 w-8 items-center justify-center rounded-full bg-[#f0aa1b] text-[#2b2116] shadow-sm transition hover:brightness-105 disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-[#f0aa1b]"
                        >
                          <Plus className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}

          {productsQuery.data && productsQuery.data.pagination.total > 0 && (
            <div className="mt-4 flex flex-col gap-3 border-t border-ws-line pt-4 text-sm text-ws-muted sm:flex-row sm:items-center sm:justify-between">
              <span>
                Page {productsQuery.data.pagination.current_page} of {productsQuery.data.pagination.last_page} ·{' '}
                {productsQuery.data.pagination.total} products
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
        </section>
      </div>

        <aside
          aria-labelledby="pos-cart-heading"
          className="min-w-0 border-t border-[#40352a] bg-[#211b16] p-3 sm:p-4 md:max-h-screen md:overflow-y-auto md:border-l md:border-t-0"
        >
          <div className="rounded-xl border border-[#514235] bg-[#2a2119] p-3 shadow-sm sm:p-4">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#4b3923] text-[#ffc14a]">
                  <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                      <h2 id="pos-cart-heading" className="text-sm font-bold uppercase tracking-wide text-white">Current order</h2>
                  <p className="truncate text-xs text-[#b8aa9b]">
                    {activeTerminal?.name ?? 'No terminal selected'} · {cart.reduce((sum, line) => sum + line.quantity, 0)} items
                  </p>
                </div>
              </div>
              <button
                type="button"
                aria-label="Clear order"
                disabled={cart.length === 0}
                onClick={() => setCart([])}
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#a99a89] transition hover:bg-[#3b3025] hover:text-white disabled:opacity-40"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            {activeTerminal?.profile_key === 'restaurant' && selectedOrderType === 'Dine in' && (
              <div className="mt-3">
                <Field
                  label="Select table"
                  name="pos_table_reference"
                  value={profileContext.table_reference ?? ''}
                  onChange={(event) => setProfileContext((current) => ({ ...current, table_reference: event.target.value }))}
                  placeholder="Table 12"
                />
              </div>
            )}
            {activeTerminal?.profile_key === 'wholesale' && (
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <Field
                  label="Customer reference"
                  name="pos_wholesale_customer_reference"
                  value={profileContext.customer_reference ?? ''}
                  onChange={(event) => setProfileContext((current) => ({ ...current, customer_reference: event.target.value }))}
                />
                <Field
                  label="Delivery mode"
                  name="pos_delivery_mode"
                  value={profileContext.delivery_mode ?? ''}
                  onChange={(event) => setProfileContext((current) => ({ ...current, delivery_mode: event.target.value }))}
                  placeholder="delivery / collection"
                />
              </div>
            )}
            {activeTerminal?.profile_key === 'salon' && (
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <Field
                  label="Customer reference"
                  name="pos_salon_customer_reference"
                  value={profileContext.customer_reference ?? ''}
                  onChange={(event) => setProfileContext((current) => ({ ...current, customer_reference: event.target.value }))}
                />
                <Field
                  label="Service type"
                  name="pos_service_type"
                  value={profileContext.service_type ?? ''}
                  onChange={(event) => setProfileContext((current) => ({ ...current, service_type: event.target.value }))}
                />
              </div>
            )}
            {activeTerminal?.profile_key === 'hardware' && (
              <div className="mt-3">
                <Field
                  label="Measurement unit"
                  name="pos_measurement_unit"
                  value={profileContext.measurement_unit ?? ''}
                  onChange={(event) => setProfileContext((current) => ({ ...current, measurement_unit: event.target.value }))}
                  placeholder="metres"
                />
              </div>
            )}
            {activeTerminal?.profile_key === 'pharmacy' && (
              <div className="mt-3">
                <Field
                  label="Dispensing reference"
                  name="pos_dispensing_reference"
                  value={profileContext.dispensing_reference ?? ''}
                  onChange={(event) => setProfileContext((current) => ({ ...current, dispensing_reference: event.target.value }))}
                />
              </div>
            )}
            {activeTerminal?.profile_key === 'hotel' && (
              <div className="mt-3">
                <Field
                  label="Room or booking reference"
                  name="pos_room_or_booking_reference"
                  value={profileContext.room_or_booking_reference ?? ''}
                  onChange={(event) => setProfileContext((current) => ({ ...current, room_or_booking_reference: event.target.value }))}
                />
              </div>
            )}
            {activeTerminal?.profile_key === 'fuel' && (
              <div className="mt-3">
                <Field
                  label="Pump or meter reference"
                  name="pos_pump_or_meter_reference"
                  value={profileContext.pump_or_meter_reference ?? ''}
                  onChange={(event) => setProfileContext((current) => ({ ...current, pump_or_meter_reference: event.target.value }))}
                />
              </div>
            )}

            <div className="mt-3 flex items-center justify-between rounded-xl bg-[#211b16] px-3 py-2 text-xs">
              <span className="text-[#b8aa9b]">Order status</span>
              <Badge tone={cart.length > 0 ? 'blue' : openShift ? 'green' : 'amber'}>
                {cart.length > 0 ? 'In progress' : openShift ? 'Ready to order' : 'Shift required'}
              </Badge>
            </div>

            {cart.length === 0 ? (
              <div className="mt-3 flex min-h-24 flex-col items-center justify-center rounded-xl border border-dashed border-[#665646] bg-[#211b16] px-3 py-4 text-center">
                <ShoppingCart className="mb-1.5 h-5 w-5 text-[#a99a89]" aria-hidden="true" />
                <p className="text-xs font-medium text-[#d4c8bb]">Your order is empty</p>
                <p className="mt-1 text-[10px] text-[#a99a89]">Choose a product to get started.</p>
              </div>
            ) : (
              <ul className="mt-3 max-h-64 space-y-2 overflow-y-auto pr-1">
                {cart.map((line, index) => {
                  const unitTotal = line.unit_price + line.options.reduce((sum, option) => sum + option.price, 0)
                  return (
                    <li
                      key={`${line.variant_id}:${line.options.map((option) => option.id).sort().join('|')}`}
                      className="rounded-xl border border-[#514235] bg-[#211b16] p-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-[#f4eee8]">{line.product_name}</p>
                          <p className="mt-0.5 truncate text-[10px] text-[#a99a89]">
                            {[line.sku, line.barcode].filter(Boolean).join(' · ') || line.unit}
                          </p>
                          {line.options.length > 0 && (
                            <p className="mt-1 text-[10px] text-[#b8aa9b]">
                              {line.options.map((option) => option.label).join(', ')}
                            </p>
                          )}
                        </div>
                        <button
                          type="button"
                          aria-label={`Remove ${line.product_name} from order`}
                          onClick={() => removeLine(index)}
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[#a99a89] hover:bg-[#4a2d29] hover:text-[#ff9487]"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                      <div className="mt-2 flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            aria-label={`Decrease quantity of ${line.product_name}`}
                            onClick={() => line.quantity <= 1 ? removeLine(index) : updateLine(index, line.quantity - 1)}
                            className="flex h-6 w-6 items-center justify-center rounded-full border border-[#665646] text-white hover:bg-[#3b3025]"
                          >
                            <Minus className="h-3 w-3" aria-hidden="true" />
                          </button>
                          <label className="sr-only" htmlFor={`pos-quantity-${index}`}>
                            Quantity for {line.product_name}
                          </label>
                          <input
                            id={`pos-quantity-${index}`}
                            type="number"
                            min={1}
                            step="1"
                            value={line.quantity}
                            onChange={(event) => updateLine(index, Math.max(1, Number(event.target.value) || 1))}
                            className="w-9 rounded-md border border-[#665646] bg-[#342b23] px-1 py-1 text-center text-xs text-white focus:outline-2 focus:outline-[#f0aa1b]"
                          />
                          <button
                            type="button"
                            aria-label={`Increase quantity of ${line.product_name}`}
                            onClick={() => updateLine(index, line.quantity + 1)}
                            className="flex h-6 w-6 items-center justify-center rounded-full border border-[#665646] text-white hover:bg-[#3b3025]"
                          >
                            <Plus className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                        <span className="text-xs font-semibold text-white">{money(line.quantity * unitTotal, currency)}</span>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}

            <button
              type="button"
              aria-expanded={showOrderNote}
              onClick={() => setShowOrderNote((show) => !show)}
              className="mt-3 inline-flex min-h-8 items-center rounded-full border border-[#665646] bg-[#211b16] px-3 text-[10px] font-medium text-[#c5b5a3] transition hover:bg-[#3b3025] hover:text-white"
            >
              {activeTerminal?.profile_key === 'restaurant' ? 'Cooking request' : 'Order note'}
            </button>
            {showOrderNote && (
              <label className="mt-2 block space-y-1">
                <span className="text-xs font-medium text-[#e2d6c9]">
                  {activeTerminal?.profile_key === 'restaurant' ? 'Kitchen or delivery instructions' : 'Order note'}
                </span>
                <textarea
                  value={orderNote}
                  maxLength={1000}
                  rows={2}
                  onChange={(event) => setOrderNote(event.target.value)}
                  className="w-full rounded-lg border border-[#665646] bg-[#211b16] px-3 py-2 text-xs text-white focus:outline-2 focus:outline-[#f0aa1b]"
                />
              </label>
            )}
          </div>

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
                    resetOrder()
                    setConfirmNewOrder(false)
                  }}
                >
                  Discard and start new
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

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
                        const next: Record<string, string> = { ...current, order_type: orderType }
                        if (orderType !== 'Dine in') delete next.table_reference
                        return next
                      })
                      setShowOrderTypeDialog(false)
                    }}
                    className={`min-h-11 rounded-lg border px-4 py-2 text-left text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-[#f0aa1b] ${
                      selectedOrderType === orderType
                        ? 'border-[#f0aa1b] bg-[#f0aa1b] text-[#2b2116]'
                        : 'border-ws-line bg-ws-bg text-ws-text hover:border-[#9b7a4f]'
                    }`}
                  >
                    {orderType}
                  </button>
                ))}
              </div>
            </DialogContent>
          </Dialog>

          <Dialog open={showShiftDialog} onOpenChange={setShowShiftDialog}>
            <DialogContent className="border-ws-line bg-ws-surface text-ws-text">
              <DialogHeader>
                <DialogTitle>Open shift</DialogTitle>
                <DialogDescription>
                  {activeTerminal ? `Start a shift on ${activeTerminal.name} before checkout.` : 'Select a terminal first.'}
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

          <Dialog open={showNotificationsDialog} onOpenChange={setShowNotificationsDialog}>
            <DialogContent className="max-h-[85vh] overflow-y-auto border-ws-line bg-ws-surface text-ws-text">
              <DialogHeader>
                <DialogTitle>Notifications</DialogTitle>
                <DialogDescription>
                  {notificationsQuery.data?.unread_count ?? 0} unread notifications.
                </DialogDescription>
              </DialogHeader>
              {notificationsQuery.isError && (
                <Alert kind="error">Notifications could not be loaded. Close this panel and try again.</Alert>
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
                        <p className={`text-sm ${notification.read_at ? 'font-medium' : 'font-semibold'}`}>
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
                                setError(err instanceof ApiError ? err.message : 'Could not mark notification as read.'),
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
                        setError(err instanceof ApiError ? err.message : 'Could not mark notifications as read.'),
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
              if (!open) setDetailsProduct(null)
            }}
          >
            <DialogContent className="max-h-[90vh] overflow-y-auto border-ws-line bg-ws-surface text-ws-text">
              <DialogHeader>
                <DialogTitle>{detailsProduct?.name ?? 'Product details'}</DialogTitle>
                <DialogDescription>
                  Product description and checkout options. Option prices are charged per item.
                </DialogDescription>
              </DialogHeader>
              {detailsProduct?.description && (
                <p className="whitespace-pre-wrap text-sm text-ws-muted">{detailsProduct.description}</p>
              )}
              {detailsProduct && detailsProduct.variants.filter((variant) => variant.status === 'active').length > 1 && (
                <Select
                  label="Variant"
                  name="pos_details_variant"
                  value={detailsVariantId}
                  onChange={(event) => {
                    setDetailsVariantId(event.target.value)
                    setSelectedOptionIds([])
                  }}
                >
                  {detailsProduct.variants
                    .filter((variant) => variant.status === 'active')
                    .map((variant) => (
                      <option key={variant.id} value={variant.id}>
                        {[variant.name, variant.sku, variant.selling_price === null ? null : money(variant.selling_price)]
                          .filter(Boolean)
                          .join(' · ')}
                      </option>
                    ))}
                </Select>
              )}
              {detailsOptions.length > 0 ? (
                <fieldset className="space-y-2">
                  <legend className="text-sm font-semibold text-ws-text">Available options</legend>
                  {detailsOptions.map((option) => (
                    <label key={option.id} className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-ws-line px-3 py-2 text-sm">
                      <span className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={selectedOptionIds.includes(option.id)}
                          onChange={(event) => setSelectedOptionIds((current) =>
                            event.target.checked
                              ? [...current, option.id]
                              : current.filter((id) => id !== option.id),
                          )}
                        />
                        {option.label}
                      </span>
                      <span className="text-ws-muted">{option.price > 0 ? `+${money(option.price)}` : 'No charge'}</span>
                    </label>
                  ))}
                </fieldset>
              ) : (
                <p className="rounded-lg border border-dashed border-ws-line-strong p-3 text-sm text-ws-muted">
                  No product-specific checkout options have been configured yet. Add options from the product’s catalogue details.
                </p>
              )}
              <section className="rounded-lg bg-ws-sunken/70 p-3">
                <h3 className="text-sm font-semibold text-ws-text">Suggested for {checkoutGuide.category}</h3>
                <p className="mt-1 text-xs text-ws-muted">{checkoutGuide.suggestions.join(' · ')}</p>
                <p className="mt-2 text-xs text-ws-faint">
                  Suggestions apply to this category and its subcategories. Configure the options relevant to each product.
                </p>
              </section>
              <DialogFooter>
                <Button
                  disabled={!detailsProduct || !detailsVariant}
                  onClick={() => {
                    if (detailsProduct && addToCart(detailsProduct, undefined, detailsVariantId, selectedOptionIds)) {
                      setDetailsProduct(null)
                    }
                  }}
                >
                  Add selected options
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>

          <div className="mt-3 space-y-2 rounded-xl border border-[#514235] bg-[#211b16] p-3">
            <div className="flex justify-between text-sm text-[#b8aa9b]">
              <span>Subtotal</span><span>{money(subtotal, currency)}</span>
            </div>
            <div className="flex justify-between text-sm text-[#b8aa9b]">
              <span>Tax</span><span>{money(taxTotal, currency)}</span>
            </div>
            <div className="flex justify-between text-sm text-[#b8aa9b]">
              <span>Discount</span><span>-{money(discountTotal, currency)}</span>
            </div>
            <div className="flex justify-between border-t border-[#514235] pt-3 text-base font-semibold text-white">
              <span>Total</span><span>{money(total, currency)}</span>
            </div>
          </div>

          <div className="mt-4 space-y-3 border-t border-[#514235] pt-4">
            <Select
              label="Payment method"
              name="payment_method"
              value={paymentMethod}
              onChange={(event) => {
                setPaymentMethod(event.target.value as 'cash' | 'mpesa' | 'card' | 'mixed')
                setError(null)
              }}
            >
              <option value="cash">Cash</option>
              <option value="mpesa">M-Pesa (sandbox)</option>
              <option value="card">Card</option>
              <option value="mixed">Mixed</option>
            </Select>
            {(paymentMethod === 'mpesa'
              || (paymentMethod === 'mixed' && mixedPayments.some((payment) => payment.method === 'mpesa'))) && (
              <p className="text-xs text-[#b8aa9b]" role="status">
                Sandbox M-Pesa tender: this records the payment method for testing and does not send a live STK push.
              </p>
            )}
            {paymentMethod === 'cash' && (
              <details className="rounded-lg border border-[#514235] px-3 py-2">
                <summary className="cursor-pointer text-xs font-medium text-[#c5b5a3]">Cash tendered and change</summary>
                <div className="mt-2">
                  <Field
                    label="Cash tendered"
                    name="cash_tendered"
                    type="number"
                    min={0}
                    step="0.01"
                    value={cashTendered}
                    onChange={(event) => setCashTendered(event.target.value)}
                    placeholder={total.toFixed(2)}
                    hint={cashReceived < total
                      ? 'Cash tendered is below the sale total.'
                      : `Change: ${money(change, currency)}`}
                  />
                </div>
              </details>
            )}
            {paymentMethod === 'mixed' && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-medium text-[#f4eee8]">Split tender amounts</p>
                  <Button
                    variant="secondary"
                    disabled={mixedPayments.length >= 3}
                    onClick={() => setMixedPayments((current) => [
                      ...current,
                      { method: 'card', amount: '', reference: '' },
                    ])}
                  >
                    Add payment method
                  </Button>
                </div>
                {mixedPayments.map((line, index) => (
                  <div key={index} className="grid grid-cols-1 items-end gap-3 rounded-xl border border-[#514235] p-3 sm:grid-cols-2">
                    <Select
                      label={`Payment method ${index + 1}`}
                      name={`mixed_payment_method_${index}`}
                      value={line.method}
                      onChange={(event) => setMixedPayments((current) => current.map((item, row) =>
                        row === index
                          ? { ...item, method: event.target.value as MixedPaymentLine['method'] }
                          : item,
                      ))}
                    >
                      <option value="cash">Cash</option>
                      <option value="mpesa">M-Pesa (sandbox)</option>
                      <option value="card">Card</option>
                    </Select>
                    <Field
                      label={`Amount ${index + 1}`}
                      name={`mixed_payment_amount_${index}`}
                      type="number"
                      min={0.01}
                      step="0.01"
                      value={line.amount}
                      onChange={(event) => setMixedPayments((current) => current.map((item, row) =>
                        row === index ? { ...item, amount: event.target.value } : item,
                      ))}
                    />
                    <Field
                      label={`Reference ${index + 1} (optional)`}
                      name={`mixed_payment_reference_${index}`}
                      value={line.reference}
                      onChange={(event) => setMixedPayments((current) => current.map((item, row) =>
                        row === index ? { ...item, reference: event.target.value } : item,
                      ))}
                    />
                    <Button
                      variant="danger"
                      disabled={mixedPayments.length <= 2}
                      onClick={() => setMixedPayments((current) => current.filter((_, row) => row !== index))}
                    >
                      Remove
                    </Button>
                  </div>
                ))}
                <p className="text-xs text-[#b8aa9b]">
                  Split total: {money(mixedTotalCents / 100, currency)} of {money(total, currency)}.
                  {!mixedPaymentValid && ' Amounts must match the sale total and include different payment methods.'}
                </p>
                {cashAllocation > 0 && (
                  <Field
                    label="Cash received for split payment"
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
          </div>

          <Button
            className="mt-4 w-full !bg-[#f0aa1b] !text-[#2b2116] hover:!bg-[#ffc14a]"
            onClick={handleCheckout}
            loading={createSale.isPending}
            disabled={cart.length === 0 || !openShift || !activeTerminal || !paymentValid}
            aria-label="Complete sale"
          >
            Place Order
          </Button>
        </aside>
      </div>
      </main>
    </div>
    </div>
  )
}
