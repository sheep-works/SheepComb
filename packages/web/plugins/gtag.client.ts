declare global {
  interface Window {
    dataLayer: any[]
    gtag: (...args: any[]) => void
  }
}

import { getPageTitle } from '~/utils/title'

export default defineNuxtPlugin((nuxtApp) => {
  const config = useRuntimeConfig()
  const measurementId = (config.public.gaMeasurementId as string) || 'G-PFT0GHJFSL'

  if (typeof window === 'undefined') return

  // gtag を arguments を渡す標準形式で初期化（未定義時のフォールバック）
  window.dataLayer = window.dataLayer || []
  if (typeof window.gtag !== 'function') {
    window.gtag = function () {
      window.dataLayer.push(arguments)
    }
  }

  // 初回ロードおよび SPA ページ遷移時の page_view イベント送信
  const router = useRouter()

  const sendPageView = (to: Parameters<Parameters<typeof router.afterEach>[0]>[0]) => {
    try {
      if (
        localStorage.getItem('sheepcomb_analytics_opt_out') === 'true' ||
        (window as any)[`ga-disable-${measurementId}`] === true
      ) {
        return
      }
    } catch {
      // ignore
    }
    const title = getPageTitle(to)
    nextTick(() => {
      window.gtag('event', 'page_view', {
        page_title: title,
        page_location: window.location.href,
        page_path: to.fullPath,
        send_to: measurementId,
      })
    })
  }

  // 初回マウント完了後にタイトルが確定してから page_view を送信
  nuxtApp.hook('app:mounted', () => {
    sendPageView(router.currentRoute.value)
  })

  let isInitialRoute = true
  router.afterEach((to) => {
    if (isInitialRoute) {
      isInitialRoute = false
      return
    }
    sendPageView(to)
  })

  return {
    provide: {
      gtag: window.gtag,
    },
  }
})
