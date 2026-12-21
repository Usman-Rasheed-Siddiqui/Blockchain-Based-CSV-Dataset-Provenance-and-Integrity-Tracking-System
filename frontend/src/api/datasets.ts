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
}

export interface MyDataset {
  id: number
  name: string
  description: string
  file_hash: string
  row_count: number
  status: 'active' | 'revoked'
  registered_at: string
  parent_id: number | null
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
  input: { name: string; description: string; parentHash?: string },
): Promise<Registered> {
  const form = fileForm(file, input.parentHash)
  form.append('name', input.name)
  form.append('description', input.description)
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
