export function JsonViewer({ value, label = 'JSON data' }: { value: unknown; label?: string }) {
  let text: string;
  try {
    text = JSON.stringify(value, null, 2) ?? 'undefined';
  } catch {
    text = 'This value cannot be represented as JSON.';
  }
  return (
    <pre className="ui-json-viewer" aria-label={label} tabIndex={0}>
      <code>{text}</code>
    </pre>
  );
}
