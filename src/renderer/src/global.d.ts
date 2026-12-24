import type { MuseMuxApi } from '../../shared/api'

declare global {
  interface Window {
    musemux: MuseMuxApi
  }
}

export {}
