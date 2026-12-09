/**
 * Entry point for the "v2" Functions codebase (see firebase.json).
 * Region and App Check options come from ./runtime; every function module
 * imports it first. src/region.test.ts guards that every export is in us-east5.
 */
import './runtime'

export { setUserRole } from './setUserRole'
export { createOrder, updateOrderDraft, releaseOrder, previewOrder } from './orders'
export { recordAssetMovement, onAssetMovementCreated, rebuildAssetBalances } from './assets'
export { calculateRent } from './rent'
export { saveCustomer, saveContact, saveLocation, setCustomerPrice } from './customers'
export { saveProduct, saveAssetType } from './catalog'
export { listAppUsers } from './users'
export { scheduleOrder, confirmByPhone } from './dispatch'
export { orderLink, confirmationSweep } from './confirmations'
export { recordDelivery, reviewDelivery, markReadyToBill, getDeliveryFile } from './delivery'
