// Accent palettes and background tones, as RGB channels for the CSS
// variables in index.css. The first of each is what index.css ships with
// (Sand on Midnight); the rest are alternatives the dev picker previews.
export interface Palette {
  id: string
  name: string
  note: string
  // ink: text colour on accent-filled buttons (white, or near-black for
  // pale accents where white would be hard to read).
  channels: { 300: string; 400: string; 500: string; 600: string; glow: string; ink: string }
}

const WHITE = '255 255 255'
const DARK = '12 15 22'

export const PALETTES: Palette[] = [
  // Default (what index.css ships with)
  { id: 'sand', name: 'Sand', note: 'Warm beige, almost neutral', channels: { 300: '236 224 200', 400: '214 194 156', 500: '188 166 124', 600: '156 134 96', glow: '240 226 194', ink: DARK } },
  // Bold
  { id: 'orange', name: 'Ember', note: 'The original orange to amber', channels: { 300: '253 186 116', 400: '251 146 60', 500: '249 115 22', 600: '234 88 12', glow: '251 191 36', ink: WHITE } },
  { id: 'teal', name: 'Lagoon', note: 'Calm teal to aqua', channels: { 300: '153 246 228', 400: '45 212 191', 500: '20 184 166', 600: '13 148 136', glow: '103 232 249', ink: WHITE } },
  { id: 'indigo', name: 'Nebula', note: 'Soft indigo to violet', channels: { 300: '199 210 254', 400: '129 140 248', 500: '99 102 241', 600: '79 70 229', glow: '192 132 252', ink: WHITE } },
  { id: 'sky', name: 'Glacier', note: 'Cool sky blue to ice', channels: { 300: '186 230 253', 400: '56 189 248', 500: '14 165 233', 600: '2 132 199', glow: '165 243 252', ink: WHITE } },
  { id: 'rose', name: 'Dusk', note: 'Dusty rose to lilac', channels: { 300: '254 205 211', 400: '244 143 177', 500: '219 112 147', 600: '190 84 124', glow: '216 180 254', ink: WHITE } },
  // Subtle
  { id: 'copper', name: 'Copper', note: 'Toned-down orange, warm but quiet', channels: { 300: '240 200 170', 400: '214 152 112', 500: '190 122 84', 600: '160 98 64', glow: '226 186 140', ink: WHITE } },
  { id: 'ocean', name: 'Deep Sea', note: 'Muted blue-teal', channels: { 300: '170 218 232', 400: '96 170 196', 500: '62 140 170', 600: '42 112 142', glow: '130 210 210', ink: WHITE } },
  { id: 'mist', name: 'Mist', note: 'Soft periwinkle', channels: { 300: '210 216 250', 400: '160 172 236', 500: '124 138 214', 600: '96 108 186', glow: '196 188 246', ink: WHITE } },
  { id: 'plum', name: 'Plum', note: 'Muted purple', channels: { 300: '226 204 238', 400: '186 146 214', 500: '154 112 190', 600: '124 86 160', glow: '226 170 214', ink: WHITE } },
  { id: 'sage', name: 'Sage', note: 'Grey-green, very calm', channels: { 300: '206 224 208', 400: '156 190 164', 500: '118 158 132', 600: '88 128 104', glow: '196 226 196', ink: DARK } },
  { id: 'slate', name: 'Graphite', note: 'Steel grey-blue, the most understated', channels: { 300: '203 213 225', 400: '160 174 194', 500: '118 134 156', 600: '86 100 122', glow: '190 204 224', ink: DARK } },
  { id: 'pearl', name: 'Pearl', note: 'Monochrome silver-white', channels: { 300: '241 245 249', 400: '226 232 240', 500: '196 206 220', 600: '160 172 190', glow: '255 255 255', ink: DARK } },
]

export interface Background {
  id: string
  name: string
  note: string
  channels: { 950: string; 900: string; 850: string; 800: string; 700: string }
}

export const BACKGROUNDS: Background[] = [
  { id: 'midnight', name: 'Midnight', note: 'Navy-black (current)', channels: { 950: '7 10 18', 900: '11 15 26', 850: '16 21 31', 800: '21 27 39', 700: '30 37 51' } },
  { id: 'charcoal', name: 'Charcoal', note: 'Neutral grey-black', channels: { 950: '10 10 11', 900: '16 16 18', 850: '22 22 25', 800: '28 28 32', 700: '40 40 46' } },
  { id: 'ocean', name: 'Ocean', note: 'Deep blue', channels: { 950: '4 12 22', 900: '8 19 33', 850: '12 26 42', 800: '17 33 52', 700: '26 46 68' } },
]

function set(name: string, value: string) {
  document.documentElement.style.setProperty(name, value)
}

export function applyPalette(p: Palette) {
  set('--accent-300', p.channels[300])
  set('--accent-400', p.channels[400])
  set('--accent-500', p.channels[500])
  set('--accent-600', p.channels[600])
  set('--accent-glow', p.channels.glow)
  set('--accent-ink', p.channels.ink)
}

export function applyBackground(b: Background) {
  set('--ink-950', b.channels[950])
  set('--ink-900', b.channels[900])
  set('--ink-850', b.channels[850])
  set('--ink-800', b.channels[800])
  set('--ink-700', b.channels[700])
}

export function applyGlow(strength: number) {
  set('--glow-k', String(strength))
}
