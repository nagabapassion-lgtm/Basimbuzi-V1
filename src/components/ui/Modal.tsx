import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { lockBodyScroll, unlockBodyScroll } from '../../utils/scrollLock';

/**
 * Shared application modal — one consistent popup behaviour for the whole app.
 *
 * Fixes the two long-standing problems with the old hand-rolled overlays:
 *
 *  1. Tall content (edit forms, order sheets) used to overflow below the
 *     viewport with no way to reach the "Save" button at the bottom.
 *     Now: the panel is capped to the viewport height, the middle section
 *     (<ModalBody>) scrolls internally, and the action bar (<ModalFooter>)
 *     is pinned to the bottom — actions are always reachable.
 *
 *  2. The page behind a modal kept scrolling, or scrolled badly while a
 *     modal was open. Now: the document scroll is locked for the modal's
 *     lifetime (ref-counted, so stacked modals behave correctly) and
 *     wheel/touch scrolling inside <ModalBody> cannot chain to the page.
 *
 * Layout contract:
 *   <Modal onClose={...} title="Edit Member">
 *     <form onSubmit={...} className="flex flex-col flex-1 min-h-0">
 *       <ModalBody className="p-6 space-y-4">... fields ...</ModalBody>
 *       <ModalFooter className="flex items-center justify-end gap-3">
 *         ... buttons ...
 *       </ModalFooter>
 *     </form>
 *   </Modal>
 */

export type ModalSize = 'sm' | 'md' | 'lg' | 'xl' | '2xl';

const SIZE_CLASS: Record<ModalSize, string> = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-xl',
  xl: 'max-w-2xl',
  '2xl': 'max-w-3xl'
};

/** Top-most modal wins the Escape key (a confirm dialog over a form). */
const modalStack: symbol[] = [];

interface ModalProps {
  onClose: () => void;
  children: React.ReactNode;
  /** Header text/node. Omit it and pass `hideClose` for chrome-less dialogs. */
  title?: React.ReactNode;
  /** Optional icon rendered before the title. */
  icon?: React.ReactNode;
  size?: ModalSize;
  /** Close when the dimmed backdrop is clicked. Keep OFF for data-entry forms. */
  closeOnOverlayClick?: boolean;
  /** Hide the X button (dialogs that only offer explicit actions). */
  hideClose?: boolean;
  /** Extra classes for the panel, e.g. to widen it beyond the preset sizes. */
  panelClassName?: string;
}

export function Modal({
  onClose,
  children,
  title,
  icon,
  size = 'md',
  closeOnOverlayClick = false,
  hideClose = false,
  panelClassName = ''
}: ModalProps) {
  const stackIdRef = useRef(Symbol('modal'));

  // Scroll lock + Escape bookkeeping for the lifetime of the modal.
  useEffect(() => {
    lockBodyScroll();
    const stackId = stackIdRef.current;
    modalStack.push(stackId);
    return () => {
      unlockBodyScroll();
      const index = modalStack.indexOf(stackId);
      if (index !== -1) modalStack.splice(index, 1);
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (modalStack[modalStack.length - 1] !== stackIdRef.current) return;
      onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6">
      <div
        aria-hidden="true"
        className={`absolute inset-0 bg-slate-950/70 backdrop-blur-xs animate-in fade-in duration-200 ${
          closeOnOverlayClick ? 'cursor-pointer' : ''
        }`}
        onClick={closeOnOverlayClick ? onClose : undefined}
      />
      <div
        role="dialog"
        aria-modal="true"
        className={`relative flex flex-col w-full ${SIZE_CLASS[size]} max-h-full rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden ${panelClassName}`}
      >
        {(title || !hideClose) && (
          <div className="flex-none px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {icon}
              {title && (
                <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">{title}</h2>
              )}
            </div>
            {!hideClose && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

/**
 * Scrollable middle of a modal. Content taller than the viewport scrolls
 * here; the pinned footer below stays visible. `overscroll-contain` stops
 * scroll chaining to the page behind the modal.
 */
export function ModalBody({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return <div className={`flex-1 min-h-0 overflow-y-auto overscroll-contain ${className}`}>{children}</div>;
}

/** Pinned action bar: primary buttons stay reachable even in tall forms. */
export function ModalFooter({ children, className = '' }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      className={`flex-none px-6 py-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/70 ${className}`}
    >
      {children}
    </div>
  );
}
