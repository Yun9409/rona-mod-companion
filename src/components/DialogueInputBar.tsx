import React from 'react';
import {
  BrainCircuit,
  RefreshCw,
  RotateCcw,
  SendHorizontal,
  Square,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { RonaLlmStatusSnapshot } from '../rona-sdk.d.ts';
import type { CompanionLlmRuntime } from '../types/companion.ts';

export interface DialogueInputBarProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  onAbort: () => void;
  onRetryLast: () => void;
  onRefreshStatus: () => void;
  onRuntimeChange: (runtime: CompanionLlmRuntime) => void;
  onFocusChange?: (focused: boolean) => void;
  runtime: CompanionLlmRuntime;
  memorySearchEnabled: boolean;
  llmStatus: RonaLlmStatusSnapshot | null;
  isGenerating: boolean;
  lastError: string | null;
  canRetry: boolean;
}

const RUNTIME_OPTIONS: ReadonlyArray<{ value: CompanionLlmRuntime; label: string }> = [
  { value: 'auto', label: '자동 선택' },
  { value: 'llama', label: '로컬 모델' },
  { value: 'litert', label: '경량 엔진' },
  { value: 'aicore', label: 'AI Core' },
  { value: 'server', label: 'PC 서버' },
  { value: 'api', label: '원격 API' },
];

export const DialogueInputBar: React.FC<DialogueInputBarProps> = ({
  value,
  onChange,
  onSubmit,
  onAbort,
  onRetryLast,
  onRefreshStatus,
  onRuntimeChange,
  onFocusChange,
  runtime,
  memorySearchEnabled,
  llmStatus,
  isGenerating,
  lastError,
  canRetry,
}) => {
  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (!isGenerating && value.trim()) {
        onSubmit();
      }
    }
  };

  const connected = Boolean(llmStatus && (llmStatus.model || llmStatus.runtime));

  return (
    <div
      className="shrink-0 border-t px-3 pb-3 pt-2.5 sm:px-4"
      style={{
        backgroundColor: 'var(--kora-header)',
        borderColor: 'var(--kora-border)',
      }}
    >
      {/* Status & Runtime compact bar */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium"
            style={{
              backgroundColor: connected ? 'var(--kora-success-soft)' : 'var(--kora-warn-soft)',
              color: connected ? 'var(--kora-success-text)' : 'var(--kora-warn-text)',
              border: `1px solid ${connected ? 'var(--kora-success-border)' : 'var(--kora-warn-border)'}`,
            }}
          >
            {connected ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            <span className="max-w-[160px] truncate">
              {llmStatus?.model || llmStatus?.runtime || '연결 확인 필요'}
            </span>
          </span>

          {memorySearchEnabled && (
            <span
              className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium"
              style={{
                backgroundColor: 'var(--kora-accent-soft)',
                color: 'var(--kora-accent-text)',
              }}
            >
              <BrainCircuit className="h-3.5 w-3.5" />
              기억 연동
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <select
            aria-label="대화 실행 엔진 선택"
            value={runtime}
            onChange={(e) => onRuntimeChange(e.target.value as CompanionLlmRuntime)}
            disabled={isGenerating}
            className="kora-input text-xs"
            style={{ minHeight: '44px', paddingTop: '0.5rem', paddingBottom: '0.5rem' }}
          >
            {RUNTIME_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onRefreshStatus}
            disabled={isGenerating}
            className="touch-target rounded-xl kora-btn-glass"
            aria-label="연결 상태 새로고침"
            title="연결 상태 새로고침"
          >
            <RefreshCw className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Error + Retry bar */}
      {lastError && (
        <div
          className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
          style={{
            backgroundColor: 'var(--kora-danger-soft)',
            borderColor: 'var(--kora-danger-border)',
            color: 'var(--kora-danger-text)',
          }}
        >
          <span className="min-w-0 flex-1 leading-snug">{lastError}</span>
          {canRetry && !isGenerating && (
            <button
              type="button"
              onClick={onRetryLast}
              className="kora-btn-danger-soft inline-flex items-center gap-1.5 rounded-lg px-3 text-xs"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              다시 시도
            </button>
          )}
        </div>
      )}

      {/* Input row */}
      <div className="flex items-end gap-2">
        <textarea
          rows={1}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={handleKeyDown}
          onFocus={() => onFocusChange?.(true)}
          onBlur={() => onFocusChange?.(false)}
          disabled={isGenerating}
          placeholder="동반자에게 말을 걸어 보세요..."
          className="kora-input max-h-28 flex-1 resize-none leading-relaxed"
        />

        {isGenerating ? (
          <button
            type="button"
            onClick={onAbort}
            className="kora-btn-danger inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-4 text-[14px]"
            aria-label="응답 중단"
          >
            <Square className="h-4 w-4 fill-current" />
            중단
          </button>
        ) : (
          <button
            type="button"
            onClick={onSubmit}
            disabled={!value.trim()}
            className="kora-btn-primary inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-4 text-[14px] disabled:opacity-50"
            aria-label="메시지 보내기"
          >
            <SendHorizontal className="h-4 w-4" />
            전송
          </button>
        )}
      </div>
    </div>
  );
};
