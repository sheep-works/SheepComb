<script setup lang="ts">
/**
 * web/pages/parser.vue
 * 各種ファイル（XLIFF, TMX, Excel, DOCX等）をパースしてセグメント化するツール。
 * SheepShuttle コンポーネントを直接使用して解析を行います。
 */
import { ref, computed, onMounted, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  FileUp, Search, Download, Database, Trash2, Loader2,
  ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight,
  ChevronsDownUp, ChevronsUpDown,
  FileEdit, X, Check
} from 'lucide-vue-next'
import type { TranslationPair, GroomSheetData, ProcessorOptions } from '@sheep-family/types'
import { SheepShuttle } from '@sheep-family/core'
import { useShuttleStore } from '../../stores/shuttleStore'
import { useGroomStore } from '../../stores/groomStore'
import { useToast } from '../../composables/useToast'
import { useAnalytics } from '../../composables/useAnalytics'
import { FileIO } from '../../utils/fileIO'
import AppCardCollapse from '../../components/common/AppCardCollapse.vue'
import ManualLink from '../../components/ManualLink.vue'

definePageMeta({
  title: 'Parser (構文解析)',
  icon: 'database',
})

const { t } = useI18n()
const toast = useToast()
const { trackToolExecute, trackToolExport } = useAnalytics()

// ストアおよびコンポーネントの状態管理
const store = useShuttleStore()
const groomStore = useGroomStore()

const MANUAL_URL_PARSER = 'https://lambuage.com/sheep-comb/02_steps_desc.html#%E3%82%B9%E3%83%86%E3%83%83%E3%83%95%E3%82%9A-1-%E3%83%86%E3%82%99%E3%83%BC%E3%82%BF%E3%81%AE%E6%8A%BD%E5%87%BA-%E6%8A%BD%E5%87%BA%E3%83%98%E3%82%9A%E3%83%BC%E3%82%B7%E3%82%99'
const MANUAL_URL_FILTER = 'https://lambuage.com/sheep-comb/02_steps_desc.html#%E3%82%B9%E3%83%86%E3%83%83%E3%83%95%E3%82%9A-2-%E3%83%86%E3%82%99%E3%83%BC%E3%82%BF%E3%81%AE%E9%99%A4%E5%A4%96%E3%83%BB%E7%B5%9E%E3%82%8A%E8%BE%BC%E3%81%BF-%E3%83%95%E3%82%A3%E3%83%AB%E3%82%BF%E3%83%BB%E3%82%B5%E3%83%B3%E3%83%95%E3%82%9A%E3%83%AA%E3%83%B3%E3%82%AF%E3%82%99'

const isSidebarCollapsed = ref(false)

const toggleSidebar = () => {
  isSidebarCollapsed.value = !isSidebarCollapsed.value
  if (import.meta.client) {
    try {
      localStorage.setItem('sheepcomb_parser_sidebar_collapsed', String(isSidebarCollapsed.value))
    } catch {
      // ignore
    }
  }
}

onMounted(() => {
  if (import.meta.client) {
    try {
      const saved = localStorage.getItem('sheepcomb_parser_sidebar_collapsed')
      if (saved !== null) {
        isSidebarCollapsed.value = saved === 'true'
      }
    } catch {
      // ignore
    }
  }
})

const hasGroomData = computed(() => {
  return groomStore.currentBlocks.length > 0 || (groomStore.sheets && groomStore.sheets.some(s => s.blocks && s.blocks.length > 0))
})

const groomBlockCount = computed(() => {
  if (groomStore.sheets && groomStore.sheets.length > 0) {
    const total = groomStore.sheets.reduce((acc, s) => acc + (s.blocks ? s.blocks.length : 0), 0)
    if (total > 0) return total
  }
  return groomStore.currentBlocks.length
})

function importFromGroom() {
  if (!hasGroomData.value) {
    store.setStatus('Groom に取り込めるデータがありません', 'error')
    return
  }
  if (isOverwrite.value) {
    store.clear()
    if (import.meta.client) {
      try {
        localStorage.removeItem('shuttle')
      } catch (e) {
        console.error(e)
      }
    }
  }
  selectedFiles.value = []
  store.importFromGroom(groomStore.sheets as unknown as GroomSheetData[])
  currentPage.value = 1
  hasParsed.value = true
  store.setStatus(`🐑 Groom から ${store.unitCount} 件のセグメントを取り込みました`, 'success')
  isActionsOpen.value = true
  trackToolExecute('parser', 'import_from_groom', { unit_count: store.unitCount })
}
const fileInput = ref<HTMLInputElement | null>(null)
const isProcessing = computed(() => store.isLoading || store.isProgressing)
const statusMsg = computed(() => {
  if (store.isProgressing) {
    return { text: store.progressText || 'Processing in background...', type: 'info' as const }
  }
  return store.statusMsg
})

// カード開閉状態（アップロードおよびアクションはデフォルト開）
const isUploadOpen = ref(true)
const isActionsOpen = ref(true)
const isFilterOpen = ref(false)

const hasAnyCardOpen = computed(() =>
  isUploadOpen.value || isActionsOpen.value || (store.hasUnits && isFilterOpen.value)
)

const toggleAllCards = () => {
  const next = !hasAnyCardOpen.value
  isUploadOpen.value = next
  isActionsOpen.value = next
  isFilterOpen.value = next
}

// データ上書きスイッチ (デフォルト: true)
const isOverwrite = ref(true)
const hasParsed = ref(false)

if (import.meta.client) {
  try {
    const saved = localStorage.getItem('sheepcomb_parser_overwrite')
    if (saved !== null) {
      isOverwrite.value = saved === 'true'
    }
  } catch (e) {
    console.error('Failed to read isOverwrite from localStorage:', e)
  }
}

watch(isOverwrite, (val) => {
  if (import.meta.client) {
    try {
      localStorage.setItem('sheepcomb_parser_overwrite', String(val))
    } catch (e) {
      console.error('Failed to save isOverwrite to localStorage:', e)
    }
  }
})

// Counts
const countUnit = ref<'CHARA' | 'WORD'>('CHARA')
const unitCounts = computed(() => {
  if (!store.hasUnits) return { src: 0, tgt: 0 }
  return store.shuttle?.manager?.countUnits(store.units, countUnit.value) ?? { src: 0, tgt: 0 }
})

// 備考（Note）列の存在判定
const hasNotes = computed(() => {
  return store.units.some(s => Boolean(s.note))
})

// Pagination logic
const currentPage = ref(1)
const itemsPerPage = 100
const paginatedUnits = computed<TranslationPair[]>(() => {
  const start = (currentPage.value - 1) * itemsPerPage
  const end = start + itemsPerPage
  return store.units.slice(start, end)
})
const totalPages = computed(() => Math.ceil(store.unitCount / itemsPerPage))

/**
 * Handle page changes
 */
const setPage = (page: number) => {
  if (page >= 1 && page <= totalPages.value) {
    currentPage.value = page
    jumpPageInput.value = page
    // Scroll table to top on page change
    const container = document.querySelector('.table-container')
    if (container) container.scrollTop = 0
  }
}

const jumpPageInput = ref(1)
const handleJumpPage = () => {
  let page = Math.floor(jumpPageInput.value)
  if (page < 1) page = 1
  if (page > totalPages.value) page = totalPages.value
  setPage(page)
}

// 選択された File オブジェクトのリスト
const selectedFiles = ref<File[]>([])
const splitByNewline = ref(true)

const validParserExts = ['xlf', 'xliff', 'mxliff', 'sdlxliff', 'mqxliff', 'tmx', 'tbx', 'csv', 'tsv', 'xlsx', 'docx', 'json', 'jsonl']

/**
 * サポートされている拡張子のファイルをフィルタリングし、不正なファイルがあれば通知
 */
function filterValidFiles(files: File[]): File[] {
  const valid: File[] = []
  const invalid: string[] = []
  for (const f of files) {
    const ext = f.name.split('.').pop()?.toLowerCase() || ''
    if (validParserExts.includes(ext)) {
      valid.push(f)
    } else {
      invalid.push(f.name)
    }
  }
  if (invalid.length > 0) {
    store.setStatus(`対象外のファイルを除外しました: ${invalid.join(', ')}`, 'error')
  }
  return valid
}

/**
 * ドラッグ&ドロップによるファイル選択のハンドリング
 */
const handleFileDrop = (e: DragEvent) => {
  e.preventDefault()
  if (e.dataTransfer?.files) {
    const valid = filterValidFiles(Array.from(e.dataTransfer.files))
    if (valid.length > 0) {
      if (isOverwrite.value && (hasParsed.value || store.hasUnits)) {
        selectedFiles.value = valid
        hasParsed.value = false
      } else {
        selectedFiles.value = [...selectedFiles.value, ...valid]
      }
      isActionsOpen.value = true
    }
  }
}

/**
 * ファイル選択ボタンによる選択のハンドリング
 */
const handleFileSelect = (e: Event) => {
  const target = e.target as HTMLInputElement
  if (target.files) {
    const valid = filterValidFiles(Array.from(target.files))
    if (valid.length > 0) {
      if (isOverwrite.value && (hasParsed.value || store.hasUnits)) {
        selectedFiles.value = valid
        hasParsed.value = false
      } else {
        selectedFiles.value = [...selectedFiles.value, ...valid]
      }
      isActionsOpen.value = true
    }
    target.value = ''
  }
}

/**
 * 選択ファイルと結果ストアのクリア
 */
const clearFiles = () => {
  selectedFiles.value = []
  hasParsed.value = false
  store.clear()
}

/**
 * 選択されたファイルをパースしてストアに保存
 * 内部で SheepShuttle インスタンスを生成して処理します
 */
const parseFiles = async () => {
  if (selectedFiles.value.length === 0) return

  try {
    store.setStatus(t('shuttle.parser.msg_parsing'), 'info')

    // データ上書きが有効な場合、既存の Shuttle データを全消去・初期化する
    if (isOverwrite.value) {
      store.clear()
      if (import.meta.client) {
        try {
          localStorage.removeItem('shuttle')
        } catch (e) {
          console.error(e)
        }
      }
    }

    // File オブジェクトを Shuttle が受け取れる形式に変換
    const files = await Promise.all(selectedFiles.value.map(async file => {
      const ext = file.name.split('.').pop()?.toLowerCase() || ''
      const isText = ['xlf', 'xliff', 'mxliff', 'sdlxliff', 'mqxliff', 'tmx', 'tbx', 'csv', 'tsv', 'json', 'jsonl'].includes(ext)

      return {
        name: file.name,
        content: isText ? await file.text() : await file.arrayBuffer()
      }
    }))

    // ストア経由でパース実行
    await store.parseFiles(files, splitByNewline.value)

    // プロセッサ（フィルタ等）を実行してステートを更新
    store.process()
    currentPage.value = 1
    hasParsed.value = true

    const exts = Array.from(new Set(selectedFiles.value.map(f => f.name.split('.').pop()?.toLowerCase() || 'unknown'))).join(',')
    trackToolExecute('parser', 'parse', {
      file_type: exts,
      file_count: selectedFiles.value.length,
      unit_count: store.unitCount,
    })

    store.setStatus(t('shuttle.parser.msg_parse_success'), 'success')
  } catch (e: any) {
    console.error('Parse error:', e)
    store.setStatus(t('shuttle.parser.msg_error', { message: e.message }), 'error')
  }
}

/**
 * パース結果をファイルとしてエクスポート（ダウンロード）
 */
const exportResults = (format: 'json' | 'csv') => {
  if (!store.hasUnits) return
  if (format === 'json') {
    FileIO.downloadJson(store.units, 'parsed_results.json')
  } else {
    // getCsv() converts store.units directly to CSV string
    const csv = store.shuttle?.getCsv() ?? ''
    FileIO.downloadCsv(csv, 'parsed_results.csv')
  }
  trackToolExport('parser', format, { unit_count: store.unitCount })
}

// --- フィルタ設定 ---
const filterOptions = ref<ProcessorOptions>({
  toFilterDuplicate: false,
  filterLevel: 'SRC_TGT_NOTE',
  toFilterDnt: null,
  toFilterLock: false
})

/**
 * フィルタを適用してデータを再構成
 */
const applyFilters = () => {
  if (!store.hasUnits) return
  const prevCount = store.unitCount
  store.process(filterOptions.value)
  currentPage.value = 1
  const removedCount = Math.max(0, prevCount - store.unitCount)

  const message = removedCount > 0
    ? t('shuttle.parser.msg_filter_applied_with_count', { count: removedCount })
    : t('shuttle.parser.msg_filter_applied_none')

  store.setStatus(message, 'success')
  toast.success(message)
  trackToolExecute('parser', 'filter', { removed_count: removedCount })
}

// --- サンプリング設定 ---
const samplingTotalChars = ref(500)
const samplingSeed = ref<number | null>(null)

/**
 * サンプリングを適用してデータを抽出
 */
const applySampling = () => {
  if (!store.hasUnits) return
  if (!samplingTotalChars.value || samplingTotalChars.value <= 0) {
    store.setStatus(t('shuttle.parser.err_sampling_target'), 'error')
    return
  }

  // シード値が指定されていなければ自動生成
  const seed = (samplingSeed.value !== null && samplingSeed.value !== undefined && !isNaN(samplingSeed.value))
    ? samplingSeed.value
    : Math.floor(Math.random() * 1000000)

  samplingSeed.value = seed

  store.sampling(samplingTotalChars.value, seed)
  currentPage.value = 1
  store.setStatus(t('shuttle.parser.msg_sampling_applied', { chars: samplingTotalChars.value, seed }), 'success')
  trackToolExecute('parser', 'sampling', { unit_count: store.unitCount })
}

// --- 直接入力 (Direct Input) モーダル ---
const showDirectInputModal = ref(false)
const directSrcText = ref('')
const directTgtText = ref('')
const directNoteText = ref('')

const directSrcLines = computed(() => directSrcText.value ? directSrcText.value.split(/\r?\n/) : [])
const directTgtLines = computed(() => directTgtText.value ? directTgtText.value.split(/\r?\n/) : [])
const directNoteLines = computed(() => directNoteText.value ? directNoteText.value.split(/\r?\n/) : [])

const maxDirectLines = computed(() => {
  return Math.max(directSrcLines.value.length, directTgtLines.value.length, directNoteLines.value.length, 0)
})

function openDirectInputModal() {
  showDirectInputModal.value = true
}

function closeDirectInputModal() {
  showDirectInputModal.value = false
}

function clearDirectInput() {
  directSrcText.value = ''
  directTgtText.value = ''
  directNoteText.value = ''
}

function applyDirectInput() {
  const srcLines = directSrcText.value.split(/\r?\n/)
  const tgtLines = directTgtText.value.split(/\r?\n/)
  const noteLines = directNoteText.value.split(/\r?\n/)
  const total = Math.max(srcLines.length, tgtLines.length, noteLines.length)

  if (total === 0 || (total === 1 && !srcLines[0] && !tgtLines[0] && !noteLines[0])) {
    store.setStatus('入力されたテキストがありません', 'error')
    return
  }

  const pairs: TranslationPair[] = []
  for (let i = 0; i < total; i++) {
    const src = srcLines[i] ?? ''
    const tgt = tgtLines[i] ?? ''
    const note = noteLines[i]?.trim() ? noteLines[i] : undefined
    pairs.push({
      idx: i + 1,
      src,
      tgt,
      note,
    })
  }

  // 末尾の連続する空行をトリム
  while (pairs.length > 0) {
    const last = pairs[pairs.length - 1]!
    if (!last.src.trim() && !last.tgt.trim() && !last.note) {
      pairs.pop()
    } else {
      break
    }
  }

  if (pairs.length === 0) {
    store.setStatus('有効なテキスト行がありません', 'error')
    return
  }

  if (isOverwrite.value) {
    store.clear()
    if (import.meta.client) {
      try {
        localStorage.removeItem('shuttle')
      } catch (e) {
        console.error(e)
      }
    }
  }

  selectedFiles.value = []
  store.setDirectUnits(pairs, 'Direct_Input')
  currentPage.value = 1
  hasParsed.value = true
  closeDirectInputModal()
  store.setStatus(`直接入力から ${pairs.length} 件のセグメントを取り込みました`, 'success')
  trackToolExecute('parser', 'direct_input', { unit_count: pairs.length })
}
</script>

<template>
  <div class="parser-view">
    <div class="parser-layout" :class="{ 'sidebar-collapsed': isSidebarCollapsed }">
      <!-- Sidebar -->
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
            <span class="mini-title">Parser</span>
          </div>
          <div
            v-if="store.hasUnits"
            class="mini-badge"
            :title="t('shuttle.parser.segments', { count: store.unitCount })"
          >
            {{ store.unitCount }}
          </div>
        </div>

        <!-- 展開時のサイドバー -->
        <div v-show="!isSidebarCollapsed" class="sidebar-full">
          <div class="sidebar-header-bar">
            <div class="sidebar-title-wrapper">
              <Database :size="15" class="header-icon" />
              <span class="sidebar-title">Parser</span>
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
        <!-- 1. アップロードセクション -->
        <AppCardCollapse :title="t('shuttle.parser.upload_title')" v-model:open="isUploadOpen" class="sidebar-card">
          <template #actions>
            <ManualLink
              :href="MANUAL_URL_PARSER"
              :label="t('manual.steps.parser')"
              compact
            />
          </template>

          <div class="drop-zone" @drop="handleFileDrop" @dragover.prevent @click="fileInput?.click()">
            <FileUp :size="24" class="drop-icon" />
            <p v-if="selectedFiles.length === 0">{{ t('shuttle.parser.drag_drop') }}</p>
            <p v-else class="file-count">{{ t('shuttle.parser.files_selected', { count: selectedFiles.length }) }}</p>
            <span class="drop-ext-hint">.xlf, .mxliff, .sdlxliff, .tmx, .tbx, .xlsx, .docx, .csv, .json, .jsonl</span>
            <input
              type="file"
              ref="fileInput"
              hidden
              multiple
              accept=".xlf,.xliff,.mxliff,.sdlxliff,.mqxliff,.tmx,.tbx,.csv,.tsv,.xlsx,.docx,.json,.jsonl"
              @change="handleFileSelect"
            />
          </div>
          <div class="direct-input-box">
            <button class="btn-direct-input" @click="openDirectInputModal" type="button">
              <FileEdit :size="15" />
              <span>テキスト直接入力 (ペースト)</span>
            </button>
            <button
              v-if="hasGroomData"
              class="btn-groom-import"
              @click="importFromGroom"
              type="button"
              title="SheepGroom で編集中の対訳データを取り込みます"
            >
              <span>🐑</span>
              <span>Groom の対訳を取り込む ({{ groomBlockCount }}件)</span>
            </button>
          </div>
          <div class="file-list" v-if="selectedFiles.length > 0">
            <div v-for="f in selectedFiles" :key="f.name" class="file-tag">
              {{ f.name }}
            </div>
            <button class="btn-clear" @click.stop="clearFiles">
              <Trash2 :size="14" />
            </button>
          </div>
        </AppCardCollapse>

        <!-- 2. パース実行アクション -->
        <AppCardCollapse 
          :title="t('shuttle.parser.actions_title')" 
          v-model:open="isActionsOpen"
          class="sidebar-card"
          :class="{ disabled: isProcessing }"
        >
          <p class="hint-text">{{ t('shuttle.parser.actions_hint') }}</p>

          <div class="action-options-group">
            <!-- データ上書きスイッチ -->
            <div class="toggle-option-row" @click="isOverwrite = !isOverwrite">
              <div class="toggle-info">
                <span class="toggle-title">{{ t('shuttle.parser.overwrite_data') }}</span>
                <span class="toggle-desc">{{ t('shuttle.parser.overwrite_data_hint') }}</span>
              </div>
              <label class="switch-toggle" :title="t('shuttle.parser.overwrite_data')" @click.stop>
                <input type="checkbox" v-model="isOverwrite" />
                <span class="switch-slider"></span>
              </label>
            </div>

            <!-- 改行で分割してパースする -->
            <label class="checkbox-label">
              <input type="checkbox" v-model="splitByNewline" />
              <span>{{ t('shuttle.parser.split_by_newline') }}</span>
            </label>
          </div>

          <button class="btn primary" @click="parseFiles" :disabled="selectedFiles.length === 0 || isProcessing">
            <Loader2 v-if="isProcessing" class="spin" :size="18" />
            <span v-else>{{ t('shuttle.parser.btn_parse') }}</span>
          </button>
        </AppCardCollapse>

        <!-- 3. フィルタ & サンプリング（データがある時） -->
        <AppCardCollapse 
          v-if="store.hasUnits"
          :title="t('shuttle.parser.filter_title')" 
          v-model:open="isFilterOpen"
          class="sidebar-card"
        >
          <template #actions>
            <ManualLink
              :href="MANUAL_URL_FILTER"
              :label="t('manual.steps.filter')"
              compact
            />
          </template>

          <div class="filter-settings">
            <label class="checkbox-label" style="display: flex; align-items: center; justify-content: space-between;">
              <div style="display: flex; align-items: center; gap: 8px;">
                <input type="checkbox" v-model="filterOptions.toFilterDuplicate" />
                <span>{{ t('shuttle.parser.filter_duplicate') }}</span>
              </div>
              <select v-model="filterOptions.filterLevel" class="select-sm" :disabled="!filterOptions.toFilterDuplicate" style="width: auto; padding: 2px 6px; font-size: 0.75rem;">
                <option value="SRC">原文のみ</option>
                <option value="SRC_TGT">原文＋訳文</option>
                <option value="SRC_TGT_NOTE">原文＋訳文＋備考</option>
              </select>
            </label>

            <label class="checkbox-label">
              <input type="checkbox" v-model="filterOptions.toFilterLock" />
              <span>{{ t('shuttle.parser.filter_lock') }}</span>
            </label>

            <div class="select-group">
              <span class="select-label">{{ t('shuttle.parser.filter_dnt') }}</span>
              <select v-model="filterOptions.toFilterDnt" class="select-sm">
                <option :value="null">{{ t('shuttle.parser.dnt_none') }}</option>
                <option value="digit">{{ t('shuttle.parser.dnt_digit') }}</option>
                <option value="eng">{{ t('shuttle.parser.dnt_eng') }}</option>
                <option value="digit eng">{{ t('shuttle.parser.dnt_digit_eng') }}</option>
              </select>
            </div>

            <button class="btn-outline-action" @click="applyFilters">
              {{ t('shuttle.parser.btn_apply_filter') }}
            </button>

            <div class="filter-divider"></div>
            <h3 class="filter-title">{{ t('shuttle.parser.sampling_title') }}</h3>
            <p class="sampling-hint-text">
              {{ t('shuttle.parser.sampling_hint') }}
            </p>

            <div class="input-group">
              <span class="input-label">{{ t('shuttle.parser.sampling_target') }}</span>
              <input type="number" v-model.number="samplingTotalChars" class="input-sm full-width" min="1" />
            </div>

            <div class="input-group" style="margin-top: 8px;">
              <span class="input-label">{{ t('shuttle.parser.sampling_seed') }}</span>
              <input type="number" v-model.number="samplingSeed" class="input-sm full-width" :placeholder="t('shuttle.parser.sampling_seed_placeholder')" min="0" />
            </div>

            <button class="btn-outline-action btn-sampling" @click="applySampling" style="margin-top: 8px;">
              {{ t('shuttle.parser.btn_apply_sampling') }}
            </button>
          </div>
        </AppCardCollapse>

        <div class="status-msg" v-if="statusMsg.text" :class="statusMsg.type">
          {{ statusMsg.text }}
        </div>
        </div>
      </aside>

      <!-- Main Content -->
      <section class="results-area">
        <div class="card full-height">
          <div class="card-header space-between">
            <div class="title-group" style="display: flex; align-items: center; flex-wrap: wrap; gap: 8px; width: 100%;">
              <h2 style="margin: 0;">{{ t('shuttle.parser.results_title') }}</h2>
              <span class="badge" v-if="store.hasUnits">
                {{ t('shuttle.parser.segments', { count: store.unitCount }) }}
              </span>

              <div v-if="store.hasUnits" style="display: flex; align-items: center; gap: 6px; margin-left: auto; font-size: 0.8rem; background: var(--bg-secondary); padding: 2px 8px; border-radius: 4px; border: 1px solid var(--border);">
                <select v-model="countUnit" class="select-sm" style="padding: 2px 4px; font-size: 0.75rem; border: none; background: transparent; cursor: pointer; color: var(--text);">
                  <option value="CHARA" style="background: var(--bg-secondary); color: var(--text);">文字数 (Chara)</option>
                  <option value="WORD" style="background: var(--bg-secondary); color: var(--text);">単語数 (Word)</option>
                </select>
                <span style="color: var(--text-secondary);">|</span>
                <span style="color: var(--text);">Src: <strong>{{ unitCounts.src.toLocaleString() }}</strong></span>
                <span style="color: var(--text-secondary);">/</span>
                <span style="color: var(--text);">Tgt: <strong>{{ unitCounts.tgt.toLocaleString() }}</strong></span>
              </div>
            </div>
            <div class="export-actions" v-if="store.hasUnits">
              <button class="btn-outline" @click="exportResults('csv')">
                <Download :size="14" /> CSV
              </button>
              <button class="btn-outline" @click="exportResults('json')">
                <Database :size="14" /> JSON
              </button>
            </div>
          </div>

          <div class="table-container" v-if="store.hasUnits">
            <table class="parser-table">
              <thead>
                <tr>
                  <th class="col-idx">#</th>
                  <th class="col-src">Source</th>
                  <th class="col-tgt">Target</th>
                  <th class="col-note" v-if="hasNotes">Note</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="seg in paginatedUnits" :key="seg.idx">
                  <td class="col-idx idx">{{ seg.idx + 1 }}</td>
                  <td class="col-src text">{{ seg.src }}</td>
                  <td class="col-tgt text">{{ seg.tgt }}</td>
                  <td class="col-note note" v-if="hasNotes">
                    {{ seg.note }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <!-- Pagination Controls -->
          <div class="pagination-footer" v-if="store.hasUnits && totalPages > 1">
            <div class="pagination-info">
              Showing {{ (currentPage - 1) * itemsPerPage + 1 }} to {{ Math.min(currentPage * itemsPerPage,
                store.unitCount) }} of {{ store.unitCount }} entries
            </div>
            <div class="pagination-controls">
              <button class="btn-page" :disabled="currentPage === 1" @click="setPage(1)" title="First Page">
                <ChevronsLeft :size="16" />
              </button>
              <button class="btn-page" :disabled="currentPage === 1" @click="setPage(currentPage - 1)"
                title="Previous Page">
                <ChevronLeft :size="16" />
              </button>

              <div class="page-jump">
                <input type="number" v-model.number="jumpPageInput" @keyup.enter="handleJumpPage" @blur="handleJumpPage"
                  min="1" :max="totalPages" class="input-jump" />
                <span class="page-divider">/</span>
                <span class="page-total">{{ totalPages }}</span>
              </div>

              <button class="btn-page" :disabled="currentPage === totalPages" @click="setPage(currentPage + 1)"
                title="Next Page">
                <ChevronRight :size="16" />
              </button>
              <button class="btn-page" :disabled="currentPage === totalPages" @click="setPage(totalPages)"
                title="Last Page">
                <ChevronsRight :size="16" />
              </button>
            </div>
          </div>

          <div class="empty-state" v-else>
            <Search :size="48" class="empty-icon" />
            <p>{{ t('shuttle.parser.empty_results') }}</p>
          </div>
        </div>
      </section>
    </div>

    <!-- 直接入力モーダル -->
    <Teleport to="body">
      <div class="modal-backdrop" v-if="showDirectInputModal" @click.self="closeDirectInputModal">
        <div class="direct-input-modal">
          <div class="modal-header">
            <div style="display: flex; align-items: center; gap: 10px;">
              <FileEdit :size="22" style="color: var(--accent);" />
              <div>
                <h3 style="margin: 0; font-size: 1.05rem; font-weight: 700;">テキスト直接入力 (ペースト)</h3>
                <p style="margin: 2px 0 0; font-size: 0.76rem; color: var(--text-muted);">Excel等の列をコピーして各欄に行単位で貼り付けます。行番号で一致した対訳ペアとしてパースされます。</p>
              </div>
            </div>
            <button class="btn-close-modal" @click="closeDirectInputModal" type="button"><X :size="18" /></button>
          </div>

          <div class="modal-body">
            <div class="direct-grid">
              <!-- 原文 (src) -->
              <div class="direct-col">
                <div class="col-header">
                  <span class="col-title">原文 (Source / src) <span class="req">*必須</span></span>
                  <span class="col-count">{{ directSrcLines.length }} 行</span>
                </div>
                <textarea
                  v-model="directSrcText"
                  class="direct-textarea"
                  placeholder="原文を行ごとに貼り付け...&#10;例:&#10;Hello&#10;Thank you&#10;Goodbye"
                ></textarea>
              </div>

              <!-- 訳文 (tgt) -->
              <div class="direct-col">
                <div class="col-header">
                  <span class="col-title">訳文 (Target / tgt)</span>
                  <span class="col-count">{{ directTgtLines.length }} 行</span>
                </div>
                <textarea
                  v-model="directTgtText"
                  class="direct-textarea"
                  placeholder="訳文を行ごとに貼り付け (任意)...&#10;例:&#10;こんにちは&#10;ありがとう&#10;さようなら"
                ></textarea>
              </div>

              <!-- ノート (notes) -->
              <div class="direct-col">
                <div class="col-header">
                  <span class="col-title">ノート (Notes / 備考)</span>
                  <span class="col-count">{{ directNoteLines.length }} 行</span>
                </div>
                <textarea
                  v-model="directNoteText"
                  class="direct-textarea"
                  placeholder="ノートを行ごとに貼り付け (任意)...&#10;例:&#10;挨拶1&#10;感謝&#10;挨拶2"
                ></textarea>
              </div>
            </div>
          </div>

          <div class="modal-footer">
            <div class="modal-meta-info">
              <span v-if="maxDirectLines > 0">
                最大 <strong>{{ maxDirectLines }}</strong> 行のセグメントを取り込みます
              </span>
            </div>
            <div style="display: flex; gap: 8px;">
              <button class="btn-modal-secondary" @click="clearDirectInput" type="button">
                クリア
              </button>
              <button class="btn-modal-secondary" @click="closeDirectInputModal" type="button">
                キャンセル
              </button>
              <button class="btn-modal-primary" @click="applyDirectInput" :disabled="maxDirectLines === 0" type="button">
                <Check :size="16" /> パースして取り込む
              </button>
            </div>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.parser-view {
  padding: 24px;
}

.parser-layout {
  display: flex;
  gap: 20px;
  align-items: flex-start;
}

@media (max-width: 900px) {
  .parser-layout {
    flex-direction: column;
  }
}

.parser-layout {
  transition: gap var(--transition-slow);
}

.parser-layout.sidebar-collapsed {
  gap: 16px;
}

.sidebar {
  width: 340px;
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

.results-area {
  flex: 1;
  min-width: 0;
  width: 100%;
}

.upload-section {
  padding: 16px 20px;
}

.file-count {
  color: var(--accent);
  font-weight: 600;
}

.drop-ext-hint {
  font-size: 0.72rem;
  color: var(--text-muted);
  margin-top: 6px;
  line-height: 1.4;
  word-break: break-word;
}

.file-list {
  margin-top: 10px;
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  align-items: center;
  max-height: 200px;
  overflow-y: auto;
  padding: 6px;
  background: rgba(0, 0, 0, 0.15);
  border-radius: var(--radius-xs);
}

.file-tag {
  font-size: 0.68rem;
  background: var(--bg-secondary);
  padding: 2px 8px;
  border-radius: 4px;
  border: 1px solid var(--border);
  max-width: 180px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--text-secondary);
}

.btn-clear {
  background: none;
  border: none;
  color: var(--error);
  cursor: pointer;
  padding: 4px;
  opacity: 0.6;
  transition: var(--transition);
}

.btn-clear:hover {
  opacity: 1;
}

.actions {
  padding: 0 20px 18px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.btn-outline-dashed {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 10px;
  border-radius: var(--radius-sm);
  border: 1px dashed var(--border);
  background: none;
  color: var(--text-muted);
  font-weight: 500;
  font-size: 0.82rem;
  cursor: not-allowed;
  font-family: 'Inter', sans-serif;
}

.hint-text {
  font-size: 0.75rem;
  color: var(--text-muted);
  text-align: center;
  margin-bottom: 10px;
}

.title-group {
  display: flex;
  align-items: center;
  gap: 10px;
}

.export-actions {
  display: flex;
  gap: 6px;
}

.table-container {
  flex: 1;
  overflow: auto;
}

table.parser-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.85rem;
  table-layout: fixed;
}

th,
td {
  padding: 12px 16px;
  text-align: left;
  border-bottom: 1px solid var(--border);
}

th {
  color: var(--text-muted);
  font-weight: 600;
  font-size: 0.72rem;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  background: rgba(255, 255, 255, 0.02);
}

th.col-idx, td.col-idx {
  width: 5%;
  text-align: center;
  padding: 12px 6px;
}

th.col-src, td.col-src {
  width: 35%;
  word-break: break-word;
  overflow-wrap: break-word;
}

th.col-tgt, td.col-tgt {
  width: 35%;
  word-break: break-word;
  overflow-wrap: break-word;
}

th.col-note, td.col-note {
  width: 25%;
  word-break: break-word;
  overflow-wrap: break-word;
  color: var(--text-muted);
  font-size: 0.78rem;
}

td.idx {
  color: var(--text-muted);
  font-family: 'Inter', monospace;
  font-size: 0.75rem;
}

td.text {
  color: var(--text-primary);
  line-height: 1.5;
}

td.note {
  color: var(--text-secondary);
  font-size: 0.78rem;
  font-style: italic;
}

/* Filters UI */
.filter-settings {
  margin-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.filter-divider {
  height: 1px;
  background: var(--border);
  margin: 4px 0;
}

.filter-title {
  font-size: 0.7rem;
  font-weight: 700;
  text-transform: uppercase;
  color: var(--text-muted);
  letter-spacing: 0.05em;
}

.checkbox-label {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 0.8rem;
  color: var(--text-secondary);
  cursor: pointer;
}

.checkbox-label input {
  accent-color: var(--accent);
}

.select-group {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.select-label {
  font-size: 0.75rem;
  color: var(--text-muted);
}

.select-sm {
  background: var(--bg-input);
  border: 1px solid var(--border);
  border-radius: var(--radius-xs);
  color: var(--text-primary);
  padding: 6px;
  font-size: 0.8rem;
  outline: none;
}

.select-sm:focus {
  border-color: var(--accent);
}

.btn-outline-action {
  background: none;
  border: 1px solid var(--accent);
  color: var(--accent);
  padding: 8px;
  border-radius: var(--radius-sm);
  font-size: 0.78rem;
  font-weight: 600;
  cursor: pointer;
  transition: var(--transition);
}

.btn-outline-action:hover {
  background: var(--accent-glow);
}

.input-group {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.input-label {
  font-size: 0.75rem;
  color: var(--text-muted);
}

.input-sm.full-width {
  width: 100%;
}

.sampling-hint-text {
  font-size: 0.7rem;
  color: var(--text-muted);
  line-height: 1.4;
  margin-bottom: 2px;
}

.btn-sampling {
  border-color: #3b82f6;
  color: #3b82f6;
}

.btn-sampling:hover {
  background: rgba(59, 130, 246, 0.12);
}

/* Pagination Styles */
.pagination-footer {
  padding: 16px 24px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  border-top: 1px solid var(--border);
  background: rgba(0, 0, 0, 0.1);
}

.pagination-info {
  font-size: 0.75rem;
  color: var(--text-muted);
}

.pagination-controls {
  display: flex;
  align-items: center;
  gap: 8px;
}

.btn-page {
  background: var(--bg-secondary);
  border: 1px solid var(--border);
  color: var(--text-primary);
  padding: 6px;
  border-radius: var(--radius-xs);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: var(--transition);
}

.btn-page:hover:not(:disabled) {
  border-color: var(--accent);
  color: var(--accent);
}

.btn-page:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.page-jump {
  display: flex;
  align-items: center;
  gap: 8px;
  background: var(--bg-input);
  border: 1px solid var(--border);
  padding: 2px 8px;
  border-radius: var(--radius-xs);
  transition: var(--transition);
}

.page-jump:focus-within {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-glow);
}

.input-jump {
  background: none;
  border: none;
  color: var(--accent);
  font-weight: 700;
  width: 40px;
  text-align: center;
  font-size: 0.85rem;
  outline: none;
  padding: 2px 0;
}

/* Remove arrows from number input */
.input-jump::-webkit-outer-spin-button,
.input-jump::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}

.page-divider {
  color: var(--text-muted);
  font-size: 0.75rem;
}

.page-total {
  font-size: 0.8rem;
  color: var(--text-secondary);
  font-weight: 500;
}

/* Direct Input Styles */
.direct-input-box {
  margin-top: 14px;
}

.btn-direct-input {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  padding: 8px 12px;
  background: var(--bg-secondary);
  border: 1px dashed var(--border);
  border-radius: var(--radius-xs);
  color: var(--text-primary);
  font-size: 0.8rem;
  font-weight: 600;
  cursor: pointer;
  transition: var(--transition);
}

.btn-direct-input:hover {
  border-color: var(--accent);
  color: var(--accent);
  background: var(--accent-glow);
}

.btn-groom-import {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 100%;
  margin-top: 6px;
  padding: 8px 12px;
  background: rgba(16, 185, 129, 0.08);
  border: 1px solid rgba(16, 185, 129, 0.4);
  border-radius: var(--radius-xs);
  color: #10b981;
  font-size: 0.82rem;
  font-weight: 500;
  cursor: pointer;
  transition: all 0.2s;
}

.btn-groom-import:hover {
  background: rgba(16, 185, 129, 0.16);
  border-color: #10b981;
}

/* Modal Styles */
.modal-backdrop {
  position: fixed;
  top: 0;
  left: 0;
  width: 100vw;
  height: 100vh;
  background: rgba(0, 0, 0, 0.7);
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 999;
  padding: 24px;
}

.direct-input-modal {
  background: var(--bg-card);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  width: 100%;
  max-width: 960px;
  max-height: 85vh;
  display: flex;
  flex-direction: column;
  box-shadow: 0 16px 40px rgba(0, 0, 0, 0.5);
  overflow: hidden;
}

.modal-header {
  padding: 16px 20px;
  border-bottom: 1px solid var(--border);
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.btn-close-modal {
  background: none;
  border: none;
  color: var(--text-muted);
  cursor: pointer;
  padding: 4px;
  border-radius: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.btn-close-modal:hover {
  color: var(--text-primary);
  background: var(--bg-hover);
}

.modal-body {
  padding: 20px;
  flex: 1;
  overflow-y: auto;
}

.direct-grid {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 16px;
  height: 100%;
}

@media (max-width: 768px) {
  .direct-grid {
    grid-template-columns: 1fr;
  }
}

.direct-col {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.col-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 0.78rem;
}

.col-title {
  font-weight: 700;
  color: var(--text-primary);
}

.req {
  color: var(--accent);
  font-size: 0.7rem;
  margin-left: 2px;
}

.col-count {
  font-size: 0.72rem;
  color: var(--text-muted);
  font-family: monospace;
}

.direct-textarea {
  flex: 1;
  min-height: 320px;
  background: var(--bg-input);
  border: 1px solid var(--border);
  border-radius: var(--radius-xs);
  padding: 12px;
  color: var(--text-primary);
  font-size: 0.82rem;
  font-family: monospace;
  line-height: 1.5;
  resize: none;
  outline: none;
  transition: var(--transition);
  white-space: pre;
}

.direct-textarea:focus {
  border-color: var(--accent);
  box-shadow: 0 0 0 2px var(--accent-glow);
}

.modal-footer {
  padding: 14px 20px;
  border-top: 1px solid var(--border);
  display: flex;
  justify-content: space-between;
  align-items: center;
  background: var(--bg-secondary);
}

.modal-meta-info {
  font-size: 0.8rem;
  color: var(--text-secondary);
}

.btn-modal-secondary {
  padding: 8px 16px;
  background: var(--bg-card);
  border: 1px solid var(--border);
  color: var(--text-primary);
  border-radius: var(--radius-xs);
  font-size: 0.82rem;
  cursor: pointer;
  transition: var(--transition);
}

.btn-modal-secondary:hover {
  background: var(--bg-hover);
}

.btn-modal-primary {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 18px;
  background: var(--accent-gradient);
  color: white;
  border: none;
  border-radius: var(--radius-xs);
  font-size: 0.85rem;
  font-weight: 700;
  cursor: pointer;
  transition: var(--transition);
}

.btn-modal-primary:hover:not(:disabled) {
  opacity: 0.9;
}

.btn-modal-primary:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.action-options-group {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-bottom: 12px;
  padding: 10px 12px;
  background: rgba(255, 255, 255, 0.02);
  border: 1px solid var(--border);
  border-radius: var(--radius-xs);
}

.toggle-option-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  cursor: pointer;
  user-select: none;
  border-radius: var(--radius-xs);
  transition: var(--transition);
}

.toggle-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.toggle-title {
  font-size: 0.8rem;
  font-weight: 600;
  color: var(--text-primary);
}

.toggle-desc {
  font-size: 0.7rem;
  color: var(--text-muted);
  line-height: 1.3;
}

.switch-toggle {
  position: relative;
  display: inline-block;
  width: 36px;
  height: 20px;
  flex-shrink: 0;
}

.switch-toggle input {
  opacity: 0;
  width: 0;
  height: 0;
}

.switch-slider {
  position: absolute;
  cursor: pointer;
  inset: 0;
  background-color: rgba(255, 255, 255, 0.08);
  border: 1px solid var(--border);
  transition: 0.2s cubic-bezier(0.4, 0, 0.2, 1);
  border-radius: 20px;
}

.switch-slider:before {
  position: absolute;
  content: "";
  height: 14px;
  width: 14px;
  left: 2px;
  bottom: 2px;
  background-color: var(--text-muted);
  transition: 0.2s cubic-bezier(0.4, 0, 0.2, 1);
  border-radius: 50%;
}

.switch-toggle input:checked + .switch-slider {
  background-color: var(--accent-glow, rgba(16, 185, 129, 0.2));
  border-color: var(--accent);
}

.switch-toggle input:checked + .switch-slider:before {
  transform: translateX(16px);
  background-color: var(--accent);
}
</style>
