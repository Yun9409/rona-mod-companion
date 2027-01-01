# rona-mod-companion

RONA 동반자 미니앱 (`workspace-tile`) — 정적 표정 세트와 Live2D 아바타를 등록해 말풍선·대사창 스테이지로 대화하는 독립 미니앱입니다.

## 주요 기능

- **공통 아바타 어댑터**: `'static' | 'live2d' | 'spine' | 'vrm'` 통합 스키마(1단계: 정적 표정·Live2D 구현, 3단계: Spine·VRM 예약)
- **정적 표정 세트**: 기본 6종(`neutral`, `happy`, `shy`, `surprised`, `sad`, `angry`) + 커스텀 표정, 220ms 크로스페이드, 갤러리/로컬 업로드/표정 변주 생성 및 단색 배경 코너 flood-fill 투명화
- **Live2D 아바타**: 원본 `.zip` 단일 원자 저장, `.model3.json`/`.moc3`/텍스처/표정/모션 검증, 30fps 절전·DPR 상한·백그라운드 자동 일시정지, 자동 깜빡임·눈동자 움직임·시선 추적·입 립싱크
- **Live2D 코어 라이선스 준수**: `live2dcubismcore.min.js`를 저장소나 배포 `.zip`에 포함하지 않으며, 사용자가 공식 Live2D 웹 SDK에서 준비한 파일을 설정에서 1회 로컬 등록해 오프라인 로드합니다.
- **저장소 0바이트 용량 회수 풀**: 삭제·정리 시 `storage.setBlob` 0바이트 덮어쓰기 후 `companion:blob:freelist`로 반환해 키 재사용

## 개발 및 검증

```bash
npm install
npm run typecheck
node --test tests/companion-core.test.mjs
npm run build:zip
```
