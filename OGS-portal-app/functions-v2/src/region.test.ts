import { describe, expect, it } from 'vitest'
import * as fns from './index'

describe('every v2 function deploys to us-east5', () => {
  const entries = Object.entries(fns).filter(([, v]) => typeof v === 'function' && '__endpoint' in (v as object))

  it('exports the expected functions', () => {
    expect(entries.map(([k]) => k).sort()).toEqual(
      [
        'calculateRent',
        'createOrder',
        'listAppUsers',
        'onAssetMovementCreated',
        'previewOrder',
        'rebuildAssetBalances',
        'recordAssetMovement',
        'releaseOrder',
        'saveAssetType',
        'saveContact',
        'saveCustomer',
        'saveLocation',
        'saveProduct',
        'setCustomerPrice',
        'setUserRole',
        'updateOrderDraft',
      ],
    )
  })

  it.each(entries)('%s is in us-east5 (never us-central1, where the legacy functions live)', (_name, fn) => {
    const endpoint = (fn as unknown as { __endpoint: { region?: string[] } }).__endpoint
    expect(endpoint.region).toEqual(['us-east5'])
  })
})
