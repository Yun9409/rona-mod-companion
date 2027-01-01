import React from 'react';
import { MessageSquareText, Sparkles, Trash2, X } from 'lucide-react';
import { getMoodLabel, type DialogueMessage } from '../types/companion.ts';

export interface ChatLogModalProps {
  open: boolean;
  characterName: string;
  messages: DialogueMessage[];
  showInnerThought: boolean;
  customMoodLabels?: Record<string, string>;
  onClose: () => void;
  onRequestClear: () => void;
}

function formatTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' });
}

export const ChatLogModal: React.FC<ChatLogModalProps> = ({
  open,
  characterName,
  messages,
  showInnerThought,
  customMoodLabels,
  onClose,
  onRequestClear,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-3 sm:p-5"
      style={{ backgroundColor: 'var(--stage-backdrop-scrim)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="chat-log-title"
    >
      <div className="kora-glass-modal flex h-[84vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl">
        <div
          className="flex items-center justify-between gap-3 border-b px-4 py-3"
          style={{ borderColor: 'var(--kora-border)' }}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <MessageSquareText className="h-5 w-5 shrink-0" style={{ color: 'var(--kora-accent-text)' }} />
            <div className="min-w-0">
              <h2
                id="chat-log-title"
                className="truncate text-[16px] font-bold"
                style={{ color: 'var(--kora-text)' }}
              >
                {characterName} 대화 기록
              </h2>
              <p className="text-xs tabular-nums" style={{ color: 'var(--kora-text-muted)' }}>
                총 {messages.length}개의 대화
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={onRequestClear}
                className="kora-btn-danger-soft inline-flex items-center gap-1.5 rounded-xl px-3.5 text-[13px]"
              >
                <Trash2 className="h-4 w-4" />
                기록 비우기
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="touch-target rounded-xl kora-btn-glass"
              aria-label="대화 기록 닫기"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="h-full overflow-y-auto overflow-x-hidden p-4">
          {messages.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 text-center">
              <p className="text-[14px] font-medium" style={{ color: 'var(--kora-text-secondary)' }}>
                아직 저장된 대화가 없습니다.
              </p>
              <p className="text-xs" style={{ color: 'var(--kora-text-muted)' }}>
                하단 입력창에서 첫 인사를 건네 보세요.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <article
                    key={msg.id}
                    className={`flex flex-col gap-1.5 ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--kora-text-muted)' }}>
                      <span className="font-semibold" style={{ color: 'var(--kora-text-secondary)' }}>
                        {isUser ? '나' : characterName}
                      </span>
                      {!isUser && (
                        <span
                          className="rounded-full px-2 py-0.5 text-xs font-medium"
                          style={{
                            backgroundColor: 'var(--kora-accent-soft)',
                            color: 'var(--kora-accent-text)',
                          }}
                        >
                          {getMoodLabel(msg.mood, customMoodLabels)}
                        </span>
                      )}
                      {msg.createdAt && <span className="tabular-nums">{formatTime(msg.createdAt)}</span>}
                    </div>

                    {!isUser && showInnerThought && msg.innerThought && (
                      <div
                        className="max-w-[88%] rounded-xl border border-dashed px-3 py-2 text-xs leading-relaxed"
                        style={{
                          backgroundColor: 'var(--stage-thought-bg)',
                          borderColor: 'var(--kora-accent-border)',
                          color: 'var(--kora-text-secondary)',
                        }}
                      >
                        <span className="mr-1.5 inline-flex items-center gap-1 font-semibold" style={{ color: 'var(--kora-accent-text)' }}>
                          <Sparkles className="h-3.5 w-3.5" />
                          속마음
                        </span>
                        {msg.innerThought}
                      </div>
                    )}

                    <div
                      className="max-w-[88%] rounded-2xl px-4 py-2.5 text-[14px] leading-relaxed"
                      style={
                        isUser
                          ? {
                              backgroundColor: 'var(--kora-accent)',
                              color: 'var(--kora-accent-ink)',
                            }
                          : {
                              backgroundColor: 'var(--kora-surface-2)',
                              color: 'var(--kora-text)',
                              border: '1px solid var(--kora-border)',
                            }
                      }
                    >
                      {msg.text}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
