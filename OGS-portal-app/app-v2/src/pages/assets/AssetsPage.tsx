import { EmptyState } from '../../components/states/states'
import { AssetsIcon } from '../../shell/icons'
import { PageHeader } from '../../shell/PageHeader'

export default function AssetsPage() {
  return (
    <>
      <PageHeader title="Assets" subtitle="Cylinders, cages and dollies" />
      <EmptyState icon={AssetsIcon} title="No assets tracked yet">
        <p>Asset custody by customer, with daily rent, will appear here.</p>
      </EmptyState>
    </>
  )
}
