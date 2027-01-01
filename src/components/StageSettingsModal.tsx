import React, { useCallback, useRef } from 'react';
import {
  BellRing,
  CheckCircle2,
  Cpu,
  Eye,
  FileAudio,
  FileCode2,
  HardDrive,
  Settings,
  Sliders,
  Square,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { isValidSpineRuntimeScript } from '../avatars/spineWebglRenderer.ts';
import { getCompanionStorage } from '../services/companionStorage.ts';
import { IDLE_OUTREACH_INTERVAL_OPTIONS } from '../services/dialogueEngine.ts';
import {
  formatMegabytes,
  type CompanionLlmRuntime,
  type CompanionStageSettings,
  type CubismCoreMeta,
  type IdleOutreachIntervalMinutes,
  type SpineRuntimeMeta,
  type StageLightingMode,
  type StageLightingTone,
  type StorageUsageSummary,
} from '../types/companion.ts';

export interface StageSettingsModalProps {
  open: boolean;
  settings: CompanionStageSettings;
  cubismCoreMeta: CubismCoreMeta | null;
  spineRuntimeMeta: SpineRuntimeMeta | null;
  storageSummary: StorageUsageSummary;
  audioLipPlaying: boolean;
  onClose: () => void;
  onUpdateSettings: (patch: Partial<CompanionStageSettings>) => void;
  onCubismCoreChanged: () => Promise<void>;
  onSpineRuntimeChanged: () => Promise<void>;
  onPlaySampleAudio: () => void;
  onPlayLocalAudio: (file: File) => void;
  onStopAudio: () => void;
  onStorageChanged: () => Promise<void>;
  onToast: (message: string, tone?: 'info' | 'success' | 'warning' | 'error') => void;
  onRequestConfirm: (opts: {
    title: string;
    description: string;
    confirmLabel: string;
    onConfirm: () => Promise<void>;
  }) => void;
}

const LIGHTING_MODE_CHOICES: ReadonlyArray<{ value: StageLightingMode; label: string }> = [
  { value: 'auto', label: '자동' },
  { value: 'fixed', label: '고정' },
  { value: 'off', label: '끔' },
];

const LIGHTING_TONE_CHOICES: ReadonlyArray<{ value: StageLightingTone; label: string }> = [
  { value: 'morning', label: '아침' },
  { value: 'evening', label: '저녁' },
  { value: 'night', label: '밤' },
];

const RUNTIME_CHOICES: ReadonlyArray<{ value: CompanionLlmRuntime; label: string }> = [
  { value: 'auto', label: '자동 선택' },
  { value: 'llama', label: '로컬 모델' },
  { value: 'litert', label: '경량 엔진' },
  { value: 'aicore', label: 'AI Core' },
  { value: 'server', label: 'PC 서버' },
  { value: 'api', label: '원격 API' },
];

const HOUR_CHOICES: ReadonlyArray<{ value: number; label: string }> = Array.from(
  { length: 24 },
  (_, hour) => ({
    value: hour,
    label: `${String(hour).padStart(2, '0')}:00`,
  })
);

export const StageSettingsModal: React.FC<StageSettingsModalProps> = ({
  open,
  settings,
  cubismCoreMeta,
  spineRuntimeMeta,
  storageSummary,
  audioLipPlaying,
  onClose,
  onUpdateSettings,
  onCubismCoreChanged,
  onSpineRuntimeChanged,
  onPlaySampleAudio,
  onPlayLocalAudio,
  onStopAudio,
  onStorageChanged,
  onToast,
  onRequestConfirm,
}) => {
  const storage = getCompanionStorage();
  const coreFileInputRef = useRef<HTMLInputElement | null>(null);
  const spineFileInputRef = useRef<HTMLInputElement | null>(null);
  const audioTestInputRef = useRef<HTMLInputElement | null>(null);

  const handleSelectCubismCore = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (bytes.byteLength < 1024) {
          throw new Error('유효한 live2dcubismcore.min.js 파일이 아닙니다.');
        }
        const previewText = new TextDecoder('utf-8').decode(bytes.subarray(0, Math.min(bytes.byteLength, 16384)));
        const tailText = new TextDecoder('utf-8').decode(
          bytes.subarray(Math.max(0, bytes.byteLength - 8192))
        );
        if (!previewText.includes('Live2DCubismCore') && !tailText.includes('Live2DCubismCore')) {
          throw new Error('선택한 파일에서 Live2DCubismCore 정의를 찾을 수 없습니다.');
        }
        await storage.saveCubismCore(bytes, file.name);
        await onCubismCoreChanged();
        onToast('Live2D 코어 파일을 로컬에 등록했습니다.', 'success');
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Live2D 코어 등록에 실패했습니다.', 'error');
      }
    },
    [storage, onCubismCoreChanged, onToast]
  );

  const handleSelectSpineRuntime = useCallback(
    async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        if (!isValidSpineRuntimeScript(bytes)) {
          throw new Error('유효한 Spine 웹 런타임 JS 파일이 아닙니다.');
        }
        await storage.saveSpineRuntime(bytes, file.name);
        await onSpineRuntimeChanged();
        onToast('Spine 웹 런타임 파일을 로컬에 등록했습니다.', 'success');
      } catch (err) {
        onToast(err instanceof Error ? err.message : 'Spine 웹 런타임 등록에 실패했습니다.', 'error');
      }
    },
    [storage, onSpineRuntimeChanged, onToast]
  );

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-2 sm:p-4"
      style={{ backgroundColor: 'var(--stage-backdrop-scrim)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="stage-settings-title"
    >
      <div className="kora-glass-modal flex h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl">
        <input
          ref={coreFileInputRef}
          type="file"
          accept=".js,text/javascript,application/javascript"
          className="hidden"
          onChange={handleSelectCubismCore}
        />
        <input
          ref={spineFileInputRef}
          type="file"
          accept=".js,text/javascript,application/javascript"
          className="hidden"
          onChange={handleSelectSpineRuntime}
        />
        <input
          ref={audioTestInputRef}
          type="file"
          accept="audio/*,.wav,.mp3,.ogg,.m4a,.webm"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) onPlayLocalAudio(file);
          }}
        />

        {/* Header */}
        <div
          className="flex items-center justify-between gap-3 border-b px-4 py-3"
          style={{ borderColor: 'var(--kora-border)' }}
        >
          <div className="flex items-center gap-2.5">
            <Settings className="h-5 w-5" style={{ color: 'var(--kora-accent-text)' }} />
            <h2 id="stage-settings-title" className="text-[16px] font-bold" style={{ color: 'var(--kora-text)' }}>
              스테이지 설정
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="touch-target rounded-xl kora-btn-glass"
            aria-label="설정 닫기"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="h-full overflow-y-auto overflow-x-hidden p-4">
          <div className="flex flex-col gap-5">
            {/* Section 1: Stage & Dialogue Display */}
            <section className="kora-glass-card flex flex-col gap-3.5 rounded-2xl p-4">
              <div className="flex items-center gap-2">
                <Sliders className="h-4 w-4" style={{ color: 'var(--kora-accent-text)' }} />
                <h3 className="text-[15px] font-semibold" style={{ color: 'var(--kora-text)' }}>
                  화면 및 대사 연출
                </h3>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ displayMode: 'bubble' })}
                  className={`rounded-xl px-3 text-[13px] ${
                    settings.displayMode === 'bubble' ? 'kora-btn-primary' : 'kora-btn-glass'
                  }`}
                >
                  말풍선 모드
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ displayMode: 'visual-novel' })}
                  className={`rounded-xl px-3 text-[13px] ${
                    settings.displayMode === 'visual-novel' ? 'kora-btn-primary' : 'kora-btn-glass'
                  }`}
                >
                  하단 대사창 모드
                </button>
              </div>

              {/* Stage Time-of-Day Lighting Controls */}
              <div className="flex flex-col gap-2 rounded-xl border px-3.5 py-3" style={{ borderColor: 'var(--kora-border)' }}>
                <div>
                  <p className="text-[14px] font-medium" style={{ color: 'var(--kora-text)' }}>
                    배경 시간대 조명
                  </p>
                  <p className="text-xs" style={{ color: 'var(--kora-text-muted)' }}>
                    아침·저녁·밤 시간대에 맞춰 스테이지 배경 조명 톤을 부드럽게 전환합니다.
                  </p>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {LIGHTING_MODE_CHOICES.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      data-lighting-mode={opt.value}
                      onClick={() => onUpdateSettings({ stageLightingMode: opt.value })}
                      className={`rounded-xl px-3 text-[13px] ${
                        settings.stageLightingMode === opt.value ? 'kora-btn-primary' : 'kora-btn-glass'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {settings.stageLightingMode === 'fixed' && (
                  <div className="grid grid-cols-3 gap-2">
                    {LIGHTING_TONE_CHOICES.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        data-lighting-tone={opt.value}
                        onClick={() => onUpdateSettings({ stageLightingTone: opt.value })}
                        className={`rounded-xl px-3 text-[13px] ${
                          settings.stageLightingTone === opt.value ? 'kora-btn-tonal' : 'kora-btn-glass'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-3" style={{ borderColor: 'var(--kora-border)' }}>
                <div>
                  <p className="text-[14px] font-medium" style={{ color: 'var(--kora-text)' }}>
                    컴팩트 보기
                  </p>
                  <p className="text-xs" style={{ color: 'var(--kora-text-muted)' }}>
                    상단 바와 입력창을 숨기고 아바타와 최소 말풍선만 표시합니다.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.compactMode}
                  onChange={(e) => onUpdateSettings({ compactMode: e.target.checked })}
                  className="h-5 w-5 shrink-0"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-3" style={{ borderColor: 'var(--kora-border)' }}>
                <div>
                  <p className="text-[14px] font-medium" style={{ color: 'var(--kora-text)' }}>
                    속마음 보조 말풍선 표시
                  </p>
                  <p className="text-xs" style={{ color: 'var(--kora-text-muted)' }}>
                    대사와 구분되는 작은 보조 말풍선으로 속마음을 함께 표시합니다.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.showInnerThought}
                  onChange={(e) => onUpdateSettings({ showInnerThought: e.target.checked })}
                  className="h-5 w-5 shrink-0"
                />
              </label>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold" style={{ color: 'var(--kora-text-secondary)' }}>
                    타이핑 출력 간격
                  </span>
                  <span className="font-semibold tabular-nums" style={{ color: 'var(--kora-accent-text)' }}>
                    {settings.typingSpeedMs}ms
                  </span>
                </div>
                <input
                  type="range"
                  min={12}
                  max={44}
                  step={2}
                  value={settings.typingSpeedMs}
                  onChange={(e) => onUpdateSettings({ typingSpeedMs: Number(e.target.value) })}
                  className="w-full"
                />
                <div className="flex justify-between text-xs tabular-nums" style={{ color: 'var(--kora-text-muted)' }}>
                  <span>12ms 빠름</span>
                  <span>28ms 보통</span>
                  <span>44ms 느림</span>
                </div>
              </div>
            </section>

            {/* Section 2: Liveliness, Touch Interaction & Performance */}
            <section className="kora-glass-card flex flex-col gap-3 rounded-2xl p-4">
              <div className="flex items-center gap-2">
                <Eye className="h-4 w-4" style={{ color: 'var(--kora-accent-text)' }} />
                <h3 className="text-[15px] font-semibold" style={{ color: 'var(--kora-text)' }}>
                  아바타 생동감 · 상호작용 · 절전
                </h3>
              </div>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5" style={{ borderColor: 'var(--kora-border)' }}>
                <div>
                  <p className="text-[14px]" style={{ color: 'var(--kora-text)' }}>
                    아바타 터치 반응
                  </p>
                  <p className="text-xs" style={{ color: 'var(--kora-text-muted)' }}>
                    싱글 탭, 더블 탭, 연속 연타와 길게 눌러 쓰다듬기에 맞춰 표정과 반응을 보여줍니다.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.touchReactionEnabled}
                  onChange={(e) => onUpdateSettings({ touchReactionEnabled: e.target.checked })}
                  className="h-5 w-5 shrink-0"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5" style={{ borderColor: 'var(--kora-border)' }}>
                <span className="text-[14px]" style={{ color: 'var(--kora-text)' }}>
                  자동 눈 깜빡임
                </span>
                <input
                  type="checkbox"
                  checked={settings.autoBlink}
                  onChange={(e) => onUpdateSettings({ autoBlink: e.target.checked })}
                  className="h-5 w-5 shrink-0"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5" style={{ borderColor: 'var(--kora-border)' }}>
                <span className="text-[14px]" style={{ color: 'var(--kora-text)' }}>
                  대기 중 눈동자 미세 움직임
                </span>
                <input
                  type="checkbox"
                  checked={settings.idleEyeMovement}
                  onChange={(e) => onUpdateSettings({ idleEyeMovement: e.target.checked })}
                  className="h-5 w-5 shrink-0"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5" style={{ borderColor: 'var(--kora-border)' }}>
                <div>
                  <p className="text-[14px]" style={{ color: 'var(--kora-text)' }}>
                    아바타 물리 효과
                  </p>
                  <p className="text-xs" style={{ color: 'var(--kora-text-muted)' }}>
                    머리카락과 의상의 흔들림을 실시간으로 계산합니다. 끄면 기본 중립 자세로 고정됩니다.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.physicsEnabled}
                  onChange={(e) => onUpdateSettings({ physicsEnabled: e.target.checked })}
                  className="h-5 w-5 shrink-0"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5" style={{ borderColor: 'var(--kora-border)' }}>
                <div>
                  <p className="text-[14px]" style={{ color: 'var(--kora-text)' }}>
                    포인터 시선 추적
                  </p>
                  <p className="text-xs" style={{ color: 'var(--kora-text-muted)' }}>
                    포인터 이동이나 드래그 방향을 따라 시선이 움직입니다.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.pointerLookAt}
                  onChange={(e) => onUpdateSettings({ pointerLookAt: e.target.checked })}
                  className="h-5 w-5 shrink-0"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5" style={{ borderColor: 'var(--kora-border)' }}>
                <div>
                  <p className="text-[14px]" style={{ color: 'var(--kora-text)' }}>
                    대화 중 입모양 연동
                  </p>
                  <p className="text-xs" style={{ color: 'var(--kora-text-muted)' }}>
                    음절·모음 리듬 분석과 로컬 오디오 진폭 분석으로 입모양을 연동합니다.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.lipSyncEnabled}
                  onChange={(e) => onUpdateSettings({ lipSyncEnabled: e.target.checked })}
                  className="h-5 w-5 shrink-0"
                />
              </label>

              {settings.lipSyncEnabled && (
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={audioLipPlaying ? onStopAudio : onPlaySampleAudio}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 text-xs ${
                      audioLipPlaying ? 'kora-btn-primary' : 'kora-btn-tonal'
                    }`}
                  >
                    {audioLipPlaying ? (
                      <Square className="h-3.5 w-3.5 fill-current" />
                    ) : (
                      <Volume2 className="h-4 w-4" />
                    )}
                    {audioLipPlaying ? '테스트 중지' : '음성 샘플 테스트'}
                  </button>
                  <button
                    type="button"
                    onClick={() => audioTestInputRef.current?.click()}
                    className="kora-btn-glass inline-flex items-center justify-center gap-1.5 rounded-xl px-3 text-xs"
                  >
                    <FileAudio className="h-4 w-4" />
                    오디오 파일 재생
                  </button>
                </div>
              )}

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5" style={{ borderColor: 'var(--kora-border)' }}>
                <div>
                  <p className="text-[14px]" style={{ color: 'var(--kora-text)' }}>
                    30프레임 절전 모드
                  </p>
                  <p className="text-xs" style={{ color: 'var(--kora-text-muted)' }}>
                    화면이 가려지면 자동으로 일시정지됩니다.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.powerSave30Fps}
                  onChange={(e) => onUpdateSettings({ powerSave30Fps: e.target.checked })}
                  className="h-5 w-5 shrink-0"
                />
              </label>

              <div className="flex flex-col gap-1.5 pt-1">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold" style={{ color: 'var(--kora-text-secondary)' }}>
                    렌더링 해상도 배율 상한
                  </span>
                  <span className="font-semibold tabular-nums" style={{ color: 'var(--kora-accent-text)' }}>
                    {settings.maxDpr.toFixed(2)}x
                  </span>
                </div>
                <input
                  type="range"
                  min={1.5}
                  max={2.0}
                  step={0.05}
                  value={settings.maxDpr}
                  onChange={(e) => onUpdateSettings({ maxDpr: Number(e.target.value) })}
                  className="w-full"
                />
                <div className="flex justify-between text-xs tabular-nums" style={{ color: 'var(--kora-text-muted)' }}>
                  <span>1.50x 절전</span>
                  <span>1.75x 균형</span>
                  <span>2.00x 고선명</span>
                </div>
              </div>
            </section>

            {/* Section 2.5: Idle Outreach */}
            <section className="kora-glass-card flex flex-col gap-3 rounded-2xl p-4">
              <div className="flex items-center gap-2">
                <BellRing className="h-4 w-4" style={{ color: 'var(--kora-accent-text)' }} />
                <h3 className="text-[15px] font-semibold" style={{ color: 'var(--kora-text)' }}>
                  유휴 선톡
                </h3>
              </div>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5" style={{ borderColor: 'var(--kora-border)' }}>
                <div>
                  <p className="text-[14px] font-medium" style={{ color: 'var(--kora-text)' }}>
                    유휴 선톡 사용
                  </p>
                  <p className="text-xs" style={{ color: 'var(--kora-text-muted)' }}>
                    일정 시간 입력이 없으면 캐릭터가 먼저 짧은 인사를 건넵니다.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.idleOutreachEnabled}
                  onChange={(e) => onUpdateSettings({ idleOutreachEnabled: e.target.checked })}
                  className="h-5 w-5 shrink-0"
                />
              </label>

              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold" style={{ color: 'var(--kora-text-secondary)' }}>
                  선톡 대기 간격
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {IDLE_OUTREACH_INTERVAL_OPTIONS.map((minutes) => {
                    const active = settings.idleOutreachIntervalMinutes === minutes;
                    return (
                      <button
                        key={minutes}
                        type="button"
                        onClick={() =>
                          onUpdateSettings({
                            idleOutreachIntervalMinutes: minutes as IdleOutreachIntervalMinutes,
                          })
                        }
                        className={`rounded-xl px-3 text-[13px] tabular-nums ${
                          active ? 'kora-btn-primary' : 'kora-btn-glass'
                        }`}
                      >
                        {minutes}분
                      </button>
                    );
                  })}
                </div>
              </div>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5" style={{ borderColor: 'var(--kora-border)' }}>
                <div>
                  <p className="text-[14px]" style={{ color: 'var(--kora-text)' }}>
                    방해 금지 시간대 사용
                  </p>
                  <p className="text-xs" style={{ color: 'var(--kora-text-muted)' }}>
                    지정한 시간대에는 유휴 선톡이 자동으로 일시정지됩니다.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.quietHoursEnabled}
                  onChange={(e) => onUpdateSettings({ quietHoursEnabled: e.target.checked })}
                  className="h-5 w-5 shrink-0"
                />
              </label>

              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1">
                  <span className="text-xs font-semibold" style={{ color: 'var(--kora-text-secondary)' }}>
                    시작 시각
                  </span>
                  <select
                    aria-label="방해 금지 시작 시각"
                    value={settings.quietHoursStartHour}
                    disabled={!settings.quietHoursEnabled}
                    onChange={(e) => onUpdateSettings({ quietHoursStartHour: Number(e.target.value) })}
                    className="kora-input tabular-nums disabled:opacity-50"
                  >
                    {HOUR_CHOICES.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1">
                  <span className="text-xs font-semibold" style={{ color: 'var(--kora-text-secondary)' }}>
                    종료 시각
                  </span>
                  <select
                    aria-label="방해 금지 종료 시각"
                    value={settings.quietHoursEndHour}
                    disabled={!settings.quietHoursEnabled}
                    onChange={(e) => onUpdateSettings({ quietHoursEndHour: Number(e.target.value) })}
                    className="kora-input tabular-nums disabled:opacity-50"
                  >
                    {HOUR_CHOICES.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5" style={{ borderColor: 'var(--kora-border)' }}>
                <div>
                  <p className="text-[14px]" style={{ color: 'var(--kora-text)' }}>
                    저장 기억 맥락 반영
                  </p>
                  <p className="text-xs" style={{ color: 'var(--kora-text-muted)' }}>
                    선톡 생성 시 현재 캐릭터와 관련된 저장 기억을 함께 활용합니다.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.idleOutreachUseMemories}
                  onChange={(e) => onUpdateSettings({ idleOutreachUseMemories: e.target.checked })}
                  className="h-5 w-5 shrink-0"
                />
              </label>

              <p className="text-xs leading-relaxed" style={{ color: 'var(--kora-text-muted)' }}>
                화면이 가려지거나 응답 생성 중, 입력 작성 중, 설정 창이 열려 있을 때는 대기 타이머가 자동으로 일시정지됩니다.
              </p>
            </section>

            {/* Section 3: AI & Memory */}
            <section className="kora-glass-card flex flex-col gap-3 rounded-2xl p-4">
              <div className="flex items-center gap-2">
                <Cpu className="h-4 w-4" style={{ color: 'var(--kora-accent-text)' }} />
                <h3 className="text-[15px] font-semibold" style={{ color: 'var(--kora-text)' }}>
                  대화 엔진 · 기억 연동
                </h3>
              </div>

              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-semibold" style={{ color: 'var(--kora-text-secondary)' }}>
                  기본 실행 엔진
                </span>
                <select
                  value={settings.llmRuntime}
                  onChange={(e) => onUpdateSettings({ llmRuntime: e.target.value as CompanionLlmRuntime })}
                  className="kora-input"
                >
                  {RUNTIME_CHOICES.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5" style={{ borderColor: 'var(--kora-border)' }}>
                <span className="text-[14px]" style={{ color: 'var(--kora-text)' }}>
                  실시간 스트리밍 응답 사용
                </span>
                <input
                  type="checkbox"
                  checked={settings.useStreaming}
                  onChange={(e) => onUpdateSettings({ useStreaming: e.target.checked })}
                  className="h-5 w-5"
                />
              </label>

              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5" style={{ borderColor: 'var(--kora-border)' }}>
                <div>
                  <p className="text-[14px]" style={{ color: 'var(--kora-text)' }}>
                    대화 중 기억 검색 연동
                  </p>
                  <p className="text-xs" style={{ color: 'var(--kora-text-muted)' }}>
                    입력 내용과 관련된 저장 기억을 찾아 대화 맥락에 반영합니다.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={settings.memorySearchEnabled}
                  onChange={(e) => onUpdateSettings({ memorySearchEnabled: e.target.checked })}
                  className="h-5 w-5"
                />
              </label>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold" style={{ color: 'var(--kora-text-secondary)' }}>
                    응답 다양성
                  </span>
                  <span className="font-semibold tabular-nums" style={{ color: 'var(--kora-accent-text)' }}>
                    {settings.temperature.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={1.2}
                  step={0.05}
                  value={settings.temperature}
                  onChange={(e) => onUpdateSettings({ temperature: Number(e.target.value) })}
                  className="w-full"
                />
                <div className="flex justify-between text-xs tabular-nums" style={{ color: 'var(--kora-text-muted)' }}>
                  <span>0.20 차분함</span>
                  <span>0.70 보통</span>
                  <span>1.20 풍부함</span>
                </div>
              </div>
            </section>

            {/* Section 4: Live2D Cubism Core Local Registration */}
            <section className="kora-glass-card flex flex-col gap-3 rounded-2xl p-4">
              <div className="flex items-center gap-2">
                <FileCode2 className="h-4 w-4" style={{ color: 'var(--kora-accent-text)' }} />
                <h3 className="text-[15px] font-semibold" style={{ color: 'var(--kora-text)' }}>
                  Live2D 코어 런타임 등록
                </h3>
              </div>

              <p className="text-xs leading-relaxed" style={{ color: 'var(--kora-text-secondary)' }}>
                라이선스 정책을 준수하기 위해 코어 스크립트는 앱에 포함되지 않습니다. 공식 Live2D Cubism 웹 SDK에서 준비한 live2dcubismcore.min.js 파일을 1회 선택하면 기기 로컬에 보관되어 오프라인으로 로드됩니다.
              </p>

              {cubismCoreMeta ? (
                <div
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5"
                  style={{
                    backgroundColor: 'var(--kora-success-soft)',
                    borderColor: 'var(--kora-success-border)',
                  }}
                >
                  <div className="flex items-center gap-2 text-xs" style={{ color: 'var(--kora-success-text)' }}>
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span className="font-semibold">{cubismCoreMeta.fileName}</span>
                    <span className="tabular-nums">{formatMegabytes(cubismCoreMeta.byteLength)}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onRequestConfirm({
                        title: 'Live2D 코어 파일 제거',
                        description:
                          '저장된 live2dcubismcore.min.js 파일을 0바이트로 초기화해 삭제합니다. Live2D 아바타는 썸네일 표시로 전환됩니다.',
                        confirmLabel: '코어 제거',
                        onConfirm: async () => {
                          await storage.removeCubismCore();
                          await onCubismCoreChanged();
                          onToast('Live2D 코어 파일을 제거했습니다.', 'success');
                        },
                      })
                    }
                    className="kora-btn-danger-soft inline-flex items-center gap-1 rounded-xl px-3 text-xs"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    제거
                  </button>
                </div>
              ) : null}

              <button
                type="button"
                onClick={() => coreFileInputRef.current?.click()}
                className="kora-btn-tonal inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 text-[14px]"
              >
                <Upload className="h-4 w-4" />
                {cubismCoreMeta ? 'live2dcubismcore.min.js 교체하기' : 'live2dcubismcore.min.js 파일 선택'}
              </button>
            </section>

            {/* Section 4.5: Spine Web Runtime Local Registration */}
            <section className="kora-glass-card flex flex-col gap-3 rounded-2xl p-4">
              <div className="flex items-center gap-2">
                <FileCode2 className="h-4 w-4" style={{ color: 'var(--kora-accent-text)' }} />
                <h3 className="text-[15px] font-semibold" style={{ color: 'var(--kora-text)' }}>
                  Spine 웹 런타임 등록
                </h3>
              </div>

              <p className="text-xs leading-relaxed" style={{ color: 'var(--kora-text-secondary)' }}>
                라이선스 정책을 준수하기 위해 Spine 독점 런타임 파일은 앱에 포함되지 않습니다. 직접 준비한 Spine 웹 런타임 JS 파일을 1회 선택하면 기기 로컬에 보관되어 오프라인으로 로드됩니다.
              </p>

              {spineRuntimeMeta ? (
                <div
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5"
                  style={{
                    backgroundColor: 'var(--kora-success-soft)',
                    borderColor: 'var(--kora-success-border)',
                  }}
                >
                  <div className="flex min-w-0 items-center gap-2 text-xs" style={{ color: 'var(--kora-success-text)' }}>
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span className="truncate font-semibold">{spineRuntimeMeta.fileName}</span>
                    <span className="shrink-0 tabular-nums">{formatMegabytes(spineRuntimeMeta.byteLength)}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onRequestConfirm({
                        title: 'Spine 웹 런타임 제거',
                        description:
                          '저장된 Spine 웹 런타임 파일을 0바이트로 초기화해 삭제합니다. Spine 아바타는 썸네일 표시로 전환됩니다.',
                        confirmLabel: '런타임 제거',
                        onConfirm: async () => {
                          await storage.removeSpineRuntime();
                          await onSpineRuntimeChanged();
                          onToast('Spine 웹 런타임 파일을 제거했습니다.', 'success');
                        },
                      })
                    }
                    className="kora-btn-danger-soft inline-flex items-center gap-1 rounded-xl px-3 text-xs"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    제거
                  </button>
                </div>
              ) : null}

              <button
                type="button"
                onClick={() => spineFileInputRef.current?.click()}
                className="kora-btn-tonal inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 text-[14px]"
              >
                <Upload className="h-4 w-4" />
                {spineRuntimeMeta ? 'Spine 웹 런타임 교체하기' : 'Spine 웹 런타임 JS 파일 선택'}
              </button>
            </section>

            {/* Section 5: Storage Usage Dashboard & Orphan Cleanup */}
            <section className="kora-glass-card flex flex-col gap-3 rounded-2xl p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <HardDrive className="h-4 w-4" style={{ color: 'var(--kora-accent-text)' }} />
                  <h3 className="text-[15px] font-semibold" style={{ color: 'var(--kora-text)' }}>
                    저장 공간 관리
                  </h3>
                </div>
                <span className="text-[14px] font-bold tabular-nums" style={{ color: 'var(--kora-accent-text)' }}>
                  합계 {formatMegabytes(storageSummary.totalBytes)}
                </span>
              </div>

              <div className="flex flex-col gap-1.5">
                {storageSummary.items.length === 0 ? (
                  <p className="text-xs" style={{ color: 'var(--kora-text-muted)' }}>
                    현재 저장된 아바타 데이터가 없습니다.
                  </p>
                ) : (
                  storageSummary.items.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs"
                      style={{ backgroundColor: 'var(--kora-surface-2)' }}
                    >
                      <span className="truncate font-medium" style={{ color: 'var(--kora-text)' }}>
                        {item.name}
                      </span>
                      <span
                        className="shrink-0 font-semibold tabular-nums"
                        style={{
                          color: item.oversizeWarning
                            ? 'var(--kora-warn-text)'
                            : 'var(--kora-text-secondary)',
                        }}
                      >
                        {formatMegabytes(item.bytes)}
                      </span>
                    </div>
                  ))
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-xs tabular-nums" style={{ color: 'var(--kora-text-muted)' }}>
                  재사용 대기 보관함 {storageSummary.freelistCount}칸 · 미사용 {storageSummary.orphanCount}건
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onRequestConfirm({
                      title: '미사용 데이터 일괄 정리',
                      description:
                        '남아 있는 미사용 보관 칸과 고아 데이터를 모두 0바이트로 덮어써 용량을 회수합니다. 진행할까요?',
                      confirmLabel: '일괄 정리 실행',
                      onConfirm: async () => {
                        const res = await storage.cleanupOrphanedStorage();
                        await onStorageChanged();
                        onToast(
                          `미사용 데이터 ${res.reclaimedKeys.length}건, ${formatMegabytes(res.reclaimedBytes)}를 정리했습니다.`,
                          'success'
                        );
                      },
                    })
                  }
                  className="kora-btn-danger-soft inline-flex items-center gap-1.5 rounded-xl px-3.5 text-xs"
                >
                  <Trash2 className="h-4 w-4" />
                  고아 데이터 일괄 정리
                </button>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
};
