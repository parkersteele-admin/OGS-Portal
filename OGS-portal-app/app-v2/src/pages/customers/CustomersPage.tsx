import { EmptyState } from '../../components/states/states'
import { CustomersIcon } from '../../shell/icons'
import { PageHeader } from '../../shell/PageHeader'

export default function CustomersPage() {
  return (
    <>
      <PageHeader title="Customers" subtitle="Accounts, contacts, locations and onboarding" />
      <EmptyState icon={CustomersIcon} title="No customers to show">
        <p>Customer accounts, contacts, delivery locations and onboarding status will be listed here.</p>
      </EmptyState>
    </>
  )
}
