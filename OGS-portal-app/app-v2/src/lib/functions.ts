/**
 * Lazily loaded Cloud Functions client. Importing this module does not pull
 * firebase/functions into the first bundle; the SDK loads on first call.
 */
import type {
  ConfirmByPhoneRequest,
  GetDeliveryFileRequest,
  GetDeliveryFileResponse,
  MarkReadyToBillRequest,
  OrderActionResponse,
  RecordDeliveryRequest,
  ReviewDeliveryRequest,
  ReviewDeliveryResponse,
  ScheduleOrderRequest,
  ScheduleOrderResponse,
  ListAppUsersResponse,
  PreviewOrderRequest,
  PreviewOrderResponse,
  SaveAssetTypeRequest,
  SaveContactRequest,
  SaveCustomerRequest,
  SaveLocationRequest,
  SaveProductRequest,
  SaveResponse,
  SetCustomerPriceRequest,
  CalculateRentRequest,
  CalculateRentResponse,
  CreateOrderRequest,
  OrderMutationResponse,
  RebuildAssetBalancesRequest,
  RebuildAssetBalancesResponse,
  RecordAssetMovementRequest,
  RecordAssetMovementResponse,
  ReleaseOrderRequest,
  UpdateOrderDraftRequest,
} from '@ogs/shared'
import type { AppRole } from '../auth/roles'
import { useEmulators } from './env'
import { getFirebase } from './firebase'

/**
 * All v2 functions run in us-east5 (functions-v2/src/index.ts). Never use
 * us-central1 here: that region holds the LEGACY functions, including a
 * legacy setUserRole that writes the old `role` claim.
 */
export const V2_FUNCTIONS_REGION = 'us-east5'

async function functionsClient() {
  const { getFunctions, connectFunctionsEmulator, httpsCallable } = await import('firebase/functions')
  const functions = getFunctions(getFirebase().app, V2_FUNCTIONS_REGION)
  if (useEmulators && !connected) {
    connectFunctionsEmulator(functions, '127.0.0.1', 5001)
    connected = true
  }
  return { functions, httpsCallable }
}
let connected = false

export type SetUserRoleInput = ({ uid: string } | { email: string }) & { role: AppRole | null }
export type SetUserRoleResult = {
  uid: string
  email: string | null
  role: AppRole | null
  previousRole: AppRole | null
}

/** Admin-only. Merges the appRole claim; other claims are preserved server-side. */
export async function setUserRole(input: SetUserRoleInput): Promise<SetUserRoleResult> {
  const { functions, httpsCallable } = await functionsClient()
  const call = httpsCallable<SetUserRoleInput, SetUserRoleResult>(functions, 'setUserRole')
  const { data } = await call(input)
  return data
}

async function invoke<Req, Res>(name: string, input: Req): Promise<Res> {
  const { functions, httpsCallable } = await functionsClient()
  const { data } = await httpsCallable<Req, Res>(functions, name)(input)
  return data
}

/**
 * A fresh idempotency key for one user action. Generate it once per action
 * and reuse it on retries: the server applies each requestId at most once.
 */
export function newRequestId(): string {
  return crypto.randomUUID()
}

// Orders (admin/staff). Prices, the delivery-fee line and totals are computed server-side.
export const createOrder = (input: CreateOrderRequest) => invoke<CreateOrderRequest, OrderMutationResponse>('createOrder', input)
export const updateOrderDraft = (input: UpdateOrderDraftRequest) =>
  invoke<UpdateOrderDraftRequest, OrderMutationResponse>('updateOrderDraft', input)
export const releaseOrder = (input: ReleaseOrderRequest) => invoke<ReleaseOrderRequest, OrderMutationResponse>('releaseOrder', input)

// Assets (admin).
export const recordAssetMovement = (input: RecordAssetMovementRequest) =>
  invoke<RecordAssetMovementRequest, RecordAssetMovementResponse>('recordAssetMovement', input)
export const rebuildAssetBalances = (input: RebuildAssetBalancesRequest = {}) =>
  invoke<RebuildAssetBalancesRequest, RebuildAssetBalancesResponse>('rebuildAssetBalances', input)

// Rent preview (admin/staff, read-only).
export const calculateRent = (input: CalculateRentRequest) =>
  invoke<CalculateRentRequest, CalculateRentResponse>('calculateRent', input)

/** Read-only server pricing for the order form: the exact lines and totals createOrder would store. */
export const previewOrder = (input: PreviewOrderRequest) => invoke<PreviewOrderRequest, PreviewOrderResponse>('previewOrder', input)

// Customers (admin/staff). Each change writes an event on the customer.
export const saveCustomer = (input: SaveCustomerRequest) => invoke<SaveCustomerRequest, SaveResponse>('saveCustomer', input)
export const saveContact = (input: SaveContactRequest) => invoke<SaveContactRequest, SaveResponse>('saveContact', input)
export const saveLocation = (input: SaveLocationRequest) => invoke<SaveLocationRequest, SaveResponse>('saveLocation', input)
export const setCustomerPrice = (input: SetCustomerPriceRequest) =>
  invoke<SetCustomerPriceRequest, SaveResponse>('setCustomerPrice', input)

// Catalog (admin).
export const saveProduct = (input: SaveProductRequest) => invoke<SaveProductRequest, SaveResponse>('saveProduct', input)
export const saveAssetType = (input: SaveAssetTypeRequest) => invoke<SaveAssetTypeRequest, SaveResponse>('saveAssetType', input)

// Users with an app role (admin/staff), for pickers and timelines.
export const listAppUsers = () => invoke<Record<string, never>, ListAppUsersResponse>('listAppUsers', {})

// Scheduling, confirmation, delivery and review (workflow steps 2–5).
export const scheduleOrder = (input: ScheduleOrderRequest) => invoke<ScheduleOrderRequest, ScheduleOrderResponse>('scheduleOrder', input)
export const confirmByPhone = (input: ConfirmByPhoneRequest) => invoke<ConfirmByPhoneRequest, OrderActionResponse>('confirmByPhone', input)
/** Admin/staff, or the driver assigned to the order. Photo and signature travel as base64 (resized first). */
export const recordDelivery = (input: RecordDeliveryRequest) => invoke<RecordDeliveryRequest, OrderActionResponse>('recordDelivery', input)
export const reviewDelivery = (input: ReviewDeliveryRequest) => invoke<ReviewDeliveryRequest, ReviewDeliveryResponse>('reviewDelivery', input)
export const markReadyToBill = (input: MarkReadyToBillRequest) => invoke<MarkReadyToBillRequest, OrderActionResponse>('markReadyToBill', input)
export const getDeliveryFile = (input: GetDeliveryFileRequest) => invoke<GetDeliveryFileRequest, GetDeliveryFileResponse>('getDeliveryFile', input)
