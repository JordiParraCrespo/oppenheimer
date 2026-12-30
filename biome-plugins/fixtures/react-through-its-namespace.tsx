// Cases for ../react-through-its-namespace.grit. See README.md.
import * as React from 'react';

interface RowsProps extends React.ComponentProps<'ul'> {
  rows: string[];
}

// biome-ignore lint/plugin/react-through-its-namespace: a component behind a memo
export const Rows = React.memo(function Rows({ rows, ...props }: RowsProps) {
  // biome-ignore lint/plugin/react-through-its-namespace: a value, with its type given
  const sorted = React.useMemo<string[]>(() => [...rows].sort(), [rows]);
  // biome-ignore lint/plugin/react-through-its-namespace: a handler
  const clear = React.useCallback(() => sorted.splice(0), [sorted]);
  // biome-ignore lint/plugin/react-through-its-namespace: an effect
  React.useEffect(() => clear, [clear]);
  // biome-ignore lint/plugin/react-through-its-namespace: an effect before the paint
  React.useLayoutEffect(() => clear, [clear]);
  return <ul {...props}>{sorted}</ul>;
});

const Name = React.createContext('');

export function Reader({ children }: { children: React.ReactNode }) {
  const [name] = React.useState(React.useContext(Name));
  const id = React.useId();
  return (
    <p id={id}>
      {name}
      {children}
    </p>
  );
}
