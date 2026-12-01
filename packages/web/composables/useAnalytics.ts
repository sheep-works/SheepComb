/**
 * GA4 カスタムイベント送信およびオプトアウト管理用の共通 Composable。
 * プライバシー保護のため、ファイル名・原文・訳文などのコンテンツ情報は送信せず、
 * 機能名・アクション種別・ファイル拡張子などのメタ情報のみを送信します。
 */

export type AnalyticsParams = Record<string, string | number | boolean | undefined>

export const ANALYTICS_OPT_OUT_KEY = 'sheepcomb_analytics_opt_out'
const DEFAULT_GA_MEASUREMENT_ID = 'G-PFT0GHJFSL'

function readOptOutFromStorage(): boolean {
  if (!import.meta.client || typeof window === 'undefined') return false
  try {
    return localStorage.getItem(ANALYTICS_OPT_OUT_KEY) === 'true'
  } catch {
    return false
  }
}

function applyGaDisableFlag(disabled: boolean) {
  if (!import.meta.client || typeof window === 'undefined') return
  let measurementId = DEFAULT_GA_MEASUREMENT_ID
  try {
    const config = useRuntimeConfig()
    measurementId = (config.public.gaMeasurementId as string) || DEFAULT_GA_MEASUREMENT_ID
  } catch {
    // fallback to default ID
  }
  ;(window as any)[`ga-disable-${measurementId}`] = disabled
}

function sendGtagEvent(eventName: string, params: AnalyticsParams) {
  if (!import.meta.client || typeof window === 'undefined' || typeof window.gtag !== 'function') {
    return
  }
  if (readOptOutFromStorage()) {
    return
  }
  const cleaned: Record<string, string | number | boolean> = {}
  for (const [key, val] of Object.entries(params)) {
    if (val !== undefined) {
      cleaned[key] = val
    }
  }
  window.gtag('event', eventName, cleaned)
}

export function useAnalytics() {
  const isOptOutState = useState<boolean>('analytics-opt-out', () => readOptOutFromStorage())

  const isAnalyticsOptedOut = computed({
    get: () => isOptOutState.value,
    set: (val: boolean) => {
      isOptOutState.value = val
      if (import.meta.client) {
        try {
          localStorage.setItem(ANALYTICS_OPT_OUT_KEY, String(val))
        } catch {
          // ignore
        }
        applyGaDisableFlag(val)
      }
    },
  })

  /**
   * ツール機能の実行イベントを送信
   */
  const trackToolExecute = (tool: string, action: string, params: AnalyticsParams = {}) => {
    if (isOptOutState.value) return
    sendGtagEvent('tool_execute', {
      tool,
      action,
      ...params,
    })
  }

  /**
   * 成果物のエクスポート・ダウンロード・コピーイベントを送信
   */
  const trackToolExport = (tool: string, format: string, params: AnalyticsParams = {}) => {
    if (isOptOutState.value) return
    sendGtagEvent('tool_export', {
      tool,
      format,
      ...params,
    })
  }

  return {
    isAnalyticsOptedOut,
    trackToolExecute,
    trackToolExport,
  }
}
