import { useEffect, useRef, useState } from 'react';
import type { z } from 'zod';
import {
  ConditionSchema,
  MappingSchema,
  checkJsonBounds,
  type Condition,
  type Mapping,
} from '@swarm-studio/domain';
import { TextField } from '../../agents/fields.js';

export function DeclarationEditor<T>({
  label,
  value,
  schema,
  onChange,
  disabled = false,
}: {
  label: string;
  value: T;
  schema: z.ZodType<T>;
  onChange: (value: T) => void;
  disabled?: boolean;
}) {
  const serialized = JSON.stringify(value, null, 2);
  const last = useRef(serialized);
  const [raw, setRaw] = useState(serialized);
  const [error, setError] = useState('');
  useEffect(() => {
    if (last.current !== serialized) {
      last.current = serialized;
      setRaw(serialized);
      setError('');
    }
  }, [serialized]);
  return (
    <fieldset disabled={disabled} className="studio-inspector-fields">
      <TextField
        label={label}
        multiline
        value={raw}
        onChange={(text) => {
          setRaw(text);
          try {
            const input: unknown = JSON.parse(text);
            if (checkJsonBounds(input, 131072).length)
              throw new Error('JSON exceeds the editor size or nesting limit.');
            const parsed = schema.safeParse(input);
            if (!parsed.success)
              throw new Error('Use a valid declaration with the documented fields.');
            last.current = JSON.stringify(parsed.data, null, 2);
            onChange(parsed.data);
            setError('');
          } catch (cause) {
            setError(
              cause instanceof SyntaxError
                ? 'Enter valid JSON.'
                : cause instanceof Error
                  ? cause.message
                  : 'Invalid declaration.',
            );
          }
        }}
      />
      {error && (
        <p role="alert" className="ui-field-error">
          {error} This buffer has not been applied.
        </p>
      )}
    </fieldset>
  );
}
export function ConditionEditor({
  value,
  onChange,
  disabled,
}: {
  value: Condition;
  onChange: (value: Condition) => void;
  disabled?: boolean;
}) {
  return (
    <>
      <p className="agent-help">
        Safe operators: exists, equals, boolean, gt, gte, lt, lte. Paths are JSON Pointers; no
        scripts or coercion.
      </p>
      <DeclarationEditor
        label="Condition declaration (JSON)"
        value={value}
        schema={ConditionSchema}
        onChange={onChange}
        {...(disabled === undefined ? {} : { disabled })}
      />
    </>
  );
}
export function MappingEditor({
  value,
  onChange,
  disabled,
}: {
  value: Mapping;
  onChange: (value: Mapping) => void;
  disabled?: boolean;
}) {
  return (
    <>
      <p className="agent-help">
        Mapping kinds: identity; select with a JSON Pointer path; object with fields containing
        select or literal declarations.
      </p>
      <DeclarationEditor
        label="Mapping declaration (JSON)"
        value={value}
        schema={MappingSchema}
        onChange={onChange}
        {...(disabled === undefined ? {} : { disabled })}
      />
    </>
  );
}
