<script setup lang="ts">
/**
 * web/pages/shuttle/manage.vue
 * 解析済みデータ（ShWvData）の管理・QAチェック・分割・エクスポートを行う画面。
 */
definePageMeta({
  title: 'Manage & QA (データ管理・検証)',
  icon: 'settings',
})
import { ref, computed, onMounted } from 'vue'
import { FileUp, Download, Scissors, Merge, FileText, FileJson, Trash2, Settings2, ShieldCheck, AlertTriangle, CheckCircle2, Filter, Sparkles, ArrowLeftRight, Copy, RefreshCw, Code2, Minimize2, ChevronsLeft, ChevronsRight, ChevronsDownUp, ChevronsUpDown } from 'lucide-vue-next'
import { useShuttleStore } from '../../stores/shuttleStore'
import { FileIO } from '../../utils/fileIO'
import { initWasm, getWasm } from '../../utils/wasm'
import { restorePlaceholders } from '@sheep-family/core'
import JsonViewer from '../../components/JsonViewer.vue'
import AppCardCollapse from '../../components/common/AppCardCollapse.vue'
import ManualLink from '../../components/ManualLink.vue'
import type { QaConfig, QaIssue, QaIssueType } from '@sheep-family/types'
import { useI18n } from 'vue-i18n'
import { useAnalytics } from '../../composables/useAnalytics'

const store = useShuttleStore()
const { t } = useI18n()
const { trackToolExecute, trackToolExport } = useAnalytics()

const MANUAL_URL_MANAGE = 'https://lambuage.com/sheep-comb/02_steps_desc.html#%E3%82%B9%E3%83%86%E3%83%83%E3%83%95%E3%82%9A-5-%E3%83%86%E3%82%99%E3%83%BC%E3%82%BF%E3%81%AE%E5%88%86%E5%89%B2%E3%81%A8%E7%AE%A1%E7%90%86-%E7%AE%A1%E7%90%86%E3%83%98%E3%82%9A%E3%83%BC%E3%82%B7%E3%82%99'

const isSidebarCollapsed = ref(false)

const toggleSidebar = () => {
  isSidebarCollapsed.value = !isSidebarCollapsed.value
  if (import.meta.client) {
    try {
      localStorage.setItem('sheepcomb_manage_sidebar_collapsed', String(isSidebarCollapsed.value))
    } catch {
      // ignore
    }
  }
}

onMounted(() => {
  if (import.meta.client) {
    try {
      const saved = localStorage.getItem('sheepcomb_manage_sidebar_collapsed')
      if (saved !== null) {
        isSidebarCollapsed.value = saved === 'true'
      }
    } catch {
      // ignore
    }
  }
})

// UI 状態
const fileInput = ref<HTMLInputElement | null>(null)
const jsonlInput = ref<HTMLInputElement | null>(null)
const splitLength = ref(2000)
const chunkLength = ref(2000)

const activeTab = ref<'viewer' | 'qa'>('viewer')

// 折り畳み状態
const isUploadOpen = ref(true)
const isEditOpen = ref(false)
const isTbOpen = ref(false)
const isQaOpen = ref(false)
const isSplitOpen = ref(false)
const isExportOpen = ref(false)

const hasAnyCardOpen = computed(() =>
  isUploadOpen.value || isEditOpen.value || isTbOpen.value || isQaOpen.value || isSplitOpen.value || isExportOpen.value
)

const toggleAllCards = () => {
  const next = !hasAnyCardOpen.value
  isUploadOpen.value = next
  isEditOpen.value = next
  isTbOpen.value = next
  isQaOpen.value = next
  isSplitOpen.value = next
  isExportOpen.value = next
}

// QA 状態
const qaConfig = ref<QaConfig>({
  check_numbers: true,
  check_tags: true,
  check_terms: true,
  check_consistency: true,
  check_unmodified_pe: true,
})
const qaIssues = ref<QaIssue[]>([])
const hasRunQa = ref(false)
const selectedIssueFilter = ref<QaIssueType | 'ALL'>('ALL')

const isProcessing = computed(() => store.isLoading)
const statusMsg = computed(() => store.statusMsg)
const hasData = computed(() => store.hasData)

const handleFileDrop = async (e: DragEvent) => {
  e.preventDefault()
  const file = e.dataTransfer?.files[0]
  if (file) await loadFile(file)
}

const handleFileSelect = async (e: Event) => {
  const target = e.target as HTMLInputElement
  const file = target.files?.[0]
  if (file) await loadFile(file)
}

/**
 * ファイルの読み込み処理（ストアに保存）
 */
async function loadFile(file: File) {
  try {
    store.setStatus(t('shuttle.manage.msg_loading'), 'info')
    const text = await file.text()
    const data = JSON.parse(text)
    await store.loadShwvData(data, file.name)
    store.setStatus(t('shuttle.manage.msg_read_complete', { count: store.shwvUnitCount }), 'success')
    // 新しいデータを読み込んだら QA 結果をリセット & セクションを展開
    qaIssues.value = []
    hasRunQa.value = false
    isEditOpen.value = true
    isExportOpen.value = true
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e)
    store.setStatus(t('shuttle.manage.msg_error', { msg }), 'error')
  }
}

// --- QA チェック処理 ---
function doRunQa() {
  if (!store.hasData) return
  qaIssues.value = store.runQa(qaConfig.value)
  hasRunQa.value = true
  activeTab.value = 'qa'
  trackToolExecute('manage', 'run_qa', { issue_count: qaIssues.value.length })
  if (qaIssues.value.length === 0) {
    store.setStatus('QAチェック完了: 問題は検出されませんでした', 'success')
  } else {
    store.setStatus(`QAチェック完了: ${qaIssues.value.length} 件の問題が検出されました`, 'info')
  }
}

function doExportQaReport() {
  if (qaIssues.value.length === 0) return
  FileIO.downloadJson(qaIssues.value, 'qa_issues.json')
  trackToolExport('manage', 'qa_report_json', { issue_count: qaIssues.value.length })
  store.setStatus('qa_issues.json をエクスポートしました', 'success')
}

// カテゴリ別集計
const qaCounts = computed(() => {
  const counts: Record<string, number> = { Number: 0, Tag: 0, Term: 0, Consistency: 0, UnmodifiedPe: 0 }
  for (const issue of qaIssues.value) {
    counts[issue.issue_type] = (counts[issue.issue_type] || 0) + 1
  }
  return counts
})

// フィルタ済み Issue リスト
const filteredQaIssues = computed(() => {
  if (selectedIssueFilter.value === 'ALL') {
    return qaIssues.value
  }
  return qaIssues.value.filter(issue => issue.issue_type === selectedIssueFilter.value)
})

// ユニット参照用ヘルパー（プレースホルダーを元のタグに復元してプレビュー）
function getUnitText(idx: number) {
  if (!store.data?.body.units) return null
  const u = store.data.body.units.find(unit => unit.idx === idx)
  if (!u) return null
  return {
    src: restorePlaceholders(u.src, u.placeholders),
    tgt: restorePlaceholders(u.tgt, u.placeholders),
  }
}

// --- エクスポート処理 ---

/** ShWvData 形式として保存 (SheepWeave 互換 project.json) */
function doExportShwv() {
  if (!store.hasData || !store.data) return
  FileIO.downloadJson(store.data, 'project.json')
  trackToolExport('manage', 'shwv_json')
  store.setStatus('project.json (ShWvData) をエクスポートしました', 'success')
}

/** JSON (src/tgt ペア) として保存 */
function doExportJson() {
  if (!store.hasData) return
  const jsonStr = store.getManagedData('UNITS')
  FileIO.downloadJson(JSON.parse(jsonStr), 'export.json')
  trackToolExport('manage', 'json')
  store.setStatus(t('shuttle.manage.msg_export_json'), 'success')
}

/** CSV として保存 */
function doExportCsv() {
  if (!store.hasData) return
  const csv = store.getManagedData('CSV')
  FileIO.downloadCsv(csv, 'export.csv')
  trackToolExport('manage', 'csv')
  store.setStatus(t('shuttle.manage.msg_export_csv'), 'success')
}

/** 翻訳メモリー (TM) 形式として保存 */
function doExportTm() {
  if (!store.hasData) return
  const tmStr = store.getManagedData('TMS')
  FileIO.downloadJson(JSON.parse(tmStr), 'export_tm.json')
  trackToolExport('manage', 'tm_json')
  store.setStatus(t('shuttle.manage.msg_export_tm'), 'success')
}

/** 用語集 (TB) 形式として保存 */
function doExportTb() {
  if (!store.hasData) return
  const tbStr = store.getManagedData('TBS')
  FileIO.downloadJson(JSON.parse(tbStr), 'export_tb.json')
  trackToolExport('manage', 'tb_json')
  store.setStatus(t('shuttle.manage.msg_export_tb'), 'success')
}

/** 元のファイル単位に分割して保存 */
function doSplitByFile() {
  if (!store.data) return
  const result = store.shuttle.manager.splitByFile(store.data)
  result.forEach((pairs, name) => {
    FileIO.downloadJson(pairs, name)
  })
  trackToolExport('manage', 'split_by_file_json', { file_count: result.size })
  store.setStatus(t('shuttle.manage.msg_split_files', { count: result.size }), 'success')
}

/** 文字数制限に基づいて分割して保存 */
function doSplitByLength() {
  if (!store.data) return
  const result = store.shuttle.manager.splitByLength(store.data, splitLength.value)
  result.forEach((pairs, name) => {
    FileIO.downloadJson(pairs, `chunk_${name}.json`)
  })
  trackToolExport('manage', 'split_by_length_json', { file_count: result.size })
  store.setStatus(t('shuttle.manage.msg_split_chunks', { count: result.size }), 'success')
}

/** JSONL としてエクスポート */
function doExportJsonl() {
  if (!store.hasData) return
  const jsonl = store.getManagedData('JSONL')
  FileIO.download(jsonl, 'export.jsonl')
  trackToolExport('manage', 'jsonl')
  store.setStatus(t('shuttle.manage.msg_export_jsonl'), 'success')
}

/** 分割 JSONL としてエクスポート */
function doChunkJsonl() {
  if (!store.data) return
  const chunkedJsonl = store.shuttle.manager.chunkJsonl(store.data, chunkLength.value)
  FileIO.download(chunkedJsonl, 'chunked.jsonl')
  trackToolExport('manage', 'chunked_jsonl')
  store.setStatus(t('shuttle.manage.msg_export_jsonl_chunked'), 'success')
}

/** 外部の JSONL ファイルを読み込んで、現在のデータの訳文を更新 */
async function doUpdateFromJsonl(e: Event) {
  const target = e.target as HTMLInputElement
  const file = target.files?.[0]
  if (!file || !store.data) return

  try {
    const text = await file.text()
    store.updateFromJsonl(text)
    store.setStatus(t('shuttle.manage.msg_update_jsonl'), 'success')
  } catch (e: any) {
    store.setStatus(t('shuttle.manage.msg_update_error', { msg: e.message }), 'error')
  }
}

// --- pre / tgt 一括操作 ---
function handleSwapPreTgt() {
  if (!store.hasData) return
  if (!confirm('全ユニットの pre (機械翻訳/下訳) と tgt (訳文) を入れ替えますか？')) return
  const count = store.swapPreTgt()
  store.setStatus(`⇄ ${count} 件のユニットで pre と tgt を入れ替えました`, 'success')
}

function handleClearField(field: 'pre' | 'tgt') {
  if (!store.hasData) return
  const label = field === 'pre' ? 'pre (機械翻訳/下訳)' : 'tgt (訳文)'
  if (!confirm(`全ユニットの ${label} をクリア（空文字に）しますか？この操作は元に戻せません。`)) return
  const count = store.clearField(field)
  store.setStatus(`🗑️ ${count} 件のユニットで ${label} をクリアしました`, 'success')
}

function handleCopyField(from: 'pre' | 'tgt', to: 'pre' | 'tgt') {
  if (!store.hasData) return
  const fromLabel = from === 'pre' ? 'pre (機械翻訳/下訳)' : 'tgt (訳文)'
  const toLabel = to === 'pre' ? 'pre (機械翻訳/下訳)' : 'tgt (訳文)'
  if (!confirm(`全ユニットで ${fromLabel} の内容を ${toLabel} に上書きコピーしますか？`)) return
  const count = store.copyField(from, to, true)
  store.setStatus(`📋 ${count} 件のユニットで ${fromLabel} を ${toLabel} にコピーしました`, 'success')
}

// --- タグ加工・再解析 ---
const isReanalyzing = ref(false)

function handleRestoreHtmlTags() {
  if (!store.hasData) return
  if (!confirm('全ユニットのプレースホルダーと &lt;/&gt; を元のHTMLタグに復元しますか？\n※この操作は元に戻せず、元のファイル形式へのビルドはできなくなります（必要に応じて先にJSON/ShWvでバックアップしてください）。')) return
  const count = store.restoreHtmlTags()
  trackToolExecute('manage', 'restore_html_tags', { updated_count: count })
  store.setStatus(`🏷️ ${count} 件のユニットでHTMLタグを復元しました`, 'success')
}

function handleMinimizeSheepTags() {
  if (!store.hasData) return
  if (!confirm('全ユニットで2個以上連続する {@N} を {@*N} に最小化しますか？\n※この操作は元に戻せず、元のファイル形式へのビルドはできなくなります（必要に応じて先にJSON/ShWvでバックアップしてください）。')) return
  const count = store.minimizeSheepTags()
  trackToolExecute('manage', 'minimize_sheep_tags', { updated_count: count })
  store.setStatus(`✂️ ${count} 件のユニットでSheepタグを最小化しました`, 'success')
}

async function handleReanalyze() {
  if (!store.hasData || isReanalyzing.value) return
  isReanalyzing.value = true
  try {
    const wasmReady = await initWasm()
    const wasm = wasmReady ? getWasm() : null
    await store.analyze(wasm?.analyze_all)
    trackToolExecute('manage', 'reanalyze', { unit_count: store.shwvUnitCount })
    store.setStatus('🔄 現在のデータで再解析を完了しました', 'success')
  } catch (err: any) {
    store.setStatus(`再解析エラー: ${err?.message || err}`, 'error')
  } finally {
    isReanalyzing.value = false
  }
}

// --- 用語 (TB) 一括置換処理 ---
const termMatchWholeWord = ref(true)

function doApplyTerms() {
  if (!store.hasData || !store.data) return
  const count = store.applyTerms({
    targetField: 'tgt',
    fallbackToSrc: true,
    matchWholeWord: termMatchWholeWord.value
  })
  trackToolExecute('manage', 'apply_terms', { updated_count: count })
  if (count > 0) {
    store.setStatus(`${count} 件のセグメントにTB用語を反映しました`, 'success')
  } else {
    store.setStatus('適用可能なTB用語が見つからないか、置換対象セグメントがありませんでした', 'info')
  }
}

function doClear() {
  store.clear()
  qaIssues.value = []
  hasRunQa.value = false
  isUploadOpen.value = true
  isEditOpen.value = false
  isTbOpen.value = false
  isQaOpen.value = false
  isSplitOpen.value = false
  isExportOpen.value = false
  store.setStatus(t('shuttle.manage.msg_cleared'), 'info')
}
</script>

<template>
  <div class="manage-view">
    <div class="shuttle-layout" :class="{ 'sidebar-collapsed': isSidebarCollapsed }">
      <!-- Sidebar: Actions -->
      <aside class="sidebar" :class="{ 'collapsed': isSidebarCollapsed }">
        <!-- 最小化（折りたたみ）表示 -->
        <div
          v-if="isSidebarCollapsed"
          class="sidebar-mini"
          @click="toggleSidebar"
          :title="t('tools.batch.expand_sidebar') || 'サイドバーを展開'"
        >
          <button
            type="button"
            class="btn-toggle-sidebar mini-toggle"
            @click.stop="toggleSidebar"
            :title="t('tools.batch.expand_sidebar') || 'サイドバーを展開'"
            aria-label="Expand sidebar"
          >
            <ChevronsRight :size="16" />
          </button>
          <div class="mini-title-wrapper">
            <span class="mini-title">Manage</span>
          </div>
          <div
            v-if="hasData"
            class="mini-badge"
            :title="t('shuttle.manage.segments', { count: store.shwvUnitCount })"
          >
            {{ store.shwvUnitCount }}
          </div>
        </div>

        <!-- 展開時のサイドバー -->
        <div v-show="!isSidebarCollapsed" class="sidebar-full">
          <div class="sidebar-header-bar">
            <div class="sidebar-title-wrapper">
              <Settings2 :size="15" class="header-icon" />
              <span class="sidebar-title">Manage & QA</span>
            </div>
            <div class="sidebar-header-actions">
              <button
                type="button"
                class="btn-toggle-sidebar"
                @click="toggleAllCards"
                :title="hasAnyCardOpen ? t('common.collapse_all') : t('common.expand_all')"
                :aria-label="hasAnyCardOpen ? t('common.collapse_all') : t('common.expand_all')"
              >
                <ChevronsDownUp v-if="hasAnyCardOpen" :size="15" />
                <ChevronsUpDown v-else :size="15" />
              </button>
              <button
                type="button"
                class="btn-toggle-sidebar"
                @click="toggleSidebar"
                :title="t('tools.batch.collapse_sidebar') || 'サイドバーを折りたたむ'"
                aria-label="Collapse sidebar"
              >
                <ChevronsLeft :size="16" />
              </button>
            </div>
          </div>
        <!-- 1. ShWvData 読み込み Card -->
        <AppCardCollapse v-model:open="isUploadOpen" :title="t('shuttle.manage.title_load', 'ShWvData 読み込み')">
          <template #header>
            <div class="card-title-group">
              <FileUp :size="16" class="header-icon" />
              <h2 class="card-title">{{ t('shuttle.manage.title_load', 'ShWvData 読み込み') }}</h2>
            </div>
          </template>
          <template #actions>
            <span v-if="hasData" class="badge-mini badge-pass">
              {{ store.shwvUnitCount }}
            </span>
          </template>

          <div v-if="!hasData" class="drop-zone" @drop="handleFileDrop" @dragover.prevent @click="fileInput?.click()">
            <FileUp :size="24" class="drop-icon" />
            <p>{{ t('shuttle.manage.drop_json', 'ShWvData (.json) をドロップ') }}</p>
            <input type="file" ref="fileInput" hidden accept=".json" @change="handleFileSelect" />
          </div>
          <div v-else class="loaded-info">
            <div class="loaded-label">{{ t('shuttle.manage.active_data', 'ACTIVE DATA') }}</div>
            <div class="loaded-count">{{ t('shuttle.manage.segments', { count: store.shwvUnitCount }) }}</div>
            <button class="btn-clear-full" @click="doClear">
              <Trash2 :size="14" /> {{ t('shuttle.manage.btn_clear', 'クリア') }}
            </button>
          </div>
        </AppCardCollapse>

        <!-- 2. セグメント一括編集 (pre / tgt) Card -->
        <AppCardCollapse v-model:open="isEditOpen" title="セグメント一括編集 (pre/tgt)">
          <template #header>
            <div class="card-title-group">
              <ArrowLeftRight :size="16" class="header-icon" style="color: #10b981;" />
              <h2 class="card-title">セグメント一括編集</h2>
            </div>
          </template>
          <template #actions>
            <span v-if="hasData" class="badge-mini badge-pass">
              {{ store.shwvUnitCount }}
            </span>
          </template>

          <div class="action-list">
            <div style="font-size: 0.75rem; color: var(--text-muted); line-height: 1.4;">
              pre (機械翻訳/下訳) 列と tgt (訳文) 列の一括操作を行います。
            </div>
            <div class="action-grid" style="grid-template-columns: 1fr; gap: 6px;">
              <button class="action-btn" @click="handleSwapPreTgt" :disabled="!hasData" title="pre と tgt のテキストを相互に入れ替えます">
                <ArrowLeftRight :size="15" /> pre と tgt を入れ替え (Swap)
              </button>
              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px;">
                <button class="action-btn" @click="handleClearField('pre')" :disabled="!hasData" title="全ユニットの pre を空にします">
                  <Trash2 :size="15" /> pre をクリア
                </button>
                <button class="action-btn" @click="handleClearField('tgt')" :disabled="!hasData" title="全ユニットの tgt を空にします">
                  <Trash2 :size="15" /> tgt をクリア
                </button>
              </div>
              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px;">
                <button class="action-btn" @click="handleCopyField('pre', 'tgt')" :disabled="!hasData" title="pre のテキストを tgt に上書きコピーします">
                  <Copy :size="15" /> pre → tgt コピー
                </button>
                <button class="action-btn" @click="handleCopyField('tgt', 'pre')" :disabled="!hasData" title="tgt のテキストを pre に上書きコピーします">
                  <Copy :size="15" /> tgt → pre コピー
                </button>
              </div>
            </div>

            <div style="font-size: 0.75rem; color: var(--text-muted); line-height: 1.4; margin-top: 8px; padding-top: 8px; border-top: 1px solid var(--border);">
              タグの復元・最小化（チェック用加工）や現在のデータでの再解析を行います。
            </div>
            <div class="action-grid" style="grid-template-columns: 1fr; gap: 6px;">
              <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px;">
                <button class="action-btn" @click="handleRestoreHtmlTags" :disabled="!hasData" title="プレースホルダーと &lt;/&gt; を元のHTMLタグに復元します（ビルド不可）">
                  <Code2 :size="15" /> HTMLタグを復元
                </button>
                <button class="action-btn" @click="handleMinimizeSheepTags" :disabled="!hasData" title="2個以上連続する {@N} を {@*N} に短縮します（ビルド不可）">
                  <Minimize2 :size="15" /> Sheepタグ最小化
                </button>
              </div>
              <button class="action-btn" @click="handleReanalyze" :disabled="!hasData || isReanalyzing" title="現在のテキスト状態でTM/TB・類似度を再解析します">
                <RefreshCw :size="15" :class="{ spin: isReanalyzing }" /> {{ isReanalyzing ? '再解析中...' : '現在のデータで再解析' }}
              </button>
            </div>
          </div>
        </AppCardCollapse>

        <!-- 3. 用語 (TB) 一括反映 Card -->
        <AppCardCollapse v-model:open="isTbOpen" title="用語 (TB) 一括反映">
          <template #header>
            <div class="card-title-group">
              <Sparkles :size="16" class="header-icon" style="color: #60a5fa;" />
              <h2 class="card-title">用語 (TB) 一括反映</h2>
            </div>
          </template>

          <div class="action-list">
            <div style="font-size: 0.75rem; color: var(--text-muted); line-height: 1.4;">
              漢字衝突を防ぐ2段階マーカー置換でTB用語を一括反映します（tgt → pre → src の順でテキストを取得し、tgt に格納）。
            </div>
            <div>
              <label class="checkbox-label" style="display: flex; align-items: center; gap: 6px; cursor: pointer; font-size: 0.78rem; color: var(--text-secondary);">
                <input type="checkbox" v-model="termMatchWholeWord" style="accent-color: var(--accent);" />
                <span>単語境界を考慮 (英単語の部分一致防止)</span>
              </label>
            </div>
            <button class="action-btn" @click="doApplyTerms" :disabled="!hasData" style="width: 100%; justify-content: center; background: rgba(59, 130, 246, 0.12); color: #60a5fa; border-color: rgba(59, 130, 246, 0.3);">
              <Sparkles :size="16" /> TB用語を一括反映
            </button>
          </div>
        </AppCardCollapse>

        <!-- 4. QA (品質チェック) Card -->
        <AppCardCollapse v-model:open="isQaOpen" :title="'QA (品質チェック)'">
          <template #header>
            <div class="card-title-group">
              <ShieldCheck :size="16" class="header-icon" style="color: var(--accent);" />
              <h2 class="card-title">QA (品質チェック)</h2>
            </div>
          </template>
          <template #actions>
            <span v-if="hasRunQa" class="badge-mini" :class="qaIssues.length > 0 ? 'badge-warn' : 'badge-pass'">
              {{ qaIssues.length }}
            </span>
          </template>

          <div class="action-list">
            <div class="qa-toggles">
              <label class="checkbox-label">
                <input type="checkbox" v-model="qaConfig.check_numbers" :disabled="!hasData" />
                <span>数字不一致</span>
              </label>
              <label class="checkbox-label">
                <input type="checkbox" v-model="qaConfig.check_tags" :disabled="!hasData" />
                <span>タグ / プレースホルダー</span>
              </label>
              <label class="checkbox-label" title="候補訳語の含有および使用禁止用語 (forbiddens) の混入を検証します">
                <input type="checkbox" v-model="qaConfig.check_terms" :disabled="!hasData" />
                <span>用語集 (TB) 含有 / 禁止用語</span>
              </label>
              <label class="checkbox-label">
                <input type="checkbox" v-model="qaConfig.check_consistency" :disabled="!hasData" />
                <span>整合性 (100%一致行)</span>
              </label>
              <label class="checkbox-label">
                <input type="checkbox" v-model="qaConfig.check_unmodified_pe" :disabled="!hasData" />
                <span>PE修正漏れ (未編集の下訳)</span>
              </label>
            </div>

            <button class="btn-qa-run" @click="doRunQa" :disabled="!hasData">
              <ShieldCheck :size="16" /> QAチェック実行
            </button>

            <button v-if="qaIssues.length > 0" class="action-btn" @click="doExportQaReport" style="margin-top: 4px;">
              <Download :size="14" /> QAレポート (JSON)
            </button>
          </div>
        </AppCardCollapse>

        <!-- 5. 分割 & JSONL連携 Card -->
        <AppCardCollapse v-model:open="isSplitOpen" title="分割 & JSONL連携">
          <template #header>
            <div class="card-title-group">
              <Scissors :size="16" class="header-icon" />
              <h2 class="card-title">分割 & JSONL連携</h2>
            </div>
          </template>

          <div class="action-list">
            <div class="action-group">
              <h3 class="group-title">{{ t('shuttle.manage.group_split') }}</h3>
              <button class="action-btn" @click="doSplitByFile" :disabled="!hasData">
                <Scissors :size="16" /> {{ t('shuttle.manage.btn_split_file') }}
              </button>
              <div class="input-row">
                <input type="number" v-model.number="splitLength" class="input-sm" :placeholder="t('shuttle.manage.placeholder_chars')" />
                <button class="action-btn flex-1" @click="doSplitByLength" :disabled="!hasData">
                  <Scissors :size="16" /> {{ t('shuttle.manage.btn_split_length') }}
                </button>
              </div>
            </div>

            <div class="action-group">
              <h3 class="group-title">{{ t('shuttle.manage.group_jsonl') }}</h3>
              <button class="action-btn" @click="doExportJsonl" :disabled="!hasData">
                <FileText :size="16" /> {{ t('shuttle.manage.btn_export_jsonl') }}
              </button>
              <div class="input-row">
                <input type="number" v-model.number="chunkLength" class="input-sm" :placeholder="t('shuttle.manage.placeholder_chars')" />
                <button class="action-btn flex-1" @click="doChunkJsonl" :disabled="!hasData">
                  <Merge :size="16" /> {{ t('shuttle.manage.btn_chunk_jsonl') }}
                </button>
              </div>
              <div class="input-row">
                <input type="file" ref="jsonlInput" hidden accept=".jsonl" @change="doUpdateFromJsonl" />
                <button class="action-btn flex-1" @click="jsonlInput?.click()" :disabled="!hasData">
                  <FileUp :size="16" /> {{ t('shuttle.manage.btn_update_jsonl') }}
                </button>
              </div>
            </div>
          </div>
        </AppCardCollapse>

        <!-- 6. エクスポート Card -->
        <AppCardCollapse v-model:open="isExportOpen" :title="t('shuttle.manage.group_export', 'エクスポート')">
          <template #header>
            <div class="card-title-group">
              <Download :size="16" class="header-icon" />
              <h2 class="card-title">{{ t('shuttle.manage.group_export', 'エクスポート') }}</h2>
            </div>
          </template>
          <template #actions>
            <ManualLink
              :href="MANUAL_URL_MANAGE"
              :label="t('manual.steps.manage', 'マニュアル')"
              compact
              @click.stop
            />
          </template>

          <div class="action-list">
            <div class="action-grid" style="grid-template-columns: repeat(2, 1fr);">
              <button class="action-btn" @click="doExportShwv" :disabled="!hasData" style="grid-column: span 2; background: var(--accent-glow); color: var(--accent-light); border-color: var(--border-accent);">
                <FileJson :size="16" /> ShWvData (JSON)
              </button>
              <button class="action-btn" @click="doExportJson" :disabled="!hasData" title="src/tgt ペアの JSON をエクスポート">
                <FileJson :size="16" /> Paired JSON
              </button>
              <button class="action-btn" @click="doExportCsv" :disabled="!hasData">
                <FileText :size="16" /> CSV
              </button>
              <button class="action-btn" @click="doExportTm" :disabled="!hasData">
                <Download :size="16" /> TM
              </button>
              <button class="action-btn" @click="doExportTb" :disabled="!hasData">
                <Download :size="16" /> TB
              </button>
            </div>
          </div>
        </AppCardCollapse>

        <!-- Status Message -->
        <div class="status-msg" v-if="statusMsg.text" :class="statusMsg.type">
          {{ statusMsg.text }}
        </div>
        </div>
      </aside>

      <!-- Main content -->
      <section class="viewer-area">
        <div class="card full-height">
          <div class="card-header space-between" style="display: flex; justify-content: space-between; align-items: center;">
            <!-- Tabs -->
            <div class="view-tabs">
              <button class="tab-btn" :class="{ active: activeTab === 'viewer' }" @click="activeTab = 'viewer'">
                <FileJson :size="16" />
                <span>{{ t('shuttle.manage.title_viewer', 'ShWvData ビューワー') }}</span>
              </button>
              <button class="tab-btn" :class="{ active: activeTab === 'qa' }" @click="activeTab = 'qa'">
                <ShieldCheck :size="16" />
                <span>QA レポート</span>
                <span v-if="hasRunQa" class="tab-badge" :class="qaIssues.length > 0 ? 'badge-warn' : 'badge-pass'">
                  {{ qaIssues.length }}
                </span>
              </button>
            </div>
          </div>

          <div class="viewer-content">
            <!-- ShWvData Viewer Tab -->
            <template v-if="activeTab === 'viewer'">
              <JsonViewer v-if="hasData" :data="store.data" />
              <div class="empty-state" v-else>
                <FileJson :size="48" class="empty-icon" />
                <p style="white-space: pre-line">{{ t('shuttle.manage.empty_viewer') }}</p>
              </div>
            </template>

            <!-- QA Report Tab -->
            <template v-else-if="activeTab === 'qa'">
              <div v-if="!hasData" class="empty-state">
                <AlertTriangle :size="48" class="empty-icon" />
                <p>データを読み込んでから QA チェックを実行してください。</p>
              </div>
              <div v-else-if="!hasRunQa" class="empty-state">
                <ShieldCheck :size="48" class="empty-icon" style="color: var(--accent);" />
                <p>左パネルの「QAチェック実行」ボタンをクリックすると、数字・タグ・用語（必須/禁止語）・整合性の検証結果がここに表示されます。</p>
                <button class="btn-qa-run" @click="doRunQa" style="margin-top: 16px; width: auto; padding: 8px 24px;">
                  QAチェック実行
                </button>
              </div>
              <div v-else class="qa-results-container">
                <!-- Summary Chips -->
                <div class="qa-summary-bar">
                  <div class="chip" :class="{ active: selectedIssueFilter === 'ALL' }" @click="selectedIssueFilter = 'ALL'">
                    <span>合計</span>
                    <strong>{{ qaIssues.length }}</strong>
                  </div>
                  <div class="chip chip-number" :class="{ active: selectedIssueFilter === 'Number' }" @click="selectedIssueFilter = 'Number'">
                    <span>数字 (Number)</span>
                    <strong>{{ qaCounts.Number }}</strong>
                  </div>
                  <div class="chip chip-tag" :class="{ active: selectedIssueFilter === 'Tag' }" @click="selectedIssueFilter = 'Tag'">
                    <span>タグ (Tag)</span>
                    <strong>{{ qaCounts.Tag }}</strong>
                  </div>
                  <div class="chip chip-term" :class="{ active: selectedIssueFilter === 'Term' }" @click="selectedIssueFilter = 'Term'">
                    <span>用語・禁止語 (Term)</span>
                    <strong>{{ qaCounts.Term }}</strong>
                  </div>
                  <div class="chip chip-consistency" :class="{ active: selectedIssueFilter === 'Consistency' }" @click="selectedIssueFilter = 'Consistency'">
                    <span>整合性 (Consistency)</span>
                    <strong>{{ qaCounts.Consistency }}</strong>
                  </div>
                  <div class="chip chip-unmodifiedpe" :class="{ active: selectedIssueFilter === 'UnmodifiedPe' }" @click="selectedIssueFilter = 'UnmodifiedPe'">
                    <span>PE修正漏れ (UnmodifiedPe)</span>
                    <strong>{{ qaCounts.UnmodifiedPe }}</strong>
                  </div>
                </div>

                <!-- Issues Table / List -->
                <div v-if="qaIssues.length === 0" class="qa-pass-box">
                  <CheckCircle2 :size="32" style="color: var(--success);" />
                  <div>
                    <h4>すべてチェックをクリアしました！</h4>
                    <p>数字、タグ、用語集（必須・禁止用語）、100%一致行の整合性に不整合は見つかりませんでした。</p>
                  </div>
                </div>

                <div v-else class="qa-issue-list">
                  <div v-for="(issue, idx) in filteredQaIssues" :key="idx" class="qa-issue-card">
                    <div class="qa-issue-header">
                      <span class="issue-idx">行 {{ issue.idx }}</span>
                      <span :class="['issue-type-tag', issue.issue_type.toLowerCase(), { 'forbidden': issue.message.startsWith('Forbidden') }]">
                        {{ issue.message.startsWith('Forbidden') ? '禁止用語' : issue.issue_type }}
                      </span>
                      <span class="issue-msg">{{ issue.message }}</span>
                    </div>
                    <!-- 原文と訳文のプレビュー -->
                    <div class="qa-segment-preview" v-if="getUnitText(issue.idx)">
                      <div class="preview-row">
                        <span class="preview-lbl">原文:</span>
                        <span class="preview-text">{{ getUnitText(issue.idx)?.src }}</span>
                      </div>
                      <div class="preview-row">
                        <span class="preview-lbl">訳文:</span>
                        <span class="preview-text highlight">{{ getUnitText(issue.idx)?.tgt }}</span>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </template>
          </div>
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
.manage-view {
  padding: 24px;
}

.shuttle-layout {
  display: flex;
  gap: 20px;
  align-items: flex-start;
}

@media (max-width: 900px) {
  .shuttle-layout {
    flex-direction: column;
  }
}

.shuttle-layout {
  transition: gap var(--transition-slow);
}

.shuttle-layout.sidebar-collapsed {
  gap: 16px;
}

.sidebar {
  width: 350px;
  flex-shrink: 0;
  position: sticky;
  top: 72px;
  max-height: calc(100vh - 90px);
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-bottom: 20px;
  transition: width var(--transition-slow);
}

.sidebar.collapsed {
  width: 46px;
  overflow-y: visible;
}

.sidebar-full {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 100%;
}

.sidebar-header-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
}

.sidebar-title-wrapper {
  display: flex;
  align-items: center;
  gap: 8px;
}

.sidebar-header-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.sidebar-title {
  font-size: 0.78rem;
  font-weight: 700;
  color: var(--text-secondary);
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.btn-toggle-sidebar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  padding: 0;
  border-radius: var(--radius-xs);
  border: 1px solid var(--border);
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  transition: var(--transition);
  flex-shrink: 0;
}

.btn-toggle-sidebar:hover {
  color: var(--accent);
  border-color: var(--border-accent);
  background: var(--bg-hover);
}

.sidebar-mini {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 12px 6px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  cursor: pointer;
  transition: var(--transition);
  user-select: none;
  min-height: 220px;
  gap: 16px;
  box-shadow: var(--shadow-sm);
  width: 46px;
}

.sidebar-mini:hover {
  border-color: var(--accent);
  background: var(--bg-card-hover);
}

.sidebar-mini .mini-toggle {
  margin-bottom: 2px;
}

.sidebar-mini:hover .mini-toggle {
  color: var(--accent);
  border-color: var(--border-accent);
  background: var(--accent-glow);
}

.mini-title-wrapper {
  writing-mode: vertical-rl;
  letter-spacing: 0.15em;
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 1;
}

.mini-title {
  font-size: 0.72rem;
  font-weight: 700;
  color: var(--text-secondary);
  text-transform: uppercase;
}

.mini-badge {
  background: rgba(16, 185, 129, 0.2);
  color: #34d399;
  font-size: 0.68rem;
  font-weight: 700;
  padding: 2px 6px;
  border-radius: var(--radius-full);
  border: 1px solid rgba(16, 185, 129, 0.4);
  line-height: 1.2;
}

.card-title-group {
  display: flex;
  align-items: center;
  gap: 8px;
}

.header-icon {
  color: var(--accent);
}

.card-title {
  font-size: 0.88rem;
  font-weight: 700;
  color: var(--text-primary);
  margin: 0;
}

.badge-mini {
  font-size: 0.7rem;
  padding: 1px 6px;
  border-radius: 10px;
  font-weight: 700;
}

.badge-mini.badge-warn {
  background: var(--warning);
  color: black;
}

.badge-mini.badge-pass {
  background: var(--success);
  color: white;
}

.card {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  overflow: hidden;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.15);
}

.card.disabled {
  opacity: 0.6;
  pointer-events: none;
}

.card.full-height {
  display: flex;
  flex-direction: column;
  min-height: calc(100vh - 120px);
}

.card-header {
  padding: 14px 16px;
  border-bottom: 1px solid var(--border);
}

.card-header h2 {
  font-size: 0.92rem;
  font-weight: 700;
  margin: 0;
  color: var(--text-primary);
}

.drop-zone {
  border: 2px dashed var(--border);
  border-radius: var(--radius-sm);
  margin: 16px;
  padding: 24px 16px;
  text-align: center;
  cursor: pointer;
  transition: var(--transition);
}

.drop-zone:hover {
  border-color: var(--accent);
  background: var(--accent-glow);
}

.drop-icon {
  color: var(--text-muted);
  margin-bottom: 8px;
}

.drop-zone p {
  font-size: 0.8rem;
  color: var(--text-muted);
  margin: 0;
}

.loaded-info {
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.loaded-label {
  font-size: 0.68rem;
  font-weight: 700;
  letter-spacing: 0.05em;
  color: var(--accent);
}

.loaded-count {
  font-size: 1.1rem;
  font-weight: 800;
  color: var(--text-primary);
}

.btn-clear-full {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 6px 12px;
  background: rgba(239, 68, 68, 0.1);
  border: 1px solid rgba(239, 68, 68, 0.2);
  color: var(--error);
  border-radius: var(--radius-xs);
  font-size: 0.75rem;
  cursor: pointer;
  margin-top: 4px;
}

.btn-clear-full:hover {
  background: rgba(239, 68, 68, 0.2);
}

.action-list {
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.qa-toggles {
  display: flex;
  flex-direction: column;
  gap: 8px;
  background: var(--bg-secondary);
  padding: 12px;
  border-radius: var(--radius-xs);
  border: 1px solid var(--border);
}

.checkbox-label {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 0.78rem;
  color: var(--text-secondary);
  cursor: pointer;
}

.btn-qa-run {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  padding: 8px 14px;
  background: var(--accent-gradient);
  color: white;
  border: none;
  border-radius: var(--radius-sm);
  font-size: 0.82rem;
  font-weight: 700;
  cursor: pointer;
  transition: var(--transition);
  white-space: nowrap;
}

.btn-qa-run:hover:not(:disabled) {
  opacity: 0.9;
  transform: translateY(-1px);
}

.btn-qa-run:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.action-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.group-title {
  font-size: 0.72rem;
  font-weight: 700;
  text-transform: uppercase;
  color: var(--text-muted);
  letter-spacing: 0.05em;
  margin: 0;
}

.action-grid {
  display: grid;
  gap: 6px;
}

.action-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 6px 8px;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: var(--radius-xs);
  color: var(--text-primary);
  font-size: 0.74rem;
  cursor: pointer;
  transition: var(--transition);
  white-space: nowrap;
}

.action-btn:hover:not(:disabled) {
  border-color: var(--accent);
  color: var(--accent);
}

.action-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.input-row {
  display: flex;
  gap: 6px;
}

.flex-1 {
  flex: 1;
}

.input-sm {
  width: 70px;
  padding: 6px 8px;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: var(--radius-xs);
  color: var(--text-primary);
  font-size: 0.78rem;
}

.status-msg {
  padding: 8px 12px;
  border-radius: var(--radius-xs);
  font-size: 0.78rem;
  margin-top: 8px;
}

.status-msg.info { background: var(--bg-hover); color: var(--text-secondary); }
.status-msg.success { background: rgba(16, 185, 129, 0.1); color: var(--success); }
.status-msg.error { background: rgba(239, 68, 68, 0.1); color: var(--error); }

.viewer-area {
  flex: 1;
  min-width: 0;
  width: 100%;
}

.view-tabs {
  display: flex;
  gap: 8px;
}

.tab-btn {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 14px;
  background: transparent;
  border: 1px solid transparent;
  border-radius: var(--radius-xs);
  color: var(--text-muted);
  font-size: 0.85rem;
  font-weight: 600;
  cursor: pointer;
  transition: var(--transition);
}

.tab-btn:hover {
  color: var(--text-primary);
  background: var(--bg-hover);
}

.tab-btn.active {
  color: var(--accent);
  background: var(--accent-glow);
  border-color: var(--border-accent);
}

.tab-badge {
  font-size: 0.7rem;
  padding: 1px 6px;
  border-radius: 10px;
  font-weight: 700;
}

.tab-badge.badge-warn {
  background: var(--warning);
  color: black;
}

.tab-badge.badge-pass {
  background: var(--success);
  color: white;
}

.viewer-content {
  flex: 1;
  padding: 16px;
  overflow-y: auto;
}

.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 60px 20px;
  text-align: center;
  color: var(--text-muted);
}

.empty-icon {
  margin-bottom: 12px;
  opacity: 0.5;
}

/* QA Result Styles */
.qa-results-container {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.qa-summary-bar {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border);
}

.chip {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: var(--radius-sm);
  font-size: 0.8rem;
  cursor: pointer;
  transition: var(--transition);
  color: var(--text-secondary);
}

.chip:hover {
  border-color: var(--accent);
}

.chip.active {
  background: var(--accent-glow);
  border-color: var(--border-accent);
  color: var(--accent-light);
}

.chip-number strong { color: #60a5fa; }
.chip-tag strong { color: #f59e0b; }
.chip-term strong { color: #a78bfa; }
.chip-consistency strong { color: #ec4899; }
.chip-unmodifiedpe strong { color: #f97316; }

.qa-pass-box {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 24px;
  background: rgba(16, 185, 129, 0.08);
  border: 1px solid rgba(16, 185, 129, 0.2);
  border-radius: var(--radius-sm);
}

.qa-pass-box h4 {
  font-size: 1rem;
  color: var(--success);
  margin: 0 0 4px;
}

.qa-pass-box p {
  font-size: 0.82rem;
  color: var(--text-secondary);
  margin: 0;
}

.qa-issue-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.qa-issue-card {
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  border-radius: var(--radius-xs);
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.qa-issue-header {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 0.84rem;
}

.issue-idx {
  font-family: monospace;
  font-weight: 700;
  color: var(--text-muted);
  background: var(--bg-card);
  padding: 2px 6px;
  border-radius: 4px;
  border: 1px solid var(--border);
}

.issue-type-tag {
  font-size: 0.7rem;
  font-weight: 700;
  padding: 2px 8px;
  border-radius: 4px;
}

.issue-type-tag.number { background: rgba(96, 165, 250, 0.15); color: #60a5fa; }
.issue-type-tag.tag { background: rgba(245, 158, 11, 0.15); color: #f59e0b; }
.issue-type-tag.term { background: rgba(167, 139, 250, 0.15); color: #a78bfa; }
.issue-type-tag.forbidden { background: rgba(239, 68, 68, 0.18); color: #f87171; border: 1px solid rgba(239, 68, 68, 0.3); }
.issue-type-tag.consistency { background: rgba(236, 72, 153, 0.15); color: #ec4899; }
.issue-type-tag.unmodifiedpe { background: rgba(249, 115, 22, 0.15); color: #f97316; }

.issue-msg {
  color: var(--text-primary);
  font-size: 0.82rem;
}

.qa-segment-preview {
  background: var(--bg-card);
  padding: 8px 10px;
  border-radius: 4px;
  font-size: 0.78rem;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.preview-row {
  display: flex;
  gap: 8px;
}

.preview-lbl {
  color: var(--text-muted);
  min-width: 32px;
}

.preview-text {
  color: var(--text-secondary);
  word-break: break-all;
}

.preview-text.highlight {
  color: var(--text-primary);
  font-weight: 500;
}
</style>
