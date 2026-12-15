import { useEffect } from "react";

/**
 * Keyboard and focus behaviour for every modal in the app, in one place.
 *
 * The modals are written one by one, so each of them remembered its own
 * aria-modal flag and forgot everything else: focus stayed on the button that
 * opened the dialog, Tab walked out of it into the page behind, Escape only
 * worked in the two dialogs that happened to add a listener, and closing a
 * dialog left the keyboard focus nowhere near where the user was.
 *
 * This watches the document for `[role="dialog"]` elements appearing and
 * disappearing and applies the same rules to all of them:
 *   - focus moves into the dialog when it opens (its first control, or the
 *     dialog itself)
 *   - Tab and Shift+Tab stay inside the top-most dialog
 *   - Escape clicks the dialog's close button, so a dialog that guards against
 *     accidental closing keeps its own confirm step
 *   - focus returns to the element that opened the dialog when it closes
 */

const DIALOG_SELECTOR = '[role="dialog"]';
const FOCUSABLE = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

function visibleDialogs() {
  if (typeof document === "undefined") return [];
  return Array.from(document.querySelectorAll(DIALOG_SELECTOR)).filter((el) => {
    const rect = el.getBoundingClientRect();
    const style = window.getComputedStyle(el);
    return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden";
  });
}

function focusables(root) {
  return Array.from(root.querySelectorAll(FOCUSABLE)).filter(
    (el) => !el.hasAttribute("aria-hidden") && el.getClientRects().length > 0
  );
}

function focusInto(dialog) {
  const target =
    dialog.querySelector("[autofocus]") ||
    focusables(dialog).find((el) => !el.dataset.dialogA11ySkip) ||
    dialog;
  if (target === dialog && !dialog.hasAttribute("tabindex")) {
    dialog.setAttribute("tabindex", "-1");
  }
  try {
    target.focus({ preventScroll: true });
  } catch (_) {
    /* focus can throw on detached nodes; nothing useful to do */
  }
}

function closeButtonOf(dialog) {
  const buttons = Array.from(dialog.querySelectorAll("button"));
  return (
    dialog.querySelector(".modal-close") ||
    buttons.find((b) => /close|إغلاق/i.test(b.getAttribute("aria-label") || "")) ||
    null
  );
}

/**
 * What pressing Escape should activate. A close button when the dialog has
 * one; otherwise its backdrop, which is what a pointer user clicks to dismiss
 * it. Conversation, Levels & XP, You vs past you and Extract from text have no
 * close button at all, so without this they could not be dismissed from the
 * keyboard and piled up on top of each other.
 */
function dismissTargetOf(dialog) {
  const close = closeButtonOf(dialog);
  if (close) return close;
  let node = dialog.parentElement;
  for (let depth = 0; node && depth < 4; depth += 1) {
    const cls = String(node.className || "");
    if (/backdrop|overlay/i.test(cls)) return node;
    node = node.parentElement;
  }
  return null;
}

export function useDialogA11y() {
  useEffect(() => {
    if (typeof document === "undefined") return undefined;

    // One entry per open dialog, so nesting restores focus in the right order.
    const stack = [];
    let restoreTo = null;

    function onKeyDown(event) {
      const dialogs = visibleDialogs();
      if (!dialogs.length) return;
      const top = dialogs[dialogs.length - 1];

      if (event.key === "Escape") {
        const target = dismissTargetOf(top);
        if (target) {
          event.stopPropagation();
          target.click();
        }
        return;
      }

      if (event.key !== "Tab") return;
      const items = focusables(top);
      if (!items.length) {
        event.preventDefault();
        focusInto(top);
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      const inside = top.contains(active);
      if (!inside) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        last.focus({ preventScroll: true });
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus({ preventScroll: true });
      }
    }

    function sync() {
      const dialogs = visibleDialogs();

      // Newly opened dialogs: focus the newest one.
      for (const dialog of dialogs) {
        if (!stack.includes(dialog)) {
          if (!stack.length) {
            restoreTo =
              document.activeElement instanceof HTMLElement
                ? document.activeElement
                : null;
          }
          stack.push(dialog);
          focusInto(dialog);
        }
      }

      // Closed dialogs: drop them from the stack and give focus back.
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        if (!dialogs.includes(stack[i])) {
          stack.splice(i, 1);
          if (!stack.length) {
            const target = restoreTo;
            restoreTo = null;
            if (target && document.contains(target)) {
              try {
                target.focus({ preventScroll: true });
              } catch (_) {
                /* element went away with the dialog */
              }
            }
          } else {
            focusInto(stack[stack.length - 1]);
          }
        }
      }
    }

    const observer = new MutationObserver(sync);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["role", "style", "class", "hidden"],
    });
    document.addEventListener("keydown", onKeyDown, true);
    sync();

    return () => {
      observer.disconnect();
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, []);
}

export default useDialogA11y;
