import { EmptyState } from '../../components/states/states'
import { DispatchIcon } from '../../shell/icons'
import { PageHeader } from '../../shell/PageHeader'

export default function DispatchPage() {
  return (
    <>
      <PageHeader title="Dispatch" subtitle="Scheduled deliveries and driver runs" />
      <EmptyState icon={DispatchIcon} title="Nothing scheduled">
        <p>Scheduled deliveries and driver assignments will show here.</p>
      </EmptyState>
    </>
  )
}
