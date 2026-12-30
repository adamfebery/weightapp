import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ComponentChildren }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      class="sheet"
      aria-label={title}
      onClose={onClose}
      onClick={(e) => e.target === ref.current && ref.current?.close()}
    >
      <div class="sheet-body">
        <div class="sheet-head">
          <h2 tabIndex={-1}>{title}</h2>
          <button type="button" class="quiet" onClick={() => ref.current?.close()}>Close</button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

interface FieldProps {
  label: string;
  value: string;
  onInput: (value: string) => void;
  suffix?: string;
  prefix?: string;
  numeric?: boolean;
  required?: boolean;
  autoFocus?: boolean;
  hint?: string;
}
export function Field({ label, value, onInput, suffix, prefix, numeric, required, autoFocus, hint }: FieldProps) {
  return (
    <label class="field">
      <span>{label}</span>
      <span class="box">
        {prefix && <span class="affix">{prefix}</span>}
        <input
          value={value}
          autofocus={autoFocus}
          onFocus={autoFocus ? (e) => e.currentTarget.select() : undefined}
          required={required}
          inputMode={numeric ? 'decimal' : undefined}
          autocomplete="off"
          onInput={(e) => onInput(e.currentTarget.value)}
        />
        {suffix && <span class="affix">{suffix}</span>}
      </span>
      {hint && <small>{hint}</small>}
    </label>
  );
}

interface SelectProps<T extends string | number> {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange: (value: T) => void;
}
export function Select<T extends string | number>({ label, value, options, onChange }: SelectProps<T>) {
  return (
    <label class="field">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(options[e.currentTarget.selectedIndex]!.value)}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </label>
  );
}
