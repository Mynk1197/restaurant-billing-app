const APPS_SCRIPT_URL = import.meta.env.VITE_APPS_SCRIPT_URL as string

function getIdToken(): string | null {
  return localStorage.getItem('idToken')
}

export class ServerUnreachableError extends Error {
  constructor() {
    super(navigator.onLine ? "Couldn't reach the billing server. Please try again in a moment." : "You're offline.")
    this.name = 'ServerUnreachableError'
  }
}

// Google ID tokens expire ~1 hour after being issued, and the backend
// re-verifies the token on every call -- these are the errors it returns
// once that happens (or if the account was removed from the Staff sheet
// mid-session). Distinct from business errors, which should surface as-is.
export function isAuthError(message: string): boolean {
  return (
    message.includes('Invalid Google token') ||
    message.includes('Missing idToken') ||
    message.includes('Not authorized') ||
    message.includes('Email not verified')
  )
}

function forceReauth() {
  localStorage.removeItem('idToken')
  localStorage.removeItem('staff')
  window.location.reload()
}

async function call<T>(action: string, params: Record<string, string> = {}): Promise<T> {
  const idToken = getIdToken()
  if (!idToken) throw new Error('Not signed in')
  // Apps Script web app responses are served via a redirect to a
  // googleusercontent.com echo URL that only accepts GET; browsers
  // silently downgrade POST to GET (dropping the body) on that redirect,
  // so every call here uses GET with query params instead of a POST body.
  const query = new URLSearchParams({ action, idToken, ...params })
  // When the Apps Script deployment itself is unreachable (e.g. Google
  // refusing it with a 403 "You need access" page because the owner's
  // authorization lapsed), the response is HTML with no CORS headers, so the
  // fetch rejects or the body isn't JSON. Both get one clear, distinct error
  // here instead of a raw TypeError/SyntaxError, so callers like Login can
  // tell "can't reach the server" apart from "not an authorized account".
  let json: { ok: boolean; data?: unknown; error?: string }
  try {
    const res = await fetch(`${APPS_SCRIPT_URL}?${query.toString()}`)
    json = await res.json()
  } catch {
    throw new ServerUnreachableError()
  }
  if (!json.ok) {
    const message = json.error || 'Request failed'
    if (action !== 'login' && isAuthError(message)) {
      forceReauth()
    }
    throw new Error(message)
  }
  return json.data as T
}

export interface Staff {
  name: string
  email: string
}

export interface Dish {
  Id: string
  Name: string
  Category: string
  Price: number
  Active: 'Y' | 'N'
}

export interface Settings {
  RestaurantName: string
  Address: string
  Phone: string
  SGSTRate: string
  CGSTRate: string
  NextBillNumber: string
  TableCount: string
}

export interface BillLineItem {
  dishId: string
  name: string
  category: string
  price: number
  qty: number
  lineTotal: number
}

export interface Bill {
  billNo: number
  dateTime: string
  customerName: string
  customerPhone: string
  items: BillLineItem[]
  subtotal: number
  discount: number
  sgst: number
  cgst: number
  total: number
  paymentMethod: string
  restaurantName: string
  address: string
  phone: string
  sgstRate?: number
  cgstRate?: number
  status: 'Active' | 'Voided'
  tableNumber?: string
  voidReason?: string
  voidedAt?: string
}

export interface Order {
  orderId: string
  tableNumber: string
  customerName: string
  customerPhone: string
  paymentMethod: string
  discount: number
  items: BillLineItem[]
  updatedAt: string
}

export interface Reports {
  totalSales: number
  billCount: number
  gstCollected: number
  byPaymentMethod: Record<string, number>
  byItem: { name: string; qty: number; amount: number }[]
}

export const api = {
  login: (idToken: string) => {
    localStorage.setItem('idToken', idToken)
    return call<Staff>('login')
  },
  getDishes: (activeOnly = false) => call<Dish[]>('getDishes', { activeOnly: String(activeOnly) }),
  saveDish: (dish: Partial<Dish>) => call<{ id: string }>('saveDish', { dish: JSON.stringify(dish) }),
  getSettings: () => call<Settings>('getSettings'),
  saveSettings: (settings: Partial<Settings>) => call<Settings>('saveSettings', { settings: JSON.stringify(settings) }),
  createBill: (payload: {
    customerName: string
    customerPhone: string
    items: { dishId: string; name: string; category: string; price: number; qty: number }[]
    discount: number
    paymentMethod: string
  }) =>
    call<Bill>('createBill', {
      customerName: payload.customerName,
      customerPhone: payload.customerPhone,
      items: JSON.stringify(payload.items),
      discount: String(payload.discount),
      paymentMethod: payload.paymentMethod,
    }),
  getBills: (search = '', dateFrom = '', dateTo = '', includeVoided = false) =>
    call<Bill[]>('getBills', { search, dateFrom, dateTo, includeVoided: String(includeVoided) }),
  getReports: (dateFrom: string, dateTo: string) => call<Reports>('getReports', { dateFrom, dateTo }),
  voidBill: (billNo: number, reason: string) =>
    call<{ billNo: string; status: string; voidReason: string; voidedAt: string }>('voidBill', {
      billNo: String(billNo),
      reason,
    }),
  getOpenOrders: () => call<Order[]>('getOpenOrders'),
  getOrder: (idOrTable: { orderId?: string; tableNumber?: string }) =>
    call<Order | null>('getOrder', { orderId: idOrTable.orderId ?? '', tableNumber: idOrTable.tableNumber ?? '' }),
  saveOrder: (payload: {
    orderId?: string
    tableNumber: string
    customerName: string
    customerPhone: string
    paymentMethod: string
    discount: number
    items: { dishId: string; name: string; category: string; price: number; qty: number }[]
  }) =>
    call<{ orderId: string }>('saveOrder', {
      orderId: payload.orderId ?? '',
      tableNumber: payload.tableNumber,
      customerName: payload.customerName,
      customerPhone: payload.customerPhone,
      paymentMethod: payload.paymentMethod,
      discount: String(payload.discount),
      items: JSON.stringify(payload.items),
    }),
  cancelOrder: (orderId: string) => call<{ ok: boolean }>('cancelOrder', { orderId }),
  finalizeOrder: (orderId: string) => call<Bill>('finalizeOrder', { orderId }),
}
