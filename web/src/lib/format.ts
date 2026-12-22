export function formatCurrency(n: number): string {
  return `₹${n.toFixed(2)}`
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
}

export function formatDateOnly(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}

export function formatTimeOnly(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })
}

export function digitsOnly(phone: string | number): string {
  return String(phone).replace(/\D/g, '')
}

// wa.me requires the full international number -- a bare 10-digit local
// number (what every phone field in this app collects) opens a chat that
// WhatsApp can't resolve ("the link couldn't be opened"). This app is
// India-only, so the 91 country code is always safe to add here rather
// than asking staff to type it every time.
export function toWhatsAppNumber(phone: string | number): string {
  const digits = digitsOnly(phone)
  return digits.length === 10 ? `91${digits}` : digits
}

// Today's date (yyyy-MM-dd) on this device's calendar -- the restaurant's
// own (IST) day, matching how the backend files bills. new
// Date().toISOString() would give the UTC date, which is still yesterday
// until 05:30 IST.
export function todayStr(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

export function errorMessage(err: unknown, fallback: string): string {
  return err instanceof Error && err.message ? err.message : fallback
}

// yyyy-MM-dd shifted by n days, on the local calendar.
export function addDays(dateStr: string, n: number): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(y, m - 1, d + n)
  const pad = (v: number) => String(v).padStart(2, '0')
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`
}

export function formatTimeShort(iso: string): string {
  return new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true })
}
