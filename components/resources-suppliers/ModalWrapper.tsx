"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useEffect, useState, type ReactNode } from "react";
import ConfirmModal from "@/components/ConfirmModal";
import { ModalCloseProvider } from "@/components/shared/ModalCloseContext";

interface ModalWrapperProps {
  open: boolean;
  title: string;
  titleBadge?: ReactNode;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: string;
  maxWidthPx?: number;
  bodyClassName?: string;
  confirmOnClose?: boolean;
  confirmMessage?: string;
}

const widths: Record<string, number> = {
  "max-w-md": 480, "max-w-xl": 600, "max-w-2xl": 672, "max-w-3xl": 800,
  "max-w-4xl": 950, "max-w-5xl": 1050, "max-w-6xl": 1240, "max-w-7xl": 1380,
};

export default function ModalWrapper({
  open,
  title,
  titleBadge,
  subtitle,
  onClose,
  children,
  footer,
  size,
  maxWidthPx,
  bodyClassName,
  confirmOnClose = true,
  confirmMessage = "Are you sure you want to close? Any unsaved changes will be discarded.",
}: ModalWrapperProps) {
  const [showCloseConfirm, setShowCloseConfirm] = useState(false);

  useEffect(() => {
    if (!open) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setShowCloseConfirm(false);
    }
  }, [open]);

  const handleRequestClose = () => {
    if (confirmOnClose) {
      setShowCloseConfirm(true);
    } else {
      onClose();
    }
  };

  return (
    <>
      <Dialog.Root open={open} onOpenChange={(next) => { if (!next) handleRequestClose(); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[200] bg-scrim" />
          <Dialog.Content
            aria-describedby={undefined}
            onPointerDownOutside={(e) => e.preventDefault()}
            onInteractOutside={(e) => e.preventDefault()}
            onEscapeKeyDown={(e) => e.preventDefault()}
            onFocusOutside={(e) => { if (showCloseConfirm) e.preventDefault(); }}
            style={{ maxWidth: maxWidthPx ?? widths[size ?? ""] ?? 900, width: "100%" }}
            className="fixed left-1/2 top-1/2 z-[201] flex max-h-[90dvh] w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-modal border border-border bg-surface shadow-modal outline-none transition-[max-width] duration-200"
          >
            <div className={`flex shrink-0 ${subtitle ? "items-start border-topbar pt-5 pr-4.5 pb-4 pl-6" : "items-center border-divider px-6 py-5"} justify-between gap-3 border-b`}>
              <div className={subtitle ? "space-y-1" : undefined}>
                <div className="flex flex-wrap items-center gap-2.5">
                  <Dialog.Title className="type-modal-title text-ink">{title}</Dialog.Title>
                  {titleBadge}
                </div>
                {subtitle && <p className="type-body-secondary text-ink-muted">{subtitle}</p>}
              </div>
              <button
                type="button"
                onClick={handleRequestClose}
                aria-label="Close dialog"
                className="flex size-8 shrink-0 items-center justify-center rounded-control hover:bg-subtle focus-visible:outline-2 focus-visible:outline-focus cursor-pointer"
              >
                {/* Exact close asset from the reference dialog, at its native 18px size. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/images/resources/dialog-close.svg" width={18} height={18} alt="" />
              </button>
            </div>
            <ModalCloseProvider value={handleRequestClose}>
              <div className={bodyClassName ?? "min-h-0 w-full min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-6 py-5"}>{children}</div>
              {footer && (
                <div className="shrink-0 border-t border-topbar bg-page px-6 py-3.5">
                  {footer}
                </div>
              )}
            </ModalCloseProvider>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      {open && showCloseConfirm && (
        <ConfirmModal
          message={confirmMessage}
          onConfirm={() => {
            setShowCloseConfirm(false);
            onClose();
          }}
          onCancel={() => setShowCloseConfirm(false)}
        />
      )}
    </>
  );
}
