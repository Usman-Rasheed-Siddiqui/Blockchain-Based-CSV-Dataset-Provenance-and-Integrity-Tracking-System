import axios from 'axios'
import { api } from './client'

// The calls the Register and Verify pages make to our Django API.

// A short description of a dataset, as the API sends it.
export interface DatasetSummary {
  file_hash: string
  name: string
  owner_name: string
  mine: boolean
  registered_at: string
  percent?: number // how much of the uploaded file's rows it shares
  version?: number // v1, v2, ... inside its version family
}

// What would happen if this file were registered?
//   new               -> it is an independent dataset
//   version           -> it will be a new version. `original` is v1 of the family and
//                        `parent` is the version it is closest to (it is based on that one)
//   version_required  -> too similar to `match`: it MUST be a version. `original` is v1
//                        of the matching family
//   duplicate         -> this exact file is already registered (`existing`)
export type CheckStatus = 'new' | 'version' | 'version_required' | 'duplicate'

export interface CheckResult {
  file_hash: string
  row_count: number
  unique_rows: number
  status: CheckStatus
  can_register: boolean
  match?: DatasetSummary
  parent?: DatasetSummary
  original?: DatasetSummary
  existing?: DatasetSummary
  next_version?: number // the version number a new version will get
  rows_public_allowed?: boolean // for a version: did v1 allow "others may see which rows changed"?
}

export interface MyDataset {
  id: number
  name: string
  description: string
  file_hash: string
  row_count: number
  status: 'active' | 'revoked'
  revoked_at: string | null
  revoke_reason: string
  registered_at: string
  parent_id: number | null
  rows_public: boolean
}

export interface Registered extends MyDataset {
  tx_hash: string
  block_number: number
  version: number | null // null for an independent dataset
}

export interface VersionItem {
  version: number
  file_hash: string
  name: string
  owner_name: string
  mine: boolean
  registered_at: string
  based_on: number | null
  status: 'active' | 'revoked'
  is_this: boolean
  rows_public: boolean
  // how this version differs from v1 (null for v1 itself); counts only
  change: { shared: number; added: number; removed: number; percent: number } | null
  can_see_changes: boolean // may the signed-in person (or visitor) open the row-by-row view?
}

export interface VersionInfo {
  version: number
  total: number
  versions: VersionItem[]
}

function fileForm(file: File, parentHash?: string): FormData {
  const form = new FormData()
  form.append('file', file) // the server reads it once and never stores it
  if (parentHash) form.append('parent_hash', parentHash)
  return form
}

export async function checkDataset(file: File, parentHash?: string): Promise<CheckResult> {
  const res = await api.post<CheckResult>('/datasets/check/', fileForm(file, parentHash))
  return res.data
}

export async function registerDataset(
  file: File,
  input: { name: string; description: string; parentHash?: string; rowsPublic?: boolean },
): Promise<Registered> {
  const form = fileForm(file, input.parentHash)
  form.append('name', input.name)
  form.append('description', input.description)
  if (input.rowsPublic) form.append('rows_public', 'true')
  const res = await api.post<{ dataset: Omit<Registered, 'version'>; version: number | null }>('/datasets/', form)
  return { ...res.data.dataset, version: res.data.version }
}

export async function myDatasets(): Promise<MyDataset[]> {
  const res = await api.get<{ datasets: MyDataset[] }>('/datasets/mine/')
  return res.data.datasets
}

// Public: no login needed. Returns null when we have no record of the dataset.
export async function datasetVersions(fileHash: string): Promise<VersionInfo | null> {
  try {
    const res = await api.get<VersionInfo>(`/datasets/${fileHash}/versions/`)
    return res.data
  } catch (e) {
    if (axios.isAxiosError(e) && e.response?.status === 404) return null
    throw e
  }
}

// ---- row details ----

// The public row list of a dataset (only when its owner allowed it).
export interface PublicRows {
  salt: string
  merkle_root: string
  row_count: number
  hashes: string[]
}

export async function publicRows(fileHash: string): Promise<PublicRows | 'not_public' | null> {
  try {
    const res = await api.get<PublicRows>(`/datasets/${fileHash}/rows/`)
    return res.data
  } catch (e) {
    if (axios.isAxiosError(e)) {
      if (e.response?.status === 404) return null
      if (e.response?.status === 403) return 'not_public'
    }
    throw e
  }
}

// For the owner of v1 only: how a version differs from the original.
export interface VersionChanges {
  version: number
  name: string
  original_name: string
  shared: number
  percent: number
  added_count: number
  removed_count: number
  added_rows: number[]
  removed_rows: number[]
  truncated: boolean
}

export async function versionChanges(fileHash: string): Promise<VersionChanges> {
  const res = await api.get<VersionChanges>(`/datasets/${fileHash}/changes/`)
  return res.data
}

// Withdraw one of your datasets (with a reason), or bring it back. The record stays on the
// blockchain either way, and every revoke and reinstate is kept in its history.
export async function revokeDataset(fileHash: string, reason: string): Promise<MyDataset> {
  const res = await api.post<{ dataset: MyDataset }>(`/datasets/${fileHash}/revoke/`, { reason })
  return res.data.dataset
}

export async function reinstateDataset(fileHash: string): Promise<MyDataset> {
  const res = await api.post<{ dataset: MyDataset }>(`/datasets/${fileHash}/reinstate/`)
  return res.data.dataset
}
