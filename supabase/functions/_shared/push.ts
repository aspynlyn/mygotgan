// 결제 알림(웹 푸시)을 누르면 열 주소. Edge Function(collect)과 단위 테스트가 같이 쓴다.

/** 사람이 골라야 하는 기록(확인 필요, 미분류 지출)이면 확인함을, 아니면 홈을 연다. 커플통장 안 지출은 확인함에 없다. */
export function pushUrl(o: { review: boolean; expense: boolean; categorized: boolean; inCouple: boolean }): string {
  if (o.review || (o.expense && !o.categorized && !o.inCouple)) return '/#/records?inbox=1'
  return '/'
}

/** 확인 필요 입금 알림 문장. 예: "30,000원 입금(홍길동) 확인함에 넣었어요." */
export function depositReviewMessage(amount: number, sender: string): string {
  const who = sender.trim() ? `(${sender.trim()})` : ''
  return `${amount.toLocaleString('ko-KR')}원 입금${who} 확인함에 넣었어요.`
}
