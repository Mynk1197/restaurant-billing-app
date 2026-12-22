import { useEffect, useState } from 'react'
import { BACKGROUNDS, PALETTES, applyBackground, applyGlow, applyPalette } from '../lib/palettes'

// Local development only (main.tsx loads it behind import.meta.env.DEV, so
// it's not in the production build): a floating panel to tune the accent
// colour, glow strength and background tone on the real screens. Choices
// are remembered per browser.
const KEY = 'dev-theme'

interface Choice {
  palette: string
  background: string
  glow: number // 0..1
}

function load(): Choice {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || '{}')
    return { palette: saved.palette || PALETTES[0].id, background: saved.background || BACKGROUNDS[0].id, glow: saved.glow ?? 1 }
  } catch {
    return { palette: PALETTES[0].id, background: BACKGROUNDS[0].id, glow: 1 }
  }
}

export default function DevPalettePicker() {
  const [choice, setChoice] = useState<Choice>(load)
  const [open, setOpen] = useState(false)

  const palette = PALETTES.find((x) => x.id === choice.palette) ?? PALETTES[0]
  const background = BACKGROUNDS.find((x) => x.id === choice.background) ?? BACKGROUNDS[0]

  useEffect(() => {
    applyPalette(palette)
    applyBackground(background)
    applyGlow(choice.glow)
    localStorage.setItem(KEY, JSON.stringify(choice))
  }, [choice, palette, background])

  const summary = `${palette.name} · glow ${Math.round(choice.glow * 100)}% · ${background.name}`

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        title={`Theme preview: ${summary}`}
        aria-label="Open theme preview"
        className="fixed right-2 top-1/2 z-[100] h-10 w-10 -translate-y-1/2 rounded-full border-2 border-white/80 shadow-xl"
        style={{ background: `linear-gradient(135deg, rgb(${palette.channels[600]}), rgb(${palette.channels.glow}))` }}
      />
    )
  }

  return (
    <div className="fixed inset-x-0 top-2 z-[100] mx-auto w-[min(26rem,calc(100%-1rem))]">
      <div className="card bg-ink-850/95 p-4 shadow-2xl">
        <div className="mb-3 flex items-center justify-between">
          <p className="eyebrow">Theme preview</p>
          <button onClick={() => setOpen(false)} className="text-xs font-semibold text-slate-400">
            Done
          </button>
        </div>

        <p className="mb-2 text-[11px] font-semibold text-slate-500">ACCENT</p>
        <div className="grid grid-cols-7 gap-2">
          {PALETTES.map((p) => (
            <button
              key={p.id}
              onClick={() => setChoice({ ...choice, palette: p.id })}
              title={`${p.name} — ${p.note}`}
              aria-label={`Use ${p.name} accent`}
              className={`aspect-square rounded-full border-2 transition ${choice.palette === p.id ? 'scale-110 border-white' : 'border-transparent'}`}
              style={{ background: `linear-gradient(135deg, rgb(${p.channels[600]}), rgb(${p.channels.glow}))` }}
            />
          ))}
        </div>
        <p className="mt-2 text-xs text-slate-300">
          <span className="font-semibold text-white">{palette.name}</span> — {palette.note}
        </p>

        <div className="mt-4 flex items-center justify-between">
          <p className="text-[11px] font-semibold text-slate-500">GLOW</p>
          <p className="num text-xs text-slate-300">{Math.round(choice.glow * 100)}%</p>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          step={5}
          value={Math.round(choice.glow * 100)}
          onChange={(e) => setChoice({ ...choice, glow: Number(e.target.value) / 100 })}
          className="mt-1 w-full accent-brand-500"
          aria-label="Glow strength"
        />

        <p className="mt-4 mb-2 text-[11px] font-semibold text-slate-500">BACKGROUND</p>
        <div className="grid grid-cols-3 gap-2">
          {BACKGROUNDS.map((b) => (
            <button
              key={b.id}
              onClick={() => setChoice({ ...choice, background: b.id })}
              className={`chip h-auto flex-col justify-center gap-1 rounded-xl py-2 ${choice.background === b.id ? 'chip-active' : ''}`}
            >
              <span className="h-4 w-full rounded" style={{ background: `rgb(${b.channels[950]})`, border: `1px solid rgb(${b.channels[700]})` }} />
              {b.name}
            </button>
          ))}
        </div>

        <p className="mt-4 rounded-lg border border-white/5 bg-ink-950/60 px-3 py-2 text-center text-[11px] text-slate-400">
          Tell Claude: <span className="font-semibold text-slate-200">“{summary}”</span>
        </p>
      </div>
    </div>
  )
}
