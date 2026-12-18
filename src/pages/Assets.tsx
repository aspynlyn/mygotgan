import { Card, Empty, Page } from '../components/ui'

export function Assets() {
  return (
    <Page title="자산">
      <Card>
        <Empty>
          계좌와 순자산 흐름은 아직 준비 중이에요.
          <br />월말 정산 다음에 만들 거예요.
        </Empty>
      </Card>
    </Page>
  )
}
