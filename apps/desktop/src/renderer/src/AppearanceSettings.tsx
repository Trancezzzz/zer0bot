import { useEffect, useState } from 'react';
import { Check, Monitor, Moon, RotateCcw, Sun } from 'lucide-react';
import { DEFAULT_APPEARANCE, THEME_PRESETS, type Appearance, type ThemePreset, type ThemeSetting } from '@zer0bot/core';
import { api } from './api';
import { setAppearance, useAppearance } from './appearance';

const PRESET_LABEL: Record<ThemePreset, { name: string; hint: string }> = {
  graphite: { name: 'Graphite', hint: 'Soft neutral greys (default)' },
  obsidian: { name: 'Obsidian', hint: 'Deep greys, violet accent' },
  zer0: { name: 'zer0 Classic', hint: 'Near-black, electric cyan' },
  nord: { name: 'Nord', hint: 'Cool arctic blues' },
  midnight: { name: 'Midnight', hint: 'Blue-black, GitHub-like' },
};
const ACCENTS = ['#33D6EA', '#8A7CF7', '#58A6FF', '#34D399', '#FBBF24', '#FB7185', '#F97316', '#E879F9'];
const SCALES = [0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.5];

export function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string; Icon?: typeof Sun }[]; onChange: (v: T) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="inline-flex rounded-full border border-border bg-surface-2/60 p-0.5">
      {options.map(({ value: v, label: l, Icon }) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={value === v}
          onClick={() => onChange(v)}
          className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-sm transition-all duration-200 ${value === v ? 'bg-surface text-fg shadow-sm' : 'text-muted hover:text-fg'}`}
        >
          {Icon && <Icon size={13} aria-hidden="true" />}
          {l}
        </button>
      ))}
    </div>
  );
}

function Row({ title, hint, children }: { title: string; hint?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-sm">{title}</p>
        {hint && <p className="text-xs text-muted">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

/** A miniature of the app drawn with the preset's real tokens. */
function PresetCard({ preset, selected, onPick }: { preset: ThemePreset; selected: boolean; onPick: () => void }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onPick}
      className={`group flex flex-col gap-2 rounded-2xl border p-2 text-left transition-all duration-200 ${selected ? 'border-accent shadow-[0_0_0_3px_color-mix(in_oklab,var(--z-accent)_18%,transparent)]' : 'border-border hover:border-muted'}`}
    >
      <div data-preset={preset} className="flex h-20 overflow-hidden rounded-xl border border-border bg-surface" aria-hidden="true">
        <div className="flex w-1/3 flex-col gap-1.5 bg-bg p-2">
          <span className="h-3 w-3 rounded-full border-2 border-accent" />
          <span className="h-1.5 w-full rounded bg-surface-2" />
          <span className="h-1.5 w-2/3 rounded bg-surface-2" />
        </div>
        <div className="flex flex-1 flex-col justify-end gap-1.5 p-2">
          <span className="ml-auto h-2.5 w-2/3 rounded-full bg-fg/80" />
          <span className="h-2.5 w-4/5 rounded-full bg-surface-2" />
          <span className="flex items-center justify-between rounded-full border border-border px-1.5 py-1">
            <span className="h-1 w-1/2 rounded bg-muted/40" />
            <span className="h-2.5 w-2.5 rounded-full bg-accent" />
          </span>
        </div>
      </div>
      <span className="flex items-center gap-1.5 px-1 text-sm font-medium">
        {selected && <Check size={13} className="text-accent" aria-hidden="true" />}
        {PRESET_LABEL[preset].name}
      </span>
      <span className="-mt-1.5 px-1 text-xs text-muted">{PRESET_LABEL[preset].hint}</span>
    </button>
  );
}

export function AppearanceSettings() {
  const a = useAppearance();
  const [mode, setMode] = useState<ThemeSetting>('system');
  useEffect(() => {
    void api.invoke('settings:get', { key: 'theme' }).then((v) => setMode((v as ThemeSetting | null) ?? 'system'));
  }, []);
  const set = (patch: Partial<Appearance>) => void setAppearance(patch);

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-3">
        <Row title="Mode" hint="Follow your system, or pin light or dark.">
          <Segmented
            label="Mode"
            value={mode}
            onChange={(v) => {
              setMode(v);
              void api.invoke('settings:set', { key: 'theme', value: v });
            }}
            options={[
              { value: 'system', label: 'System', Icon: Monitor },
              { value: 'dark', label: 'Dark', Icon: Moon },
              { value: 'light', label: 'Light', Icon: Sun },
            ]}
          />
        </Row>
        <div role="radiogroup" aria-label="Theme" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {THEME_PRESETS.map((p) => (
            <PresetCard key={p} preset={p} selected={a.preset === p} onPick={() => set({ preset: p })} />
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <Row title="Accent colour" hint="Used sparingly: buttons, focus rings, highlights. Adjusted automatically for readable contrast." />
        <div role="radiogroup" aria-label="Accent colour" className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            role="radio"
            aria-checked={a.accent === null}
            onClick={() => set({ accent: null })}
            className={`rounded-full border px-3 py-1 text-xs ${a.accent === null ? 'border-accent text-accent' : 'border-border text-muted hover:text-fg'}`}
          >
            Theme default
          </button>
          {ACCENTS.map((c) => (
            <button
              key={c}
              type="button"
              role="radio"
              aria-checked={a.accent?.toLowerCase() === c.toLowerCase()}
              aria-label={`Accent ${c}`}
              onClick={() => set({ accent: c })}
              className={`h-7 w-7 rounded-full transition-transform duration-150 hover:scale-110 ${a.accent?.toLowerCase() === c.toLowerCase() ? 'ring-2 ring-fg ring-offset-2 ring-offset-surface' : ''}`}
              style={{ background: c }}
            />
          ))}
          <label className="flex items-center gap-2 text-xs text-muted">
            <input type="color" value={a.accent ?? '#33d6ea'} onChange={(e) => set({ accent: e.target.value })} className="h-7 w-9 cursor-pointer rounded-md border border-border bg-transparent" />
            Custom
          </label>
        </div>
      </section>

      <section className="flex flex-col gap-4">
        <Row title="Text size" hint={`${a.fontSize}px message text`}>
          <input type="range" min={12} max={20} value={a.fontSize} onChange={(e) => set({ fontSize: Number(e.target.value) })} aria-label="Text size" className="w-48 accent-[var(--z-accent)]" />
        </Row>
        <Row title="App scale" hint={`${Math.round(a.scale * 100)}% · Ctrl+= and Ctrl+- also work`}>
          <input
            type="range"
            min={0}
            max={SCALES.length - 1}
            step={1}
            value={Math.max(0, SCALES.findIndex((s) => s >= a.scale - 0.001))}
            onChange={(e) => set({ scale: SCALES[Number(e.target.value)]! })}
            aria-label="App scale"
            aria-valuetext={`${Math.round(a.scale * 100)}%`}
            className="w-48 accent-[var(--z-accent)]"
          />
        </Row>
        <Row title="Density" hint="Compact fits more on screen.">
          <Segmented label="Density" value={a.density} onChange={(v) => set({ density: v })} options={[{ value: 'comfortable', label: 'Comfortable' }, { value: 'compact', label: 'Compact' }]} />
        </Row>
        <Row title="Sidebar width" hint={`${a.sidebarWidth}px · or drag its edge`}>
          <input type="range" min={220} max={480} step={4} value={a.sidebarWidth} onChange={(e) => set({ sidebarWidth: Number(e.target.value) })} aria-label="Sidebar width" className="w-48 accent-[var(--z-accent)]" />
        </Row>
      </section>

      <section className="flex flex-col gap-4">
        <h3 className="text-sm font-semibold">Chat</h3>
        <Row title="Message width" hint="How wide the conversation column gets on large windows.">
          <Segmented
            label="Message width"
            value={a.chatWidth}
            onChange={(v) => set({ chatWidth: v })}
            options={[
              { value: 'narrow', label: 'Narrow' },
              { value: 'default', label: 'Default' },
              { value: 'wide', label: 'Wide' },
              { value: 'full', label: 'Full' },
            ]}
          />
        </Row>
        <Row title="Message style" hint="Plain reads like a document, without bubble backgrounds.">
          <Segmented label="Message style" value={a.messageStyle} onChange={(v) => set({ messageStyle: v })} options={[{ value: 'bubbles', label: 'Bubbles' }, { value: 'plain', label: 'Plain' }]} />
        </Row>
        <Row title="Send with" hint={a.sendKey === 'enter' ? 'Shift+Enter adds a new line.' : 'Enter adds a new line.'}>
          <Segmented label="Send with" value={a.sendKey} onChange={(v) => set({ sendKey: v })} options={[{ value: 'enter', label: 'Enter' }, { value: 'mod-enter', label: 'Ctrl/⌘+Enter' }]} />
        </Row>
        <Row title="Message details" hint="Model, tokens, time and cost under each reply.">
          <Segmented label="Message details" value={a.messageDetails ? 'on' : 'off'} onChange={(v) => set({ messageDetails: v === 'on' })} options={[{ value: 'on', label: 'Show' }, { value: 'off', label: 'Hide' }]} />
        </Row>
        <Row title="Long code lines" hint="Wrap them, or scroll sideways to keep the layout.">
          <Segmented label="Long code lines" value={a.codeWrap ? 'on' : 'off'} onChange={(v) => set({ codeWrap: v === 'on' })} options={[{ value: 'off', label: 'Scroll' }, { value: 'on', label: 'Wrap' }]} />
        </Row>
        <Row title="Follow replies" hint="Keep scrolling down as a reply streams in, unless you’ve scrolled up.">
          <Segmented label="Follow replies" value={a.followReplies ? 'on' : 'off'} onChange={(v) => set({ followReplies: v === 'on' })} options={[{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }]} />
        </Row>
      </section>

      <section className="flex flex-col gap-4">
        <h3 className="text-sm font-semibold">Accessibility</h3>
        <Row title="Motion" hint="Turn off animations, or keep them even if your system asks to reduce motion.">
          <Segmented
            label="Motion"
            value={a.reduceMotion}
            onChange={(v) => set({ reduceMotion: v })}
            options={[
              { value: 'system', label: 'System' },
              { value: 'on', label: 'Reduce' },
              { value: 'off', label: 'Full' },
            ]}
          />
        </Row>
        <Row title="Contrast" hint="Stronger secondary text and borders. Also follows the OS “increase contrast”.">
          <Segmented label="Contrast" value={a.contrast} onChange={(v) => set({ contrast: v })} options={[{ value: 'normal', label: 'Standard' }, { value: 'more', label: 'High' }]} />
        </Row>
      </section>

      <button type="button" onClick={() => set(DEFAULT_APPEARANCE)} className="flex w-fit items-center gap-1.5 text-xs text-muted hover:text-fg">
        <RotateCcw size={12} aria-hidden="true" /> Reset appearance
      </button>
    </div>
  );
}
