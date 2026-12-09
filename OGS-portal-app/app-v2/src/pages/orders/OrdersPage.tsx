import { EmptyState } from '../../components/states/states'
import { OrdersIcon } from '../../shell/icons'
import { PageHeader } from '../../shell/PageHeader'

export default function OrdersPage() {
  return (
    <>
      <PageHeader title="Orders" subtitle="Open, scheduled and delivered orders" />
      <EmptyState icon={OrdersIcon} title="No orders yet">
        <p>Orders will appear here once order entry and the 2026 QuickBooks import are connected.</p>
      </EmptyState>
    </>
  )
}
