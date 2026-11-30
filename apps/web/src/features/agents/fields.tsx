import { useId } from 'react';
import { Field, Input } from '../../components/ui/index.js';
export function TextField({
  label,
  value,
  onChange,
  multiline = false,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  placeholder?: string;
}) {
  const id = useId();
  return (
    <Field id={id} label={label}>
      {multiline ? (
        <textarea
          className="ui-input agent-textarea"
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <Input value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      )}
    </Field>
  );
}
export function SelectField({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: readonly (string | { value: string; label: string })[];
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <Field id={id} label={label}>
      <select className="ui-input" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((item) => {
          const option =
            typeof item === 'string' ? { value: item, label: item.replaceAll('_', ' ') } : item;
          return (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          );
        })}
      </select>
    </Field>
  );
}
export function NumberField({
  label,
  value,
  onChange,
  nullable = false,
}: {
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
  nullable?: boolean;
}) {
  const id = useId();
  return (
    <Field id={id} label={label}>
      <Input
        type="number"
        step="any"
        value={value ?? ''}
        placeholder={nullable ? 'No limit' : undefined}
        onChange={(e) =>
          onChange(e.target.value === '' && nullable ? null : Number(e.target.value))
        }
      />
    </Field>
  );
}
export function CheckField({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="agent-check">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  );
}
