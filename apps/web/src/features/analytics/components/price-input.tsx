import { Input } from '@oppenheimer/design-system-web';
import { useState } from 'react';
import { centsOf, priceText } from '../lib/subscriptions-view';

/** The price as typed, held as text so `19.` can be typed on the way to `19.90`. */
export function PriceInput({
  cents,
  invalid,
  onChange,
}: {
  cents: number;
  invalid: boolean;
  onChange: (cents: number) => void;
}) {
  const [text, setText] = useState(() => (Number.isFinite(cents) ? priceText(cents) : ''));
  return (
    <Input
      id="subscription-price"
      inputMode="decimal"
      autoComplete="off"
      value={text}
      aria-invalid={invalid}
      onChange={(event) => {
        setText(event.target.value);
        onChange(centsOf(event.target.value));
      }}
    />
  );
}
