import React from 'react';
import { AlertTriangle, X } from 'lucide-react';

export interface ConfirmActionModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

export const ConfirmActionModal: React.FC<ConfirmActionModalProps> = ({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = '취소',
  busy = false,
  onCancel,
  onConfirm,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'var(--stage-backdrop-scrim)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-action-title"
    >
      <div className="kora-glass-modal w-full max-w-md rounded-2xl p-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl"
              style={{
                backgroundColor: 'var(--kora-danger-soft)',
                color: 'var(--kora-danger)',
                border: '1px solid var(--kora-danger-border)',
              }}
            >
              <AlertTriangle className="h-5 w-5" />
            </span>
            <h2
              id="confirm-action-title"
              className="text-[16px] font-bold"
              style={{ color: 'var(--kora-text)' }}
            >
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="touch-target rounded-xl kora-btn-glass"
            aria-label="닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p
          className="mt-3 text-[14px] leading-relaxed"
          style={{ color: 'var(--kora-text-secondary)' }}
        >
          {description}
        </p>

        <div className="mt-5 grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="kora-btn-glass rounded-xl px-4 text-[14px]"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="kora-btn-danger rounded-xl px-4 text-[14px]"
          >
            {busy ? '처리 중...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
};
