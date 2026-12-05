import { useId, type CSSProperties } from 'react';

export function SegmentedControl<T extends string>({ label, value, options, onChange, disabled = false }: {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  const name = useId();
  const index = Math.max(0, options.findIndex(option => option.value === value));
  return <div className="segmented-control" role="radiogroup" aria-label={label} aria-disabled={disabled}
    style={{ '--segment-count': options.length, '--segment-index': index } as CSSProperties}>
    <span className="segmented-control__selection" aria-hidden="true" />
    {options.map(option => <label className="segmented-control__option" key={option.value}>
      <input type="radio" name={name} value={option.value} checked={value === option.value} disabled={disabled} onChange={() => onChange(option.value)} />
      <span>{option.label}</span>
    </label>)}
  </div>;
}
