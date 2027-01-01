import React, { useCallback, useRef, useState } from 'react';
import {
  Check,
  Edit3,
  FileUp,
  Plus,
  RefreshCw,
  Trash2,
  UserRound,
  Users,
  X,
} from 'lucide-react';
import { importCharacterCardFile } from '../services/cardImporter.ts';
import { getCompanionStorage } from '../services/companionStorage.ts';
import type { AvatarPackRecord, CompanionCharacter } from '../types/companion.ts';

export interface CharacterDrawerProps {
  open: boolean;
  hostCharacters: CompanionCharacter[];
  localCharacters: CompanionCharacter[];
  avatarPacks: AvatarPackRecord[];
  activeCharacterId: string | null;
  avatarByCharacterId: Record<string, string>;
  onClose: () => void;
  onSelectCharacter: (character: CompanionCharacter) => void;
  onRefreshHostCharacters: () => Promise<void>;
  onLocalCharactersChanged: () => Promise<void>;
  onBindAvatarToCharacter: (characterId: string, avatarPackId: string | null) => Promise<void>;
  onToast: (message: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
  onRequestConfirm: (opts: {
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  }) => void;
}

interface CharacterFormDraft {
  id?: string;
  name: string;
  subtitle: string;
  description: string;
  personality: string;
  scenario: string;
  firstMessage: string;
  systemPrompt: string;
  avatarPackId: string;
}

function emptyDraft(): CharacterFormDraft {
  return {
    name: '',
    subtitle: '',
    description: '',
    personality: '',
    scenario: '',
    firstMessage: '안녕하세요! 오늘 어떤 이야기를 나눠볼까요?',
    systemPrompt: '',
    avatarPackId: '',
  };
}

export const CharacterDrawer: React.FC<CharacterDrawerProps> = ({
  open,
  hostCharacters,
  localCharacters,
  avatarPacks,
  activeCharacterId,
  avatarByCharacterId,
  onClose,
  onSelectCharacter,
  onRefreshHostCharacters,
  onLocalCharactersChanged,
  onBindAvatarToCharacter,
  onToast,
  onRequestConfirm,
}) => {
  const storage = getCompanionStorage();
  const cardInputRef = useRef<HTMLInputElement | null>(null);

  const [showEditor, setShowEditor] = useState(false);
  const [draft, setDraft] = useState<CharacterFormDraft>(emptyDraft);
  const [refreshingHost, setRefreshingHost] = useState(false);
  const [importingCard, setImportingCard] = useState(false);

  const handleOpenNew = () => {
    setDraft(emptyDraft());
    setShowEditor(true);
  };

  const handleOpenEdit = (char: CompanionCharacter) => {
    setDraft({
      id: char.id,
      name: char.name,
      subtitle: char.subtitle || '',
      description: char.description,
      personality: char.personality,
      scenario: char.scenario,
      firstMessage: char.firstMessage,
      systemPrompt: char.systemPrompt || '',
      avatarPackId: avatarByCharacterId[char.id] || char.avatarPackId || '',
    });
    setShowEditor(true);
  };

  const handleSaveDraft = useCallback(async () => {
    const trimmedName = draft.name.trim();
    if (!trimmedName) {
      onToast('캐릭터 이름을 입력해 주세요.', 'warning');
      return;
    }
    const existing = draft.id ? localCharacters.find((c) => c.id === draft.id) : undefined;
    const now = new Date().toISOString();
    const id = existing?.id ?? `local-char-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

    const record: CompanionCharacter = {
      id,
      source: 'local',
      name: trimmedName,
      subtitle: draft.subtitle.trim(),
      description: draft.description.trim(),
      personality: draft.personality.trim(),
      scenario: draft.scenario.trim(),
      firstMessage: draft.firstMessage.trim() || `안녕하세요, ${trimmedName}입니다.`,
      systemPrompt: draft.systemPrompt.trim(),
      tags: existing?.tags ?? [],
      avatarPackId: draft.avatarPackId || null,
      portraitBlobKey: existing?.portraitBlobKey,
      portraitByteLength: existing?.portraitByteLength,
      portraitDataUrl: existing?.portraitDataUrl,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    await storage.saveLocalCharacter(record);
    await onBindAvatarToCharacter(record.id, draft.avatarPackId || null);
    await onLocalCharactersChanged();
    onSelectCharacter(record);
    setShowEditor(false);
    onToast(`'${record.name}' 캐릭터를 저장했습니다.`, 'success');
  }, [
    draft,
    localCharacters,
    storage,
    onBindAvatarToCharacter,
    onLocalCharactersChanged,
    onSelectCharacter,
    onToast,
  ]);

  const handleImportCard = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      setImportingCard(true);
      try {
        const imported = await importCharacterCardFile(file);
        const now = new Date().toISOString();
        const id = `local-char-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

        let portraitBlobKey: string | undefined;
        let portraitByteLength: number | undefined;
        if (imported.portraitBytes && imported.portraitBytes.byteLength > 0) {
          const saved = await storage.saveManagedBlob(
            imported.portraitBytes,
            imported.portraitMimeType || 'image/webp',
            { ownerType: 'character-portrait', ownerId: id }
          );
          portraitBlobKey = saved.blobKey;
          portraitByteLength = saved.byteLength;
        }

        const record: CompanionCharacter = {
          id,
          source: 'local',
          ...imported.character,
          portraitBlobKey,
          portraitByteLength,
          createdAt: now,
          updatedAt: now,
        };

        await storage.saveLocalCharacter(record);
        await onLocalCharactersChanged();
        onSelectCharacter(record);
        onToast(`'${record.name}' 캐릭터 카드를 가져왔습니다.`, 'success');
      } catch (err) {
        onToast(err instanceof Error ? err.message : '캐릭터 카드를 가져오지 못했습니다.', 'error');
      } finally {
        setImportingCard(false);
      }
    },
    [storage, onLocalCharactersChanged, onSelectCharacter, onToast]
  );

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex justify-start"
      style={{ backgroundColor: 'var(--stage-backdrop-scrim)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="character-drawer-title"
    >
      <div className="kora-glass-modal flex h-full w-full max-w-md flex-col overflow-hidden border-r">
        <input
          ref={cardInputRef}
          type="file"
          accept=".png,.json,image/png,application/json"
          className="hidden"
          onChange={handleImportCard}
        />

        {/* Header */}
        <div
          className="flex items-center justify-between gap-2 border-b px-4 py-3"
          style={{ borderColor: 'var(--kora-border)' }}
        >
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5" style={{ color: 'var(--kora-accent-text)' }} />
            <h2 id="character-drawer-title" className="text-[16px] font-bold" style={{ color: 'var(--kora-text)' }}>
              캐릭터 선택
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="touch-target rounded-xl kora-btn-glass"
            aria-label="캐릭터 목록 닫기"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Actions */}
        <div className="grid grid-cols-2 gap-2 border-b p-3" style={{ borderColor: 'var(--kora-border)' }}>
          <button
            type="button"
            onClick={handleOpenNew}
            className="kora-btn-primary inline-flex items-center justify-center gap-1.5 rounded-xl px-3 text-[13px]"
          >
            <Plus className="h-4 w-4" />
            새 캐릭터
          </button>
          <button
            type="button"
            disabled={importingCard}
            onClick={() => cardInputRef.current?.click()}
            className="kora-btn-tonal inline-flex items-center justify-center gap-1.5 rounded-xl px-3 text-[13px]"
          >
            <FileUp className="h-4 w-4" />
            {importingCard ? '가져오는 중...' : '카드 가져오기'}
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="h-full overflow-y-auto overflow-x-hidden p-3.5">
          {showEditor ? (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h3 className="text-[15px] font-bold" style={{ color: 'var(--kora-text)' }}>
                  {draft.id ? '캐릭터 편집' : '새 캐릭터 만들기'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowEditor(false)}
                  className="kora-btn-glass rounded-xl px-3 text-xs"
                >
                  목록으로
                </button>
              </div>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold" style={{ color: 'var(--kora-text-secondary)' }}>
                  이름
                </span>
                <input
                  type="text"
                  value={draft.name}
                  onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                  placeholder="예: 세리나"
                  className="kora-input"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold" style={{ color: 'var(--kora-text-secondary)' }}>
                  한 줄 소개
                </span>
                <input
                  type="text"
                  value={draft.subtitle}
                  onChange={(e) => setDraft((d) => ({ ...d, subtitle: e.target.value }))}
                  placeholder="예: 다정한 도서관 사서"
                  className="kora-input"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold" style={{ color: 'var(--kora-text-secondary)' }}>
                  연결할 아바타
                </span>
                <select
                  value={draft.avatarPackId}
                  onChange={(e) => setDraft((d) => ({ ...d, avatarPackId: e.target.value }))}
                  className="kora-input"
                >
                  <option value="">연결 안 함</option>
                  {avatarPacks.map((pack) => (
                    <option key={pack.id} value={pack.id}>
                      {pack.name} ·{' '}
                      {pack.avatarType === 'live2d'
                        ? 'Live2D'
                        : pack.avatarType === 'spine'
                          ? 'Spine'
                          : pack.avatarType === 'vrm'
                            ? 'VRM'
                            : '정적 표정'}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold" style={{ color: 'var(--kora-text-secondary)' }}>
                  성격과 말투
                </span>
                <textarea
                  rows={3}
                  value={draft.personality}
                  onChange={(e) => setDraft((d) => ({ ...d, personality: e.target.value }))}
                  placeholder="친근하고 다정한 존댓말로 대화하며 가끔 수줍어한다."
                  className="kora-input resize-y"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold" style={{ color: 'var(--kora-text-secondary)' }}>
                  배경 설명
                </span>
                <textarea
                  rows={3}
                  value={draft.description}
                  onChange={(e) => setDraft((d) => ({ ...d, description: e.target.value }))}
                  placeholder="캐릭터의 설정과 관계"
                  className="kora-input resize-y"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold" style={{ color: 'var(--kora-text-secondary)' }}>
                  상황 설정
                </span>
                <textarea
                  rows={2}
                  value={draft.scenario}
                  onChange={(e) => setDraft((d) => ({ ...d, scenario: e.target.value }))}
                  placeholder="대화 시작 배경"
                  className="kora-input resize-y"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold" style={{ color: 'var(--kora-text-secondary)' }}>
                  첫 인사말
                </span>
                <textarea
                  rows={2}
                  value={draft.firstMessage}
                  onChange={(e) => setDraft((d) => ({ ...d, firstMessage: e.target.value }))}
                  className="kora-input resize-y"
                />
              </label>

              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowEditor(false)}
                  className="kora-btn-glass rounded-xl px-4 text-[14px]"
                >
                  취소
                </button>
                <button
                  type="button"
                  onClick={handleSaveDraft}
                  className="kora-btn-primary rounded-xl px-4 text-[14px]"
                >
                  저장
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-5">
              {/* Local Companion Characters */}
              <section className="flex flex-col gap-2.5">
                <h3 className="text-xs font-semibold" style={{ color: 'var(--kora-text-muted)' }}>
                  직접 만든 캐릭터 · {localCharacters.length}명
                </h3>

                {localCharacters.length === 0 ? (
                  <p className="kora-glass-tile rounded-xl p-3.5 text-xs" style={{ color: 'var(--kora-text-muted)' }}>
                    새 캐릭터를 만들거나 PNG · JSON 캐릭터 카드를 가져와 무제한으로 추가할 수 있습니다.
                  </p>
                ) : (
                  localCharacters.map((char) => {
                    const active = char.id === activeCharacterId;
                    const boundAvatarId = avatarByCharacterId[char.id] || char.avatarPackId || '';
                    return (
                      <div
                        key={char.id}
                        className="kora-glass-card flex flex-col gap-2.5 rounded-2xl p-3"
                        style={active ? { borderColor: 'var(--kora-accent)' } : undefined}
                      >
                        <div className="flex items-center gap-3">
                          <div
                            className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl"
                            style={{ backgroundColor: 'var(--kora-surface-2)', color: 'var(--kora-accent-text)' }}
                          >
                            {char.portraitDataUrl ? (
                              <img src={char.portraitDataUrl} alt={char.name} className="h-full w-full object-cover" />
                            ) : (
                              <UserRound className="h-5 w-5" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[14px] font-bold" style={{ color: 'var(--kora-text)' }}>
                              {char.name}
                            </p>
                            {char.subtitle && (
                              <p className="truncate text-xs" style={{ color: 'var(--kora-text-muted)' }}>
                                {char.subtitle}
                              </p>
                            )}
                          </div>
                        </div>

                        <select
                          aria-label={`${char.name} 연결 아바타`}
                          value={boundAvatarId}
                          onChange={(e) => void onBindAvatarToCharacter(char.id, e.target.value || null)}
                          className="kora-input text-xs"
                        >
                          <option value="">연결 아바타 없음</option>
                          {avatarPacks.map((pack) => (
                            <option key={pack.id} value={pack.id}>
                              아바타: {pack.name}
                            </option>
                          ))}
                        </select>

                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              onSelectCharacter(char);
                              onClose();
                            }}
                            className={`inline-flex items-center justify-center gap-1 rounded-xl px-2 text-xs ${
                              active ? 'kora-btn-primary' : 'kora-btn-tonal'
                            }`}
                          >
                            {active && <Check className="h-3.5 w-3.5" />}
                            {active ? '대화 중' : '선택'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(char)}
                            className="kora-btn-glass inline-flex items-center justify-center gap-1 rounded-xl px-2 text-xs"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            편집
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onRequestConfirm({
                                title: '캐릭터 삭제',
                                description: `'${char.name}' 캐릭터와 해당 대화 기록을 삭제합니다. 계속할까요?`,
                                confirmLabel: '캐릭터 삭제',
                                onConfirm: async () => {
                                  await storage.deleteLocalCharacter(char.id);
                                  await onLocalCharactersChanged();
                                  onToast(`'${char.name}' 캐릭터를 삭제했습니다.`, 'success');
                                },
                              })
                            }
                            className="kora-btn-danger-soft inline-flex items-center justify-center gap-1 rounded-xl px-2 text-xs"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            삭제
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </section>

              {/* RONA Host Characters */}
              <section className="flex flex-col gap-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold" style={{ color: 'var(--kora-text-muted)' }}>
                    로나 캐릭터 연동 · {hostCharacters.length}명
                  </h3>
                  <button
                    type="button"
                    disabled={refreshingHost}
                    onClick={async () => {
                      setRefreshingHost(true);
                      try {
                        await onRefreshHostCharacters();
                      } finally {
                        setRefreshingHost(false);
                      }
                    }}
                    className="kora-btn-glass inline-flex items-center gap-1 rounded-xl px-3 text-xs"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${refreshingHost ? 'animate-spin' : ''}`} />
                    불러오기
                  </button>
                </div>

                {hostCharacters.length === 0 ? (
                  <p className="kora-glass-tile rounded-xl p-3.5 text-xs" style={{ color: 'var(--kora-text-muted)' }}>
                    연동된 로나 캐릭터가 없습니다.
                  </p>
                ) : (
                  hostCharacters.map((char) => {
                    const active = char.id === activeCharacterId;
                    const boundAvatarId = avatarByCharacterId[char.id] || '';
                    return (
                      <div
                        key={char.id}
                        className="kora-glass-card flex flex-col gap-2.5 rounded-2xl p-3"
                        style={active ? { borderColor: 'var(--kora-accent)' } : undefined}
                      >
                        <div className="flex items-center gap-3">
                          <div
                            className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl"
                            style={{ backgroundColor: 'var(--kora-surface-2)', color: 'var(--kora-accent-text)' }}
                          >
                            {char.portraitDataUrl ? (
                              <img src={char.portraitDataUrl} alt={char.name} className="h-full w-full object-cover" />
                            ) : (
                              <UserRound className="h-5 w-5" />
                            )}
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[14px] font-bold" style={{ color: 'var(--kora-text)' }}>
                              {char.name}
                            </p>
                            {char.subtitle && (
                              <p className="truncate text-xs" style={{ color: 'var(--kora-text-muted)' }}>
                                {char.subtitle}
                              </p>
                            )}
                          </div>
                        </div>

                        <select
                          aria-label={`${char.name} 연결 아바타`}
                          value={boundAvatarId}
                          onChange={(e) => void onBindAvatarToCharacter(char.id, e.target.value || null)}
                          className="kora-input text-xs"
                        >
                          <option value="">연결 아바타 없음</option>
                          {avatarPacks.map((pack) => (
                            <option key={pack.id} value={pack.id}>
                              아바타: {pack.name}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          onClick={() => {
                            onSelectCharacter(char);
                            onClose();
                          }}
                          className={`inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3 text-xs ${
                            active ? 'kora-btn-primary' : 'kora-btn-tonal'
                          }`}
                        >
                          {active && <Check className="h-3.5 w-3.5" />}
                          {active ? '현재 대화 중' : '이 캐릭터와 대화'}
                        </button>
                      </div>
                    );
                  })
                )}
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
