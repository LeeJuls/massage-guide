import { useId } from 'react';

interface Props<T extends string> {
  label: string;
  showLabel?: boolean;
  value: T;
  options: readonly { value: T; label: string; lang?: string }[];
  onChange: (value: T) => void;
}

/** A few exclusive choices in one row. Native radio buttons, so arrow keys and screen readers just work. */
export function Segmented<T extends string>({ label, showLabel = false, value, options, onChange }: Props<T>) {
  const name = useId();
  return (
    <fieldset className="segmented">
      <legend className={showLabel ? undefined : 'sr-only'}>{label}</legend>
      <div className="segmented-row">
        {options.map((o) => (
          <label key={o.value} lang={o.lang}>
            <input type="radio" name={name} value={o.value} checked={o.value === value} onChange={() => onChange(o.value)} />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
