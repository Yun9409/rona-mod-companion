import React, { useCallback, useRef, useState } from 'react';
import {
  BookOpen,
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
import {
  importCharacterCardFile,
  mergeLorebookEntries,
  parseCompanionLorebookJson,
} from '../services/cardImporter.ts';
import { getCompanionStorage } from '../services/companionStorage.ts';
import type {
  AvatarPackRecord,
  CompanionCharacter,
  CompanionLorebookEntry,
} from '../types/companion.ts';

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
  lorebook: CompanionLorebookEntry[];
  alternateGreetings: string[];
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
    lorebook: [],
    alternateGreetings: [],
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
  const lorebookInputRef = useRef<HTMLInputElement | null>(null);

  const [showEditor, setShowEditor] = useState(false);
  const [draft, setDraft] = useState<CharacterFormDraft>(emptyDraft);
  const [lorebookImportMode, setLorebookImportMode] = useState<'merge' | 'replace'>('merge');
  const [refreshingHost, setRefreshingHost] = useState(false);
  const [importingCard, setImportingCard] = useState(false);
  const [importingLorebook, setImportingLorebook] = useState(false);

  const handleOpenNew = () => {
    setDraft(emptyDraft());
    setLorebookImportMode('merge');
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
      lorebook: Array.isArray(char.lorebook) ? char.lorebook.map((entry) => ({ ...entry })) : [],
      alternateGreetings: Array.isArray(char.alternateGreetings) ? [...char.alternateGreetings] : [],
      avatarPackId: avatarByCharacterId[char.id] || char.avatarPackId || '',
    });
    setLorebookImportMode('merge');
    setShowEditor(true);
  };

  const handleImportLorebookJson = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      setImportingLorebook(true);
      try {
        const text = await file.text();
        const parsed = parseCompanionLorebookJson(text);
        if (parsed.length === 0) {
          onToast('가져올 수 있는 로어북 항목이 없습니다.', 'warning');
          return;
        }
        const hasExisting = draft.lorebook.length > 0;
        const nextLorebook =
          hasExisting && lorebookImportMode === 'merge'
            ? mergeLorebookEntries(draft.lorebook, parsed)
            : parsed;
        setDraft((prev) => ({ ...prev, lorebook: nextLorebook }));
        if (hasExisting && lorebookImportMode === 'merge') {
          onToast(`로어북 ${parsed.length}개를 병합했습니다. (총 ${nextLorebook.length}개)`, 'success');
        } else if (hasExisting) {
          onToast(`로어북을 ${parsed.length}개 항목으로 교체했습니다.`, 'success');
        } else {
          onToast(`로어북 ${parsed.length}개를 불러왔습니다.`, 'success');
        }
      } catch (err) {
        onToast(err instanceof Error ? err.message : '로어북 JSON을 가져오지 못했습니다.', 'error');
      } finally {
        setImportingLorebook(false);
      }
    },
    [draft.lorebook, lorebookImportMode, onToast]
  );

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
      lorebook: draft.lorebook.length > 0 ? draft.lorebook : [],
      alternateGreetings:
        draft.alternateGreetings.length > 0
          ? draft.alternateGreetings
          : existing?.alternateGreetings ?? [],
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
        const loreCount = record.lorebook?.length ?? 0;
        onToast(
          loreCount > 0
            ? `'${record.name}' 캐릭터 카드를 가져왔습니다. (로어북 ${loreCount}개 포함)`
            : `'${record.name}' 캐릭터 카드를 가져왔습니다.`,
          'success'
        );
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
        <input
          ref={lorebookInputRef}
          type="file"
          accept=".json,application/json"
          className="hidden"
          onChange={handleImportLorebookJson}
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

              {/* Lorebook JSON Management */}
              <div
                data-editor-lorebook-section="true"
                className="kora-glass-tile flex flex-col gap-2.5 rounded-xl p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <BookOpen
                      className="h-4 w-4 shrink-0"
                      style={{ color: 'var(--rona-accent-text, var(--kora-accent-text))' }}
                    />
                    <span
                      className="truncate text-xs font-semibold"
                      style={{ color: 'var(--rona-text-secondary, var(--kora-text-secondary))' }}
                    >
                      세계관 로어북
                    </span>
                  </div>
                  <span
                    data-editor-lorebook-count="true"
                    className="inline-flex shrink-0 items-center whitespace-nowrap rounded-lg px-2 py-0.5 text-xs font-semibold tabular-nums"
                    style={
                      draft.lorebook.length > 0
                        ? {
                            backgroundColor: 'var(--rona-tonal-bg, var(--kora-tonal-bg))',
                            color: 'var(--rona-tonal-text, var(--kora-tonal-text))',
                            border: '1px solid var(--rona-accent-border, var(--kora-accent-border))',
                          }
                        : {
                            backgroundColor: 'var(--rona-surface-1, var(--kora-surface-1))',
                            color: 'var(--rona-text-muted, var(--kora-text-muted))',
                            border: '1px solid var(--rona-border, var(--kora-border))',
                          }
                    }
                  >
                    {draft.lorebook.length > 0 ? `로어북 ${draft.lorebook.length}개` : '미등록'}
                  </span>
                </div>

                {draft.lorebook.length > 0 ? (
                  <p
                    className="truncate text-xs tabular-nums"
                    style={{ color: 'var(--rona-text-muted, var(--kora-text-muted))' }}
                  >
                    {(() => {
                      const constantCount = draft.lorebook.filter(
                        (entry) => entry.enabled !== false && (entry.constant === true || entry.alwaysActive === true)
                      ).length;
                      const keywordCount = draft.lorebook.filter(
                        (entry) => entry.enabled !== false && entry.constant !== true && entry.alwaysActive !== true
                      ).length;
                      return `상시 활성 ${constantCount}개 · 키워드 ${keywordCount}개`;
                    })()}
                  </p>
                ) : (
                  <p
                    className="text-xs"
                    style={{ color: 'var(--rona-text-muted, var(--kora-text-muted))' }}
                  >
                    단독 로어북 JSON 파일을 불러와 대화 프롬프트에 자동 반영할 수 있습니다.
                  </p>
                )}

                {draft.lorebook.length > 0 && (
                  <div className="grid grid-cols-2 gap-2" role="group" aria-label="로어북 가져오기 방식">
                    <button
                      type="button"
                      onClick={() => setLorebookImportMode('merge')}
                      aria-pressed={lorebookImportMode === 'merge'}
                      className={`inline-flex items-center justify-center rounded-xl px-3 text-xs whitespace-nowrap ${
                        lorebookImportMode === 'merge' ? 'kora-btn-tonal' : 'kora-btn-glass'
                      }`}
                    >
                      기존에 병합
                    </button>
                    <button
                      type="button"
                      onClick={() => setLorebookImportMode('replace')}
                      aria-pressed={lorebookImportMode === 'replace'}
                      className={`inline-flex items-center justify-center rounded-xl px-3 text-xs whitespace-nowrap ${
                        lorebookImportMode === 'replace' ? 'kora-btn-tonal' : 'kora-btn-glass'
                      }`}
                    >
                      전체 교체
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  disabled={importingLorebook}
                  onClick={() => lorebookInputRef.current?.click()}
                  className="kora-btn-tonal inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-3 text-[13px] whitespace-nowrap"
                >
                  <FileUp className="h-4 w-4 shrink-0" />
                  {importingLorebook ? '불러오는 중...' : '로어북 JSON 가져오기'}
                </button>
              </div>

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
                            <div className="flex items-center justify-between gap-2">
                              <p className="truncate text-[14px] font-bold" style={{ color: 'var(--kora-text)' }}>
                                {char.name}
                              </p>
                              {(char.lorebook?.length ?? 0) > 0 && (
                                <span
                                  data-lorebook-badge="true"
                                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-0.5 text-xs font-semibold tabular-nums"
                                  style={{
                                    backgroundColor: 'var(--rona-tonal-bg, var(--kora-tonal-bg))',
                                    color: 'var(--rona-tonal-text, var(--kora-tonal-text))',
                                    border: '1px solid var(--rona-accent-border, var(--kora-accent-border))',
                                  }}
                                >
                                  <BookOpen className="h-3.5 w-3.5 shrink-0" />
                                  로어북 {char.lorebook!.length}개
                                </span>
                              )}
                            </div>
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
                            <div className="flex items-center justify-between gap-2">
                              <p className="truncate text-[14px] font-bold" style={{ color: 'var(--kora-text)' }}>
                                {char.name}
                              </p>
                              {(char.lorebook?.length ?? 0) > 0 && (
                                <span
                                  data-lorebook-badge="true"
                                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-0.5 text-xs font-semibold tabular-nums"
                                  style={{
                                    backgroundColor: 'var(--rona-tonal-bg, var(--kora-tonal-bg))',
                                    color: 'var(--rona-tonal-text, var(--kora-tonal-text))',
                                    border: '1px solid var(--rona-accent-border, var(--kora-accent-border))',
                                  }}
                                >
                                  <BookOpen className="h-3.5 w-3.5 shrink-0" />
                                  로어북 {char.lorebook!.length}개
                                </span>
                              )}
                            </div>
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
