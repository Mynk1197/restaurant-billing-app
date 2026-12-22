const APPS_SCRIPT_URL = import.meta.env.VITE_APPS_SCRIPT_URL as string

// What every call authenticates with: the backend's own 30-day session
// token, which login hands back in exchange for the Google sign-in token.
// (Google's own token lasts only ~1 hour, which used to sign staff out
// every hour.) Stored under the same key the Google token used to be, so a
// device still signed in from before keeps working until that token
// expires, then signs in once more and gets a session token.
const TOKEN_KEY = 'idToken'

function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

export function clearSession() {
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem('staff')
}

export class ServerUnreachableError extends Error {
  constructor() {
    super(navigator.onLine ? "Couldn't reach the billing server. Please try again in a moment." : "You're offline.")
    this.name = 'ServerUnreachableError'
  }
}

// The errors the backend returns when the token is no good any more (a
// session past its 30 days, an old Google token past its hour) or the
// account was removed from the Staff sheet mid-session. Distinct from
// business errors, which should surface as-is.
export function isAuthError(message: string): boolean {
  return (
    message.includes('Invalid Google token') ||
    message.includes('Missing idToken') ||
    message.includes('Not authorized') ||
    message.includes('Email not verified') ||
    message.includes('Session expired') ||
    message.includes('Invalid session')
  )
}

function forceReauth() {
  clearSession()
  window.location.reload()
}

async function call<T>(action: string, params: Record<string, string> = {}, idToken = getToken()): Promise<T> {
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

export type CartItem = { dishId: string; name: string; category: string; price: number; qty: number }

// A table's order exactly as it stands on screen -- what autosave stores
// and what finalizing bills.
export interface OrderPayload {
  orderId?: string
  tableNumber: string
  customerName: string
  customerPhone: string
  paymentMethod: string
  discount: number
  items: CartItem[]
}

function orderParams(payload: OrderPayload): Record<string, string> {
  return {
    orderId: payload.orderId ?? '',
    tableNumber: payload.tableNumber,
    customerName: payload.customerName,
    customerPhone: payload.customerPhone,
    paymentMethod: payload.paymentMethod,
    discount: String(payload.discount),
    items: JSON.stringify(payload.items),
  }
}

export const api = {
  // Signs in with the Google token, then keeps the session token the
  // backend returns for every later call.
  login: async (googleIdToken: string) => {
    const result = await call<Staff & { sessionToken?: string }>('login', {}, googleIdToken)
    localStorage.setItem(TOKEN_KEY, result.sessionToken ?? googleIdToken)
    return { name: result.name, email: result.email }
  },
  getDishes: (activeOnly = false) => call<Dish[]>('getDishes', { activeOnly: String(activeOnly) }),
  // Billing and table screens need both; one request instead of two.
  getMenuAndSettings: () => call<{ dishes: Dish[]; settings: Settings }>('getMenuAndSettings'),
  saveDish: (dish: Partial<Dish>) => call<{ id: string; dish: Dish }>('saveDish', { dish: JSON.stringify(dish) }),
  getSettings: () => call<Settings>('getSettings'),
  // NextBillNumber is never sent: the backend owns the bill counter.
  saveSettings: (settings: Partial<Omit<Settings, 'NextBillNumber'>>) =>
    call<Settings>('saveSettings', { settings: JSON.stringify(settings) }),
  createBill: (payload: {
    customerName: string
    customerPhone: string
    items: CartItem[]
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
  getBills: (dateFrom: string, dateTo: string, includeVoided = false) =>
    call<Bill[]>('getBills', { dateFrom, dateTo, includeVoided: String(includeVoided) }),
  getBill: (billNo: string) => call<Bill | null>('getBill', { billNo }),
  getReports: (dateFrom: string, dateTo: string) => call<Reports>('getReports', { dateFrom, dateTo }),
  voidBill: (billNo: number, reason: string) =>
    call<{ billNo: string; status: string; voidReason: string; voidedAt: string }>('voidBill', {
      billNo: String(billNo),
      reason,
    }),
  // The Tables grid: table count and every open order, in one request.
  getTables: () => call<{ tableCount: number; orders: Order[] }>('getTables'),
  getOrder: (idOrTable: { orderId?: string; tableNumber?: string }) =>
    call<Order | null>('getOrder', { orderId: idOrTable.orderId ?? '', tableNumber: idOrTable.tableNumber ?? '' }),
  saveOrder: (payload: OrderPayload) => call<{ orderId: string }>('saveOrder', orderParams(payload)),
  cancelOrder: (orderId: string) => call<{ ok: boolean }>('cancelOrder', { orderId }),
  // Bills the order as shown on screen and frees the table, in one request
  // -- no separate "save latest edits" first.
  finalizeOrder: (payload: OrderPayload) => call<Bill>('finalizeOrder', orderParams(payload)),
}
