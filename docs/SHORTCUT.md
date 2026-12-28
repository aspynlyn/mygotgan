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

## 2-1. 커플통장을 다른 사람 카드로 쓴 결제(카카오톡)
모임통장을 다른 사람 카드로 쓰면 토스 앱 알림이 아니라 카카오톡 알림톡(토스뱅크 채널)으로 온다. 카카오톡 알림은 친구와 나눈 대화도 같이 오니까, **꼭 단축어에서 먼저 걸러서** 토스뱅크 결제 알림만 보낸다. 거르지 않으면 대화 내용이 서버 수집함에 그대로 쌓인다.

단축어 앱 → 자동화 → `+` → Notification

1. 실행 조건: When I receive a notification from **KakaoTalk**. Notify는 끈다.
2. 동작 **If**: **Notification** 변수 **contains** `[토스뱅크]`. 아래 3~5는 이 If 안에 넣는다.
3. 동작 **Get Contents of URL**: 2의 3과 똑같이(주소, POST, Authorization, `text` = Notification)
4. 동작 **Get Dictionary Value**: Key `message`, Dictionary는 3의 결과
5. 동작 **If**: Dictionary Value **has any value** → **Show Notification**: 본문에 Dictionary Value

## 3. 결제 직후 바로 분류(선택)
처음 보는 가게의 카드 결제면 응답에 `transactionId`와 `choices`(카테고리 이름 → id)가 같이 온다. 2의 6 앞에 아래를 더하면 알림을 받자마자 메뉴에서 카테고리를 고를 수 있다.

1. 동작 **Get Dictionary Value**: Key `choices`, Dictionary는 2-3의 결과
2. 동작 **If**: Dictionary Value **has any value**. 아래 3~7은 이 If 안에 넣는다.
3. 동작 **Choose from List**: 목록은 1의 값(`choices`), 문구 `어디에 넣을까요?`. 메뉴에는 카테고리 이름이 보인다.
4. 동작 **Get Dictionary Value**: Key `transactionId`, Dictionary는 2-3의 결과
5. 동작 **Get Contents of URL**
   - URL, Method(`POST`), Headers는 2-3과 같다
   - Request Body: JSON, Dictionary 필드 `classify` 안에 Text 필드 `transactionId` = 4의 값, `categoryId` = 3의 결과(**Chosen Item**)
6. 동작 **Get Dictionary Value**: Key `message`, Dictionary는 5의 결과
7. 동작 **Show Notification**: 본문에 6의 값

응답 예: `식비로 넣었어요. 다음부터 씨유(CU)에서 결제하면 자동으로 넣을게요.` 같은 이름에 수입 규칙이 이미 있으면 규칙은 바꾸지 않고 `식비로 넣었어요.`만 온다. 메뉴를 닫으면 기록은 미분류로 남고 앱 확인함에서 고르면 된다. 앱에서 먼저 분류했으면 `이미 분류된 기록이에요.`가 온다.

Chosen Item 을 다시 사전에서 찾지 않고 그대로 보낸다. 수집 API는 `categoryId` 에 카테고리 id 가 와도, 메뉴의 카테고리 이름이 와도 같은 카테고리로 받는다. 사전을 Choose from List 에 넣었을 때 Chosen Item 이 이름으로 나오는지 id 로 나오는지는 실기기에서 아직 확인하지 못했다.

## 무엇이 기록되나
먼저 설정 → 내 계좌에서 계좌를 만들어 둔다(기본 계좌 만들기). 알림의 은행 이름과 카드 이름으로 어느 계좌인지 고른다. 토스 생활비통장과 커플통장은 은행이 같아서, 커플통장에 "알림 구분 글"(모임통장 이름처럼 그 통장 알림에만 나오는 글)을 넣어야 토스 입금이 어느 통장 것인지 구분된다. 넣기 전에는 토스 입금이 확인함에 오지 않고 수집함에만 남는다.

| 알림 | 결과 |
|---|---|
| 토스뱅크 카드 결제(토스 앱 알림, 알림톡) | 지출. 체크카드는 생활비 계좌, "알림 구분 글"이 카드 이름에 맞거나 계좌 이름이 카드 이름에 들어 있는 카드(커플통장 카드 등)는 그 계좌. 규칙이 맞으면 카테고리, 아니면 미분류. 커플통장 결제는 커플통장 장부에만 잡힌다 |
| 토스뱅크 카드 결제 취소 | 같은 계좌·금액·가게로 31일 안에 기록한 결제에 취소 표시(합계에서 뺌) |
| 농협 출금(체크카드 결제 포함) | 규칙대로 지출 / 내 계좌로 이동 / 커플통장 입금. 처음 보는 받는 곳은 "확인 필요" |
| 농협·토스 입금 | 방금 기록한 내 계좌 이동(이동 규칙으로 정한 것)의 반대편이면 합침. 규칙이 무시면 기록 안 함. 규칙이 수입 카테고리면 수입. 그 밖에 생활비·월급 계좌 입금은 확인 필요로 기록(확인 전에는 합계에 안 넣음), 다른 계좌 입금이나 어느 계좌인지 짐작만 되는 입금(토스 생활비통장과 커플통장이 둘 다 구분 글이 없을 때)은 수집함에만 남음 |
| 토스에서 사람에게 보낸 송금 | 알림 형식을 아직 몰라서 수집함에만 남음. 형식을 받으면 추가 |
| 토스페이 결제(출금 계좌 \| 가게) | 연결 계좌 은행 알림과 두 번 잡힐 수 있어서 수집함에만 남음 |
| 광고, 모르는 알림 | 수집함에만 남음 |

알림에 잔액이 있으면 그 계좌 잔액도 갱신한다.

결제 직후 알림 예: `카페 4,500원 기록했어요. 오늘 쓸 돈 5,500원 남았어요.`

## 안 될 때
- 기록이 안 생기면: 설정에서 키를 다시 만들고 단축어의 키를 바꾼다(이전 키는 바로 막힘).
- 같은 알림이 2분 안에 두 번 오면 한 번만 기록한다.
