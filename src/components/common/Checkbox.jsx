import { useState } from "react";

/**
 * The app's checkbox.
 *
 * A bare <input type="checkbox"> is drawn by the browser: it ignores the app's
 * colours and fonts, it looks like a form from 1998 next to the rest of the
 * screen, and on a phone it is a 13px target. This keeps the real input (so
 * keyboard, screen readers and form semantics still work) and draws the box.
 *
 * `inline` renders the wrapper as a span, for the case where this sits inside a
 * row that is already a <label>: nesting a label inside a label is invalid.
 */
export default function Checkbox({
  checked,
  onChange,
  label = null,
  size = 20,
  disabled = false,
  inline = false,
  ariaLabel = undefined,
  style = undefined,
  labelStyle = undefined,
}) {
  const [focused, setFocused] = useState(false);
  const Wrapper = inline ? "span" : "label";
  const box = size;
  return (
    <Wrapper
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 9,
        position: "relative",
        cursor: disabled ? "not-allowed" : "pointer",
        opacity: disabled ? 0.55 : 1,
        ...style,
      }}
    >
      <input
        type="checkbox"
        checked={!!checked}
        onChange={onChange}
        disabled={disabled}
        aria-label={ariaLabel}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={{
          position: "absolute",
          width: 1,
          height: 1,
          opacity: 0,
          margin: 0,
          pointerEvents: "none",
        }}
      />
      <span
        aria-hidden="true"
        style={{
          width: box,
          height: box,
          flex: `0 0 ${box}px`,
          borderRadius: 6,
          boxSizing: "border-box",
          border: checked
            ? "1.5px solid var(--accent-1)"
            : "1.5px solid rgba(var(--border-rgb),0.85)",
          background: checked ? "var(--accent-1)" : "var(--card, #fff)",
          display: "grid",
          placeItems: "center",
          transition: "background .12s ease, border-color .12s ease",
          boxShadow: focused ? "0 0 0 3px var(--accent-1-soft)" : "none",
        }}
      >
        {checked && (
          <svg width={box * 0.62} height={box * 0.62} viewBox="0 0 12 12" aria-hidden="true">
            <path
              d="M2.2 6.3 4.8 8.9 9.8 3.4"
              fill="none"
              stroke="var(--on-accent, #fff)"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        )}
      </span>
      {label ? (
        <span
          style={{
            fontSize: 13.5,
            lineHeight: 1.45,
            color: "var(--muted-strong)",
            ...labelStyle,
          }}
        >
          {label}
        </span>
      ) : null}
    </Wrapper>
  );
}
