import { useEffect, useState } from "react";

/**
 * A value that settles after the user stops changing it. Used so a list can be
 * filtered once per pause instead of once per keystroke, without making the
 * input itself feel laggy.
 */
export default function useDebouncedValue(value, delayMs = 120) {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setSettled(value), Math.max(0, Number(delayMs) || 0));
    return () => clearTimeout(id);
  }, [value, delayMs]);
  return settled;
}
