import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Eingabe in cm, Wert in Metern. Übernimmt bei Enter oder Verlassen, mit `live` sofort. */
export function NumberField({ label, value, onChange, min = 0.01, max = 20, live = false }: {
  label: string; value: number | undefined; onChange: (v: number) => void; min?: number; max?: number; live?: boolean;
}) {
  const show = (v?: number) => (v === undefined ? '' : String(Math.round(v * 1000) / 10).replace('.', ','));
  const [text, setText] = useState(show(value));
  const focus = useRef(false);
  useEffect(() => { if (!focus.current) setText(show(value)); }, [value]);
  const read = (t: string) => { const v = parseFloat(t.replace(',', '.')) / 100; return Number.isFinite(v) && v >= min && v <= max ? v : undefined; };
  const commit = () => {
    const v = read(text);
    if (v === undefined) setText(show(value));
    else if (show(v) !== show(value)) onChange(v);
  };
  return (
    <label className="field">
      <span>{label}</span>
      <input
        inputMode="decimal" value={text}
        onFocus={(e) => { focus.current = true; e.target.select(); }}
        onBlur={() => { focus.current = false; commit(); }}
        onKeyDown={(e) => { if (e.key === 'Enter' && !live) e.currentTarget.blur(); }}
        onChange={(e) => { setText(e.target.value); const v = read(e.target.value); if (live && v !== undefined) onChange(v); }}
      />
    </label>
  );
}

export function TextField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = () => { const t = text.trim(); if (!t) setText(value); else if (t !== value) onChange(t); };
  return (
    <label className="field wide">
      <span>{label}</span>
      <input value={text} maxLength={80} onChange={(e) => setText(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
    </label>
  );
}

export function FileButton({ children, onFile, accept, className }: {
  children: ReactNode; onFile: (f: File) => void; accept?: string; className?: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className={className} onClick={() => ref.current!.click()}>{children}</button>
      <input ref={ref} type="file" hidden accept={accept} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f); }} />
    </>
  );
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; if (!d.open) d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}>
      <header><h2>{title}</h2><button onClick={onClose} aria-label="Schließen" className="icon">✕</button></header>
      {children}
    </dialog>
  );
}

const PALETTE = ['#f3f0e8', '#ffffff', '#d9cfbf', '#c9b8a3', '#a9b8a0', '#6f8a78', '#1f5c4d', '#a8bfcc', '#5b7f99', '#2e4057', '#e3b7a4', '#b5654a', '#e8c468', '#8d8d8d', '#3a3a3a'];

/** `drag` ist während des Ziehens im Farbwähler gesetzt, damit nur ein Rückgängig-Schritt entsteht. */
export function ColorPicker({ value, onChange, onDone }: { value: string; onChange: (c: string, drag: boolean) => void; onDone?: () => void }) {
  return (
    <div className="swatches">
      {PALETTE.map((c) => (
        <button key={c} type="button" style={{ background: c }} aria-label={`Farbe ${c}`} aria-pressed={c === value.toLowerCase()} onClick={() => onChange(c, false)} />
      ))}
      <label className="custom">Eigene<input type="color" value={value} onChange={(e) => onChange(e.target.value, true)} onBlur={onDone} /></label>
    </div>
  );
}
