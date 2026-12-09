import { EmptyState } from '../../components/states/states'
import { BillingIcon } from '../../shell/icons'
import { PageHeader } from '../../shell/PageHeader'

export default function BillingPage() {
  return (
    <>
      <PageHeader title="Billing" subtitle="Monthly QuickBooks invoices and payment status" />
      <EmptyState icon={BillingIcon} title="No invoices yet">
        <p>Monthly batched invoices per customer, and payment status synced from QuickBooks, will appear here.</p>
      </EmptyState>
    </>
  )
}
