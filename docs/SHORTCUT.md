# 단축어 연결 (결제 알림 자동 기록)

토스·농협 앱 알림이 오면 아이폰 단축어가 마이곳간으로 보내고, 기록한 결과를 바로 알림으로 띄운다. iOS 27 이상에서 된다.

## 1. 키 만들기
마이곳간 → 설정 → 단축어 연결 → 키 만들기. 주소와 키가 나온다. 키는 이때 한 번만 보인다.

## 2. 자동화 만들기
단축어 앱 → 자동화 → `+` → Notification

1. 실행 조건: When I receive a notification from **Toss**. 옆의 `+`로 **농협 앱**도 추가한다.
2. Notify는 끈다.
3. 동작 **Get Contents of URL**
   - URL: 1에서 복사한 주소
   - Method: `POST`
   - Headers: `Authorization` = `Bearer 키` (Bearer 뒤 한 칸 띄움)
   - Request Body: JSON, Text 필드 `text` = **Notification** 변수
4. 동작 **Get Dictionary Value**: Key `message`, Dictionary는 3의 결과
5. 동작 **If**: Dictionary Value **has any value**
   - 그 안에 **Show Notification**: 본문에 Dictionary Value
6. 끝

## 무엇이 기록되나
| 알림 | 결과 |
|---|---|
| 농협 출금 | 소비 기록. 자동 분류 규칙이 맞으면 그 카테고리, 아니면 미분류 |
| 입금, 광고 | 기록하지 않음 (서버 수집함에만 남음) |
| 카드 결제 | 아직 형식을 몰라서 수집함에만 남음. 형식을 확인하면 읽는 규칙을 추가함 |

결제 직후 알림 예: `카페 4,500원 기록했어요. 오늘 쓸 돈 5,500원 남았어요.`

## 안 될 때
- 기록이 안 생기면: 설정에서 키를 다시 만들고 단축어의 키를 바꾼다(이전 키는 바로 막힘).
- 같은 알림이 2분 안에 두 번 오면 한 번만 기록한다.
