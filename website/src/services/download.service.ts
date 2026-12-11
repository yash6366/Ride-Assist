import { apiRequest } from './api'

/** Backend: GET /website/release */
export type ReleaseMetadata = {
  version?: string
  downloadUrl?: string
  fileSize?: string
  releaseDate?: string
  minAndroidVersion?: string
  checksum?: string
}

export function getReleaseMetadata(signal?: AbortSignal) {
  return apiRequest<ReleaseMetadata>('/website/release', { signal })
}
