import { useEffect } from 'react';

/**
 * Ref-counted body scroll locking.
 *
 * Several overlays can be open at once (a confirm dialog on top of an edit
 * form, the receipt modal opening the WhatsApp modal, the mobile sidebar over
 * a modal). The page scroll must only come back when the LAST overlay
 * unmounts — otherwise the page behind the remaining modal starts scrolling
 * again ("scrolling works badly when a popup is open").
 *
 * The previous inline styles are captured on first lock and restored on final
 * unlock, so this coexists with the Sidebar's own body scroll handling.
 */
let lockCount = 0;
let savedHtmlOverflow = '';
let savedBodyOverflow = '';
let savedBodyPaddingRight = '';

export function lockBodyScroll(): void {
  lockCount += 1;
  if (lockCount > 1) return;
  const html = document.documentElement;
  const body = document.body;
  savedHtmlOverflow = html.style.overflow;
  savedBodyOverflow = body.style.overflow;
  savedBodyPaddingRight = body.style.paddingRight;
  // Compensate for the disappearing scrollbar so the page does not jump sideways.
  const scrollbarWidth = window.innerWidth - html.clientWidth;
  if (scrollbarWidth > 0) body.style.paddingRight = `${scrollbarWidth}px`;
  html.style.overflow = 'hidden';
  body.style.overflow = 'hidden';
}

export function unlockBodyScroll(): void {
  if (lockCount === 0) return;
  lockCount -= 1;
  if (lockCount > 0) return;
  document.documentElement.style.overflow = savedHtmlOverflow;
  document.body.style.overflow = savedBodyOverflow;
  document.body.style.paddingRight = savedBodyPaddingRight;
}

/**
 * React hook: lock the page scroll while `active` is true.
 * Pass a real condition (e.g. `Boolean(selectedReceipt)`) when the component
 * stays mounted and only conditionally renders its overlay.
 */
export function useBodyScrollLock(active: boolean): void {
  useEffect(() => {
    if (!active) return undefined;
    lockBodyScroll();
    return () => {
      unlockBodyScroll();
    };
  }, [active]);
}
