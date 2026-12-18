# budget-app

개인용 가계부 웹앱(PWA). 계획은 `docs/PLAN.md`, 확정된 결정은 `CLAUDE.md`.

## 실행

```bash
npm install
npm run dev      # 개발 서버
npm test         # 예산 기간, "오늘 쓸 돈" 계산 테스트
npm run build    # 타입 검사 + 빌드 (dist/)
```

## 저장 위치

- `.env` 가 없으면 **브라우저 저장**(localStorage)으로 돈다. 로그인은 이름만 받는다.
- `.env.example` 을 `.env` 로 복사해 Supabase URL과 anon key를 넣으면 **Supabase**(메일+비밀번호 로그인, DB)로 바뀐다.
  스키마는 `supabase/migrations/0001_init.sql`. Supabase 쪽은 아직 실제 프로젝트로 확인하지 못했다.

## 구조

- `src/lib` 기간 계산(`period.ts`), 예산 계산(`calc.ts`), 임시 초기값(`defaults.ts`)
- `src/data` 저장소 어댑터(`local.ts`, `supabase.ts`). 화면은 `adapter.ts` 의 인터페이스만 쓴다.
- `src/store.ts` 상태와 동작. 사람이 2명 이상인지(`multi`)도 여기서 정한다.
- `src/pages` 홈, 소비 기록, 예산 세우기, 자산(준비 중), 설정
- `src/index.css` 디자인 토큰

## 임시값 (정해지면 바꿀 곳)

- 앱 이름: `src/lib/defaults.ts`, `vite.config.ts`, `index.html`
- 예산 시작일, 초기 카테고리와 예산 금액: `src/lib/defaults.ts` (앱 안에서는 설정/예산 화면에서 바꾼다)
