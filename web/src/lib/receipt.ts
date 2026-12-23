import jsPDF from 'jspdf'
import type { Bill } from '../api/api'
import { formatCurrency, formatDateOnly, formatTimeOnly, toWhatsAppNumber } from './format'
import { NOTO_SANS_REGULAR_BASE64, NOTO_SANS_BOLD_BASE64 } from './receiptFont'
import { CATEGORY_OPTIONS } from './categories'

// jsPDF's built-in fonts (Helvetica etc.) don't include the ₹ glyph, so
// doc.text() rendered it as a broken box. Noto Sans does have it -- it's
// registered per-document here (jsPDF fonts live on the document instance,
// not globally) and used everywhere instead of Helvetica so the real ₹
// symbol prints correctly, matching what the on-screen app already shows.
function registerReceiptFont(doc: jsPDF) {
  doc.addFileToVFS('NotoSans-Regular.ttf', NOTO_SANS_REGULAR_BASE64)
  doc.addFont('NotoSans-Regular.ttf', 'NotoSans', 'normal')
  doc.addFileToVFS('NotoSans-Bold.ttf', NOTO_SANS_BOLD_BASE64)
  doc.addFont('NotoSans-Bold.ttf', 'NotoSans', 'bold')
}

// The bundled Noto Sans is a subset: basic Latin plus ₹. A character it
// lacks doesn't just go missing -- jsPDF drops the rest of that text run
// with it (e.g. "2 × ₹280" printed as "2"). Typed fields (names, address)
// commonly pick up a few such characters from phone keyboards, so those
// are mapped to plain equivalents before drawing.
const PLAIN: Record<string, string> = {
  '×': 'x', '–': '-', '—': '-', '−': '-', '·': '|', '•': '|',
  '‘': "'", '’': "'", '“': '"', '”': '"', '…': '...',
  '\u00a0': ' ', // no-break space
  '\u202f': ' ', // narrow no-break space (some locales put it before "pm")
}
function plain(value: unknown): string {
  return String(value ?? '').replace(/[×–—−·•‘’“”…\u00a0\u202f]/g, (c) => PLAIN[c] ?? c)
}

// Groups by category, sorted by CATEGORY_OPTIONS' fixed order (matching
// Menu and Billing) rather than the order items happened to be added to the
// cart -- any category not in that list (e.g. leftover free-text from
// before the dropdown existed) sorts after the known ones instead of being
// dropped. Items within a category keep the order they were added.
function groupByCategory(items: Bill['items']): { category: string; items: Bill['items'] }[] {
  const order: string[] = []
  const groups = new Map<string, Bill['items']>()
  items.forEach((item) => {
    const key = item.category || 'Other'
    if (!groups.has(key)) {
      groups.set(key, [])
      order.push(key)
    }
    groups.get(key)!.push(item)
  })
  order.sort((a, b) => {
    const ai = CATEGORY_OPTIONS.indexOf(a)
    const bi = CATEGORY_OPTIONS.indexOf(b)
    return (ai === -1 ? CATEGORY_OPTIONS.length : ai) - (bi === -1 ? CATEGORY_OPTIONS.length : bi)
  })
  return order.map((category) => ({ category, items: groups.get(category)! }))
}

// ---- Receipt layout ("C · Receipt") ----
// An 80 mm slip (the standard thermal-printer width, so it also prints
// cleanly): monogram, centred name, label/value details, items grouped by
// category with "qty x rate" under each, the GST breakdown, and the total
// in a tinted box. Colours are the app's sand accent, kept light so the
// slip still reads in black-and-white print.

type RGB = [number, number, number]
const INK: RGB = [17, 20, 28]
const TEXT: RGB = [55, 60, 72]
const MUTED: RGB = [120, 126, 138]
const RULE: RGB = [168, 172, 182]
const SAND: RGB = [156, 134, 96]
const SAND_DEEP: RGB = [120, 100, 66]
const SAND_LIGHT: RGB = [214, 194, 156]
const SAND_TINT: RGB = [246, 241, 232]

const PAGE_WIDTH = 228 // pt, = 80 mm
const MARGIN = 16

interface TextOpts {
  size: number
  bold?: boolean
  color?: RGB
  align?: 'left' | 'center' | 'right'
  space?: number
}

function drawText(doc: jsPDF, text: string | string[], x: number, y: number, o: TextOpts) {
  doc.setFont('NotoSans', o.bold ? 'bold' : 'normal')
  doc.setFontSize(o.size)
  doc.setTextColor(...(o.color ?? TEXT))
  doc.setCharSpace(o.space ?? 0)
  doc.text(text, x, y, { align: o.align ?? 'left' })
  doc.setCharSpace(0)
}

// Wraps text to maxWidth at the given size and returns its lines, so the
// caller can advance by however many lines it actually took (a long dish
// name or address used to overlap the next row).
function wrap(doc: jsPDF, text: string, maxWidth: number, o: TextOpts): string[] {
  doc.setFont('NotoSans', o.bold ? 'bold' : 'normal')
  doc.setFontSize(o.size)
  return doc.splitTextToSize(plain(text), maxWidth) as string[]
}

function dashedRule(doc: jsPDF, y: number, width: number) {
  doc.setDrawColor(...RULE)
  doc.setLineWidth(0.6)
  doc.setLineDashPattern([2, 2], 0)
  doc.line(MARGIN, y, width - MARGIN, y)
  doc.setLineDashPattern([], 0)
}

// Draws the whole receipt onto doc and returns the height it used.
function drawReceipt(doc: jsPDF, bill: Bill): number {
  const W = PAGE_WIDTH
  const inner = W - MARGIN * 2
  const money = (n: number) => formatCurrency(Number(n) || 0)
  const name = plain(bill.restaurantName || 'Restaurant')
  let y = 30

  // Monogram + name + contact
  doc.setFillColor(...INK)
  doc.circle(W / 2, y, 11, 'F')
  drawText(doc, name.trim().charAt(0).toUpperCase() || 'R', W / 2, y + 4, { size: 11, bold: true, color: SAND_LIGHT, align: 'center' })
  y += 28
  const nameOpts: TextOpts = { size: 11.5, bold: true, color: INK, align: 'center', space: 1 }
  const nameLines = wrap(doc, name.toUpperCase(), inner, nameOpts)
  drawText(doc, nameLines, W / 2, y, nameOpts)
  y += 12 * nameLines.length
  const contactOpts: TextOpts = { size: 6.8, color: MUTED, align: 'center' }
  if (bill.address) {
    const lines = wrap(doc, bill.address, inner, contactOpts)
    drawText(doc, lines, W / 2, y, contactOpts)
    y += 9 * lines.length
  }
  if (bill.phone) {
    drawText(doc, `+91 ${plain(bill.phone)}`, W / 2, y, contactOpts)
    y += 9
  }

  // Bill details
  y += 10
  dashedRule(doc, y, W)
  y += 14
  const detail = (label: string, value: string) => {
    drawText(doc, label, MARGIN, y, { size: 7, color: MUTED })
    drawText(doc, value, W - MARGIN, y, { size: 7, bold: true, color: INK, align: 'right' })
    y += 11
  }
  detail('Bill no.', `#${bill.billNo}`)
  detail('Date', plain(`${formatDateOnly(bill.dateTime)}, ${formatTimeOnly(bill.dateTime)}`))
  if (bill.tableNumber) detail('Table', plain(bill.tableNumber))
  if (bill.customerName) detail('Customer', plain(bill.customerName))
  y += 3
  dashedRule(doc, y, W)
  y += 16

  // Items, by category
  const itemOpts: TextOpts = { size: 7.8, color: INK }
  groupByCategory(bill.items).forEach(({ category, items }) => {
    drawText(doc, plain(category).toUpperCase(), W / 2, y, { size: 5.8, bold: true, color: SAND, align: 'center', space: 1 })
    y += 12
    items.forEach((item) => {
      const lines = wrap(doc, item.name, inner - 56, itemOpts)
      drawText(doc, lines, MARGIN, y, itemOpts)
      drawText(doc, money(item.lineTotal), W - MARGIN, y, { ...itemOpts, align: 'right' })
      y += 9.5 * lines.length
      drawText(doc, `${item.qty} x ${money(item.price)}`, MARGIN, y, { size: 6.3, color: MUTED })
      y += 13
    })
  })

  // Subtotal, discount, GST
  dashedRule(doc, y, W)
  y += 14
  const line = (label: string, value: string) => {
    drawText(doc, label, MARGIN, y, { size: 7, color: MUTED })
    drawText(doc, value, W - MARGIN, y, { size: 7, color: TEXT, align: 'right' })
    y += 11
  }
  line('Subtotal', money(bill.subtotal))
  if (bill.discount > 0) line('Discount', `- ${money(bill.discount)}`)
  line(bill.cgstRate !== undefined ? `CGST ${bill.cgstRate}%` : 'CGST', money(bill.cgst))
  line(bill.sgstRate !== undefined ? `SGST ${bill.sgstRate}%` : 'SGST', money(bill.sgst))

  // Total
  y += 6
  doc.setFillColor(...SAND_TINT)
  doc.roundedRect(MARGIN, y, inner, 50, 6, 6, 'F')
  drawText(doc, 'TOTAL', W / 2, y + 15, { size: 6, bold: true, color: SAND_DEEP, align: 'center', space: 1.6 })
  drawText(doc, money(bill.total), W / 2, y + 36, { size: 18, bold: true, color: INK, align: 'center' })
  y += 66
  drawText(doc, `Paid via ${plain(bill.paymentMethod)}`, W / 2, y, { size: 7, color: MUTED, align: 'center' })
  y += 18
  dashedRule(doc, y, W)
  y += 16
  drawText(doc, 'THANK YOU  |  VISIT AGAIN', W / 2, y, { size: 7, bold: true, color: INK, align: 'center', space: 1.2 })
  return y + 24
}

export function buildReceiptPdf(bill: Bill): jsPDF {
  // Drawn twice: once on a tall scratch page to measure the height, then
  // on a page cut to exactly fit, however many items the bill has.
  const probe = new jsPDF({ unit: 'pt', format: [PAGE_WIDTH, 5000] })
  registerReceiptFont(probe)
  const height = drawReceipt(probe, bill)

  const doc = new jsPDF({ unit: 'pt', format: [PAGE_WIDTH, Math.ceil(height)] })
  registerReceiptFont(doc)
  drawReceipt(doc, bill)
  return doc
}

export function receiptFileName(bill: Bill): string {
  return `Bill-${bill.billNo}.pdf`
}

export function whatsAppMessage(bill: Bill): string {
  return `Hi ${bill.customerName || ''}, here's your bill #${bill.billNo} from ${bill.restaurantName} for ${formatCurrency(bill.total)}. Thank you!`
}

// Neither the Web Share API nor a wa.me link can both target a specific
// contact AND attach a file -- that combination only exists behind
// WhatsApp's paid Business API. So instead of the OS share sheet (which
// hands off to WhatsApp's own contact picker, losing the number the
// customer typed in), the flow is two explicit, separately-tapped steps:
// download the PDF, then open the customer's exact chat via wa.me for
// staff to attach it manually. Chaining these automatically doesn't work
// on iOS -- opening a new tab steals focus immediately, and there's no
// JS event for "the user finished the save prompt" to wait for -- so the
// second step only happens on its own explicit tap.
// Tracks the WhatsApp tab this app itself opened, so a repeat tap (e.g.
// switching to a different bill) can close the previous one first instead
// of letting them pile up. Only ever refers to a tab this code opened --
// 'noopener' isn't used here specifically so this reference is available.
let lastWhatsAppTab: Window | null = null

export function openWhatsAppChat(bill: Bill) {
  if (lastWhatsAppTab && !lastWhatsAppTab.closed) {
    lastWhatsAppTab.close()
  }
  const phone = toWhatsAppNumber(bill.customerPhone)
  const url = `https://wa.me/${phone}?text=${encodeURIComponent(whatsAppMessage(bill))}`
  lastWhatsAppTab = window.open(url, '_blank')
}

export function downloadBillPdf(bill: Bill) {
  const doc = buildReceiptPdf(bill)
  doc.save(receiptFileName(bill))
}
