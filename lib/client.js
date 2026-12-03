/**
 * dsh-whale-catch · Client half
 *
 * 浏览器侧只做两件事：
 *   1. 往右侧栏注册一个 tab 类型 `whale-catch`（带引导页入口），
 *   2. 在 `sidebar.right.pane.tab` 里渲染鱼篓面板。
 *
 * 数据全部来自 Host 的 `/whale-catch/api/`，这里不读会话日志、不猜文件路径，
 * 面板本身只负责"勾选 → 打包 / 归档 / 预览"。
 *
 * 工程约束（对齐官方 UI 插件红线）：
 *   · 纯 JS，零构建、零运行时依赖，只 `require('react')`；
 *   · 不 require 任何 Harness Client 包，样式只用 --dsw-alias-* / --dsw-static-* 主题 token；
 *   · 不碰 DOM 之外的东西，注册全部走 ctx.effect，卸载即释放。
 */
;(function () {
  'use strict'

  var loader = typeof window !== 'undefined' ? window.__ModuleLoader__ : undefined
  if (!loader || typeof loader.load !== 'function') return

  loader.load({
    id: 'dsh-whale-catch',
    factory: function (require) {
      var module = { exports: {} }
      var exports = module.exports
      Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })

      var React = require('react')
      var h = React.createElement

      /** 词典命名空间与 tab kind 共用一个 id，便于对账。 */
      var NS = 'whale-catch'
      var KIND = 'whale-catch'
      var API = '/whale-catch/api/'
      /** 列表一次最多铺多少行；更大的鱼篓用「显示更多」分批渲染。 */
      var PAGE = 200
      /** 浏览器侧 ctx，apply 时赋好；预览按钮靠它取 sidebarRight 打开 Document Preview。 */
      var clientCtx = null

      /** 分类顺序与 Host 的 kinds.js 保持一致。 */
      var KINDS = ['doc', 'sheet', 'slide', 'image', 'code', 'archive', 'media', 'other']
      /**
       * 线性图标（lucide 的路径，24 网格、1.5 描边、currentColor）。
       * 直接内联，不引依赖；每条是 [标签, 属性]。
       */
      var FILE_OUTLINE = [['path', { d: 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z' }], ['path', { d: 'M14 2v4a2 2 0 0 0 2 2h4' }]]
      var ICONS = {
        doc: FILE_OUTLINE.concat([['path', { d: 'M16 13H8' }], ['path', { d: 'M16 17H8' }], ['path', { d: 'M10 9H8' }]]),
        sheet: FILE_OUTLINE.concat([['path', { d: 'M8 13h2' }], ['path', { d: 'M14 13h2' }], ['path', { d: 'M8 17h2' }], ['path', { d: 'M14 17h2' }]]),
        slide: [['path', { d: 'M2 3h20' }], ['path', { d: 'M21 3v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V3' }], ['path', { d: 'm7 21 5-5 5 5' }]],
        image: [['rect', { x: 3, y: 3, width: 18, height: 18, rx: 2 }], ['circle', { cx: 9, cy: 9, r: 2 }], ['path', { d: 'm21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21' }]],
        code: FILE_OUTLINE.concat([['path', { d: 'm10 13-2 2 2 2' }], ['path', { d: 'm14 17 2-2-2-2' }]]),
        archive: [['path', { d: 'M11 21.73a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73z' }], ['path', { d: 'M12 22V12' }], ['path', { d: 'm3.3 7 8.7 5 8.7-5' }]],
        media: [['rect', { x: 3, y: 3, width: 18, height: 18, rx: 2 }], ['path', { d: 'M7 3v18' }], ['path', { d: 'M17 3v18' }], ['path', { d: 'M3 12h18' }], ['path', { d: 'M3 7.5h4' }], ['path', { d: 'M3 16.5h4' }], ['path', { d: 'M17 7.5h4' }], ['path', { d: 'M17 16.5h4' }]],
        other: FILE_OUTLINE,
        refresh: [['path', { d: 'M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8' }], ['path', { d: 'M21 3v5h-5' }], ['path', { d: 'M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16' }], ['path', { d: 'M8 16H3v5' }]],
        more: [['circle', { cx: 5, cy: 12, r: 1 }], ['circle', { cx: 12, cy: 12, r: 1 }], ['circle', { cx: 19, cy: 12, r: 1 }]],
        copy: [['rect', { x: 8, y: 8, width: 14, height: 14, rx: 2 }], ['path', { d: 'M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2' }]],
        diff: [['circle', { cx: 18, cy: 18, r: 3 }], ['circle', { cx: 6, cy: 6, r: 3 }], ['path', { d: 'M13 6h3a2 2 0 0 1 2 2v7' }], ['path', { d: 'M11 18H8a2 2 0 0 1-2-2V9' }]],
        check: [['circle', { cx: 12, cy: 12, r: 10 }], ['path', { d: 'm9 12 2 2 4-4' }]],
        circle: [['circle', { cx: 12, cy: 12, r: 10 }]],
        back: [['path', { d: 'm12 19-7-7 7-7' }], ['path', { d: 'M19 12H5' }]],
        search: [['circle', { cx: 11, cy: 11, r: 8 }], ['path', { d: 'm21 21-4.3-4.3' }]],
        inbox: [['path', { d: 'M22 12h-6l-2 3h-4l-2-3H2' }], ['path', { d: 'M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z' }]],
        tick: [['path', { d: 'M20 6 9 17l-5-5' }]],
        download: [['path', { d: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4' }], ['path', { d: 'm7 10 5 5 5-5' }], ['path', { d: 'M12 15V3' }]],
        box: [['rect', { x: 2, y: 3, width: 20, height: 5, rx: 1 }], ['path', { d: 'M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8' }], ['path', { d: 'M10 12h4' }]],
      }

      /** 分类色：中明度，深浅主题都站得住；分类条、图例和文件图块共用一套。 */
      var KIND_COLOR = {
        doc: '#4f7cf0', sheet: '#2fa67a', slide: '#e5794f', image: '#d3a13f',
        code: '#33a8c2', archive: '#8c8fa3', media: '#d65c72', other: '#7d8590',
      }

      function icon(name, size) {
        var px = size || 16
        var parts = ICONS[name] || ICONS.other
        return h('svg', {
          width: px, height: px, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
          strokeWidth: 1.5, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true,
          focusable: 'false', style: { flex: 'none', display: 'block' },
        }, parts.map(function (part, index) {
          return h(part[0], Object.assign({ key: index }, part[1]))
        }))
      }

      var zh = {
        'tide.more': '更多操作',
        'tide.packed': '已生成 ZIP',
        'tab.title': '鱼篓',
        'tab.guide': '打开深海鱼篓',
        'tab.guideDesc': '这次会话产出的文件都收在这里：预览、打包 zip、归档',
        'header.count': '{count} 个文件',
        'header.size': '{size}',
        'card.eyebrow': '本次会话的产出',
        'card.unit': '个文件',
        'footer.none': '未选择 · 操作作用于全部文件',
        'search.scope': '正文',
        'refresh': '刷新',
        'refreshing': '刷新中…',
        'all': '全部',
        'kind.doc': '文档',
        'kind.sheet': '表格',
        'kind.slide': '演示',
        'kind.image': '图片',
        'kind.code': '代码',
        'kind.archive': '压缩',
        'kind.media': '音视频',
        'kind.other': '其他',
        'empty.title': '鱼篓还是空的',
        'empty.hint': '这次会话还没有产出文件，生成后会自动出现在这里',
        'empty.filter': '这个类别下没有文件',
        'empty.search': '没有匹配的文件',
        'search': '搜索文件',
        'presented': '交付',
        'missing': '已删除',
        'open': '预览',
        'previewUnavailable': '这个文件不在会话工作目录里，暂时不能预览；可以复制路径或归档',
        'previewFailed': '预览打不开；可以复制路径或归档',
        'copy': '复制路径',
        'copied': '路径已复制',
        'select': '选择',
        'selected': '已选 {count} 项',
        'zip': '打包 zip',
        'zipAll': '全部打包',
        'zipEmpty': '先勾选几个文件',
        'zipSkipped': '已跳过 {count} 个超过单文件上限的文件',
        'zipTooLarge': '选中的文件总量超过打包上限',
        'allTooLarge': '选中的文件都超过单文件上限',
        'fileGone': '文件已被删除或移动',
        'tooLargeFile': '文件超过单文件上限',
        'archive': '归档',
        'archived': '已归档 {count} 个文件到 {dir}',
        'archivePartial': '已归档 {count} 个，{failed} 个失败',
        'archiveFailed': '归档失败：{failed} 个文件没有复制成功',
        'archiveDirCwd': '归档目录不能与会话工作目录相同',
        'archivePruned': '清理了 {count} 个旧批次',
        'failed': '操作失败：{message}',
        'loadFailed': '读取鱼篓失败：{message}',
        'needSession': '会话还没就绪，稍等片刻',
        'noCwd': '无法确定会话工作目录：请把会话切到前台再试',
        'truncated': '目录太大，只收了前 {count} 个文件',
        'selectAll': '全选',
        'clear': '清空',
        'sort.aria': '排序',
        'sort.mtime': '最近修改',
        'sort.name': '名称',
        'sort.size': '体积',
        'sort.kind': '类型',
        'showMore': '显示更多（还有 {count} 条）',
        'scanAt': '扫描于 {time}',
        'time.justNow': '刚刚',
        'time.minutesAgo': '{n} 分钟前',
        'changed': '改动',
        'diff': '差异',
        'diff.loading': '读取差异…',
        'diff.binary': '二进制文件，没有可显示的行级差异',
        'diff.oversized': '文件超过内核的对比上限，没有可显示的内容',
        'diff.unavailable': '这条没有可读的差异（扫描或交付声明的文件没有前后快照）',
        'diff.timeout': '读取差异超时了，稍后重试',
        'diff.failed': '读差异失败：{message}',
        'diff.newFile': '新增文件',
        'diff.deletedFile': '已删除',
        'diff.coarse': '差异过大，按整文件替换显示',
        'diff.empty': '内容没有变化',
        'diff.trimmed': '差异太长，只显示前 {count} 行',
        'binary': '二进制',
        'oversizedFile': '过大',
        'group': '按轮分组',
        'group.turn': '第 {n} 轮',
        'group.unmarked': '没有轮次',
        'copyList': '复制清单',
        'copiedList': '清单已复制',
        'mode.current': '本次',
        'mode.history': '历史',
        'history.loading': '读取台账…',
        'receipt.generating': '正在生成回执…',
        'history.failed': '读取台账失败：{message}',
        'history.empty': '还没有归档记录',
        'history.emptyHint': '点「归档」之后，这里会留下可回看的批次',
        'history.files': '{count} 个文件',
        'history.batches': '{count} 个批次',
        'history.receipt': '回执',
        'history.portal': '清单包',
        'portal.full': '打包文件',
        'portal.result': '已装入 {packed} / {total} 个文件，详见 portal.html',
        'verify.button': '校验归档',
        'verify.busy': '正在校验…',
        'verify.ok': '一致',
        'verify.mismatch': '已变化',
        'verify.missing': '缺失或不可读',
        'verify.no-hash': '旧清单无摘要',
        'verify.unsafe-source': '归档路径无效',
        'verify.unknown': '未知状态',
        'verify.empty': '此批次没有可校验文件',
        'portal.generating': '正在生成交付门户…',
        'portal.done': '交付门户已生成',
        'history.hub': '全部会话：{sessions} 个会话 · {runs} 个批次 · {files} 个文件 · {bytes}',
        'history.restore': '还原',
        'history.detail': '详情',
        'history.back': '返回列表',
        'history.compare': '对比当前',
        'history.legacy': '旧归档（无清单）',
        'preflight.title': '交付体检',
        'preflight.checking': '正在体检…',
        'preflight.clean': '没有发现问题，可以交付',
        'preflight.block': '必须处理',
        'preflight.warn': '建议确认',
        'preflight.info': '提示',
        'preflight.continue': '仍然继续',
        'preflight.cancel': '返回修改',
        'preflight.failed': '体检失败：{message}',
        'restore.title': '还原批次',
        'restore.mode.skip': '跳过已存在',
        'restore.mode.rename': '重命名新文件',
        'restore.mode.overwrite': '覆盖（先备份）',
        'restore.plan': '计划',
        'restore.confirm': '开始还原',
        'restore.cancel': '取消',
        'restore.done': '还原完成：{count} 个文件',
        'restore.failed': '还原失败：{message}',
        'restore.empty': '这个批次没有可还原的文件',
        'delivered': '已交付',
        'delivery.mark': '标记已交付',
        'delivery.unmark': '取消已交付',
        'delivery.progress': '已交付 {done} / {total}',
        'delivery.note': '备注',
        'version.label': '查看轮次',
        'search.content': '内容',
        'search.contentPlaceholder': '搜索正文，按回车',
        'search.none': '没有命中',
        'search.scanned': '已搜 {count} 个文件',
        'search.truncated': '达到预算上限，结果可能不全',
        'diff.archiveLoading': '正在读取归档版本…',
        'diff.archiveLabel': '与 {run} 的归档版对比',
        'error.noRun': '这个批次不在归档里',
        'error.noArchiveCopy': '这个文件还没有归档版本',
      }

      var en = {
        'tide.more': 'More actions',
        'tide.packed': 'ZIP ready',
        'tab.title': 'Catch',
        'tab.guide': 'Open Whale Catch',
        'tab.guideDesc': 'Every file this session produced, ready to preview, zip or archive',
        'header.count': '{count} files',
        'header.size': '{size}',
        'card.eyebrow': 'Produced this session',
        'card.unit': 'files',
        'footer.none': 'Nothing selected · actions apply to all',
        'search.scope': 'Text',
        'refresh': 'Refresh',
        'refreshing': 'Refreshing…',
        'all': 'All',
        'kind.doc': 'Docs',
        'kind.sheet': 'Sheets',
        'kind.slide': 'Slides',
        'kind.image': 'Images',
        'kind.code': 'Code',
        'kind.archive': 'Archives',
        'kind.media': 'Media',
        'kind.other': 'Other',
        'empty.title': 'The basket is empty',
        'empty.hint': 'No files yet. They appear here as the session writes them',
        'empty.filter': 'No files in this category',
        'empty.search': 'No matching files',
        'search': 'Search files',
        'presented': 'Delivered',
        'missing': 'Missing',
        'open': 'Open',
        'previewUnavailable': 'This file is outside the session working directory, so it cannot be previewed; copy its path or archive it instead',
        'previewFailed': 'Preview could not open; copy the path or archive the file instead',
        'copy': 'Copy path',
        'copied': 'Path copied',
        'select': 'Select',
        'selected': '{count} selected',
        'zip': 'Zip selected',
        'zipAll': 'Zip all',
        'zipEmpty': 'Select some files first',
        'zipSkipped': 'Skipped {count} file(s) over the per-file size limit',
        'zipTooLarge': 'The selected files exceed the total zip size limit',
        'allTooLarge': 'Every selected file exceeds the per-file size limit',
        'fileGone': 'The file was deleted or moved',
        'tooLargeFile': 'The file exceeds the per-file size limit',
        'archive': 'Archive',
        'archived': 'Archived {count} files to {dir}',
        'archivePartial': 'Archived {count} file(s), {failed} failed',
        'archiveFailed': 'Archive failed for {failed} file(s)',
        'archiveDirCwd': 'The archive directory cannot be the session working directory',
        'archivePruned': 'pruned {count} old batch(es)',
        'failed': 'Failed: {message}',
        'loadFailed': 'Could not load the basket: {message}',
        'needSession': 'The session is not ready yet',
        'noCwd': 'Cannot resolve the session working directory. Bring the session to the front and retry.',
        'truncated': 'Large directory — only the first {count} files were collected',
        'selectAll': 'Select all',
        'clear': 'Clear',
        'sort.aria': 'Sort by',
        'sort.mtime': 'Modified',
        'sort.name': 'Name',
        'sort.size': 'Size',
        'sort.kind': 'Kind',
        'showMore': 'Show more ({count} left)',
        'scanAt': 'scanned {time}',
        'time.justNow': 'just now',
        'time.minutesAgo': '{n} min ago',
        'changed': 'Changed',
        'diff': 'Diff',
        'diff.loading': 'Loading diff…',
        'diff.binary': 'Binary file — no line diff to show',
        'diff.oversized': 'File exceeds the kernel diff limit',
        'diff.unavailable': 'No readable diff for this entry (scans and present declarations have no before/after snapshot)',
        'diff.timeout': 'Timed out while reading the diff — try again',
        'diff.failed': 'Could not load the diff: {message}',
        'diff.newFile': 'New file',
        'diff.deletedFile': 'Deleted',
        'diff.coarse': 'Diff too large — shown as a whole-file replacement',
        'diff.empty': 'No content change',
        'diff.trimmed': 'Diff truncated to the first {count} lines',
        'binary': 'Binary',
        'oversizedFile': 'Too large',
        'group': 'Group by turn',
        'group.turn': 'Turn {n}',
        'group.unmarked': 'No turn',
        'copyList': 'Copy list',
        'copiedList': 'List copied',
        'mode.current': 'This session',
        'mode.history': 'History',
        'history.loading': 'Reading ledger…',
        'receipt.generating': 'Generating receipt…',
        'history.failed': 'Could not read the ledger: {message}',
        'history.empty': 'No archived batches yet',
        'history.emptyHint': 'Archive once and the batch will stay here',
        'history.files': '{count} files',
        'history.batches': '{count} batches',
        'history.receipt': 'Receipt',
        'history.portal': 'Manifest ZIP',
        'portal.full': 'ZIP with files',
        'portal.result': 'Packed {packed} / {total} files. See portal.html.',
        'verify.button': 'Verify archive',
        'verify.busy': 'Verifying…',
        'verify.ok': 'Match',
        'verify.mismatch': 'Changed',
        'verify.missing': 'Missing or unreadable',
        'verify.no-hash': 'No original hash',
        'verify.unsafe-source': 'Invalid archive path',
        'verify.unknown': 'Unknown status',
        'verify.empty': 'No files to verify',
        'portal.generating': 'Building delivery portal…',
        'portal.done': 'Delivery portal ready',
        'history.hub': 'All sessions: {sessions} sessions · {runs} batches · {files} files · {bytes}',
        'history.restore': 'Restore',
        'history.detail': 'Details',
        'history.back': 'Back to list',
        'history.compare': 'Compare current',
        'history.legacy': 'Legacy batch (no manifest)',
        'preflight.title': 'Delivery check',
        'preflight.checking': 'Checking…',
        'preflight.clean': 'No issues — ready to deliver',
        'preflight.block': 'Must fix',
        'preflight.warn': 'Review',
        'preflight.info': 'Info',
        'preflight.continue': 'Continue anyway',
        'preflight.cancel': 'Go back',
        'preflight.failed': 'Check failed: {message}',
        'restore.title': 'Restore batch',
        'restore.mode.skip': 'Skip existing',
        'restore.mode.rename': 'Rename new files',
        'restore.mode.overwrite': 'Overwrite (backup first)',
        'restore.plan': 'Plan',
        'restore.confirm': 'Restore',
        'restore.cancel': 'Cancel',
        'restore.done': 'Restored {count} files',
        'restore.failed': 'Restore failed: {message}',
        'restore.empty': 'Nothing to restore in this batch',
        'delivered': 'Delivered',
        'delivery.mark': 'Mark delivered',
        'delivery.unmark': 'Unmark delivered',
        'delivery.progress': '{done} / {total} delivered',
        'delivery.note': 'Note',
        'version.label': 'Pick turn',
        'search.content': 'Content',
        'search.contentPlaceholder': 'Search file contents, press Enter',
        'search.none': 'No matches',
        'search.scanned': 'Searched {count} files',
        'search.truncated': 'Budget reached — results may be incomplete',
        'diff.archiveLoading': 'Reading archived version…',
        'diff.archiveLabel': 'Against the {run} archive',
        'error.noRun': 'That batch is not in the archive',
        'error.noArchiveCopy': 'No archived version for this file',
      }

      /**
       * 极简插值：把 {name} 换成 values.name。没有翻译就原样返回 key，
       * 免得界面出现 undefined。
       */
      function format(template, values) {
        return String(template).replace(/\{(\w+)\}/g, function (match, key) {
          return values && values[key] !== undefined ? String(values[key]) : match
        })
      }

      function formatBytes(bytes) {
        var n = Number(bytes) || 0
        if (n < 1024) return n + ' B'
        var units = ['KB', 'MB', 'GB', 'TB']
        var value = n / 1024
        var index = 0
        while (value >= 1024 && index < units.length - 1) {
          value /= 1024
          index += 1
        }
        return (value >= 10 ? value.toFixed(0) : value.toFixed(1)) + ' ' + units[index]
      }

      /** 相对时间：一分钟内说"刚刚"，一小时内说"N 分钟前"，更早显示钟点。 */
      function formatTime(ms, t) {
        var n = Number(ms) || 0
        if (n <= 0) return ''
        var diff = Date.now() - n
        if (diff < 60 * 1000) return t('time.justNow')
        if (diff < 60 * 60 * 1000) return format(t('time.minutesAgo'), { n: Math.floor(diff / 60000) })
        var date = new Date(n)
        var pad = function (v) { return String(v).padStart(2, '0') }
        return pad(date.getHours()) + ':' + pad(date.getMinutes())
      }

      /** 绝对时间：台账 / 批次列表用，别把上周的批次说成"3 分钟前"。 */
      function formatDate(ms) {
        var n = Number(ms) || 0
        if (n <= 0) return '—'
        var date = new Date(n)
        var pad = function (v) { return String(v).padStart(2, '0') }
        return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) +
          ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes())
      }

      /** 同源 POST JSON；业务错误直接抛出可读 message。 */
      function postJson(path, body) {
        return fetch(API + path, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(body || {}),
        }).then(function (response) {
          return response.json().then(function (payload) {
            if (!payload || payload.ok !== true) {
              var message = payload && payload.error && payload.error.message
                ? payload.error.message
                : 'HTTP ' + response.status
              throw new Error(message)
            }
            return payload.value
          })
        })
      }

      /** 把 Blob 存成文件；不新开窗口，Desktop 的 window.open deny 管不到这里。 */
      function saveBlob(blob, name) {
        var url = URL.createObjectURL(blob)
        var anchor = document.createElement('a')
        anchor.href = url
        anchor.download = name
        document.body.appendChild(anchor)
        anchor.click()
        document.body.removeChild(anchor)
        setTimeout(function () { URL.revokeObjectURL(url) }, 1000)
      }

      /* ─────────────────────────── 主题 token 速记 ─────────────────────────── */

      /**
       * 面板全部跟随 DSH 主题 token：中性色、边线、表层都来自宿主，
       * 只有 accent（DeepSeek 蓝）标记主操作、选中与交付水位线。
       */
      var C = {
        text: 'var(--dsw-alias-label-primary, inherit)',
        sub: 'var(--dsw-alias-label-secondary, #8a8f98)',
        faint: 'var(--dsw-alias-label-tertiary, #9aa0a6)',
        border: 'var(--dsw-alias-border-l4, rgba(128,128,128,0.22))',
        hairline: 'var(--dsw-alias-border-l5, rgba(128,128,128,0.12))',
        bg: 'var(--dsw-alias-bg-layer-2, rgba(127,127,127,0.07))',
        surface: 'var(--dsw-alias-bg-layer-1, #1f2024)',
        accent: 'var(--dsw-static-deepseek-500, #4176e6)',
        selected: 'var(--dsw-alias-bg-module-platform, rgba(65,118,230,0.12))',
        // 选中 / 按下：从当前文字色混出的一级表层，深浅主题都看得见
        active: 'color-mix(in srgb, currentColor 10%, transparent)',
        danger: 'var(--dsw-alias-label-danger, #d9534f)',
        // 语义色压到中间明度：深浅主题都读得清，又不刺眼
        positive: '#3f9f6a',
        negative: '#d4574f',
        warn: '#b8862e',
        positiveTint: 'rgba(63,159,106,0.12)',
        negativeTint: 'rgba(212,87,79,0.12)',
      }

      var MONO = 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace'

      /** 主按钮 / 次按钮：32 高，8 圆角，次按钮是表层 + 细边。 */
      function buttonStyle(primary, disabled) {
        return {
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '6px',
          height: '32px',
          padding: '0 14px',
          boxSizing: 'border-box',
          borderRadius: '10px',
          border: primary ? '1px solid transparent' : '1px solid ' + C.hairline,
          background: primary ? C.accent : 'color-mix(in srgb, currentColor 5%, transparent)',
          boxShadow: primary ? 'inset 0 1px 0 rgba(255,255,255,0.18), 0 1px 2px rgba(0,0,0,0.18)' : 'none',
          color: primary ? '#fff' : C.text,
          font: 'inherit',
          fontSize: '12px',
          fontWeight: 500,
          lineHeight: '16px',
          cursor: disabled ? 'default' : 'pointer',
          opacity: disabled ? 0.45 : 1,
          whiteSpace: 'nowrap',
        }
      }

      /** 工具栏上的轻按钮：无边框，hover 才出表层。 */
      function ghostStyle(active, disabled) {
        return {
          display: 'inline-flex',
          alignItems: 'center',
          gap: '4px',
          height: '24px',
          padding: '0 8px',
          boxSizing: 'border-box',
          borderRadius: '6px',
          border: 0,
          background: active ? C.active : 'transparent',
          color: active ? C.text : C.sub,
          font: 'inherit',
          fontSize: '12px',
          lineHeight: '16px',
          cursor: disabled ? 'default' : 'pointer',
          opacity: disabled ? 0.45 : 1,
          whiteSpace: 'nowrap',
        }
      }

      /** 分类 / 视图切换：选中是表层一级，不用 accent。 */
      function chipStyle(active) {
        return ghostStyle(active, false)
      }

      /* ─────────────────────────────── 面板 ─────────────────────────────── */

      var TIDE_CSS = `
.wc-tide { position:relative; container-type:inline-size; --wc-accent:var(--dsw-static-deepseek-500,#4176e6); --wc-sub:var(--dsw-alias-label-secondary,#8a8f98); --wc-faint:var(--dsw-alias-label-tertiary,#9aa0a6); --wc-line:var(--dsw-alias-border-l5,rgba(128,128,128,.14)); --wc-ease:cubic-bezier(.22,1,.36,1); }
.wc-tide .wc-tabular { font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace; font-variant-numeric:tabular-nums; }
.wc-tide :is(button,summary,select,input,[role=checkbox]):focus-visible { outline:2px solid var(--wc-accent); outline-offset:1px; }

/* 顶栏 */
.wc-tide .wc-top { display:flex; align-items:center; gap:8px; padding:12px 12px 0; }
.wc-tide .wc-seg { display:inline-flex; padding:2px; gap:2px; border-radius:10px; background:color-mix(in srgb,currentColor 6%,transparent); }
.wc-tide .wc-seg button { height:26px; padding:0 12px; border:0; border-radius:8px; background:transparent; font:inherit; font-size:12px; color:var(--wc-sub); cursor:pointer; }
.wc-tide .wc-seg button[aria-pressed=true] { background:var(--dsw-alias-bg-layer-1,#2a2c31); color:var(--dsw-alias-label-primary,inherit); font-weight:500; box-shadow:0 1px 2px rgba(0,0,0,.14), inset 0 0 0 1px var(--wc-line); }
.wc-tide .wc-icon-btn { display:inline-flex; align-items:center; justify-content:center; width:28px; height:28px; padding:0; border:0; border-radius:8px; background:transparent; color:var(--wc-sub); cursor:pointer; }
.wc-tide .wc-icon-btn:disabled { opacity:.45; cursor:default; }
.wc-tide .wc-icon-btn[data-busy=true] svg { animation:wc-spin 900ms linear infinite; }
@keyframes wc-spin { to { transform:rotate(360deg); } }

/* 渔获卡：一张卡讲清这次会话捞了什么 */
.wc-tide .wc-card { position:relative; margin:12px 12px 4px; padding:16px; border-radius:16px; border:1px solid var(--wc-line); background:linear-gradient(180deg,color-mix(in srgb,var(--wc-accent) 10%,transparent),color-mix(in srgb,var(--wc-accent) 2%,transparent) 72%); overflow:hidden; }
.wc-tide .wc-card-head { display:flex; align-items:center; gap:12px; }
.wc-tide .wc-card-copy { flex:1; min-width:0; }
.wc-tide .wc-eyebrow { font-size:12px; line-height:16px; color:var(--wc-sub); }
.wc-tide .wc-figure { display:flex; align-items:baseline; gap:6px; margin-top:4px; }
.wc-tide .wc-figure b { font-size:30px; line-height:32px; font-weight:500; font-variant-numeric:tabular-nums; color:var(--dsw-alias-label-primary,inherit); }
.wc-tide .wc-figure span { font-size:13px; color:var(--wc-sub); }
.wc-tide .wc-stat { margin-top:4px; font-size:11px; line-height:16px; color:var(--wc-faint); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.wc-tide .wc-stat .add { color:#3f9f6a; } .wc-tide .wc-stat .del { color:#d4574f; }

/* 舷窗：鲸鱼娘住在里面 */
.wc-tide .wc-porthole { position:relative; flex:none; width:68px; height:68px; border-radius:50%; overflow:hidden; background:radial-gradient(circle at 50% 30%,#f2f7fd 0,#d9e7f5 58%,#c3d6ec 100%); box-shadow:0 0 0 3px color-mix(in srgb,currentColor 7%,transparent),0 0 0 4px var(--wc-line),inset 0 2px 8px rgba(18,40,78,.22); }
.wc-tide .wc-porthole img { width:100%; height:100%; object-fit:cover; object-position:50% 12%; mix-blend-mode:multiply; display:block; }
.wc-tide .wc-porthole::after { content:''; position:absolute; inset:0; border-radius:50%; box-shadow:inset 0 -6px 12px rgba(18,40,78,.12); pointer-events:none; }

/* 分类条：一根条讲清份额，图例兼当筛选 */
.wc-tide .wc-bar { display:flex; gap:2px; height:6px; margin-top:16px; border-radius:3px; overflow:hidden; }
.wc-tide .wc-bar i { display:block; min-width:4px; }
.wc-tide .wc-bar[data-filtered=true] i:not([data-on=true]) { opacity:.28; }
.wc-tide .wc-legend { display:flex; flex-wrap:wrap; gap:2px; margin:12px -6px -6px; }
.wc-tide .wc-legend button { display:inline-flex; align-items:center; gap:6px; height:24px; padding:0 6px; border:0; border-radius:6px; background:transparent; font:inherit; font-size:12px; color:var(--wc-sub); cursor:pointer; }
.wc-tide .wc-legend .dot { width:8px; height:8px; border-radius:2px; flex:none; }
.wc-tide .wc-legend .n { font-size:11px; color:var(--wc-faint); }
.wc-tide .wc-legend button[aria-pressed=true] { color:var(--dsw-alias-label-primary,inherit); background:color-mix(in srgb,currentColor 9%,transparent); }
.wc-tide .wc-legend[data-filtered=true] button:not([aria-pressed=true]) { opacity:.55; }

/* 搜索 */
.wc-tide .wc-search { display:flex; align-items:center; gap:8px; flex:1; min-width:0; height:32px; padding:0 4px 0 10px; border-radius:10px; background:color-mix(in srgb,currentColor 5%,transparent); box-shadow:inset 0 0 0 1px var(--wc-line); color:var(--wc-faint); }
.wc-tide .wc-search:focus-within { box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--wc-accent) 60%,transparent); }
.wc-tide .wc-search input { flex:1; min-width:0; border:0; outline:0; background:transparent; font:inherit; font-size:12px; color:var(--dsw-alias-label-primary,inherit); }
.wc-tide .wc-search input::-webkit-search-cancel-button { display:none; }
.wc-tide .wc-scope { flex:none; height:24px; padding:0 8px; border:0; border-radius:7px; background:transparent; font:inherit; font-size:11px; color:var(--wc-faint); cursor:pointer; }
.wc-tide .wc-scope[aria-pressed=true] { background:color-mix(in srgb,var(--wc-accent) 16%,transparent); color:var(--wc-accent); font-weight:500; }

/* 文件行：图块即复选框 */
.wc-tide .wc-list { flex:1; min-height:0; overflow-y:auto; padding:2px 6px 8px; }
.wc-tide .wc-row { position:relative; display:flex; align-items:flex-start; gap:12px; padding:8px 6px 8px 8px; border-radius:12px; cursor:pointer; outline:none; }
.wc-tide .wc-row + .wc-row { margin-top:2px; }
.wc-tide .wc-row:hover { background:color-mix(in srgb,currentColor 4%,transparent); }
.wc-tide .wc-row[aria-checked=true] { background:color-mix(in srgb,var(--wc-accent) 10%,transparent); }
.wc-tide .wc-row[aria-disabled=true] { cursor:default; opacity:.5; }
.wc-tide .wc-tile { position:relative; flex:none; width:32px; height:32px; border-radius:9px; display:grid; place-items:center; color:var(--k); background:color-mix(in srgb,var(--k) 15%,transparent); }
.wc-tide .wc-tile .wc-tick { position:absolute; inset:0; display:grid; place-items:center; border-radius:inherit; background:var(--wc-accent); color:#fff; opacity:0; transform:scale(.6); }
.wc-tide .wc-row[aria-checked=true] .wc-tile .wc-tick { opacity:1; transform:none; }
.wc-tide .wc-row:not([aria-checked=true]):not([aria-disabled=true]):hover .wc-tile .wc-tick { opacity:1; transform:none; background:color-mix(in srgb,var(--wc-accent) 22%,var(--dsw-alias-bg-layer-1,#1f2024)); color:var(--wc-accent); }
.wc-tide .wc-file { text-align:start; background:none; border:0; padding:0; font:inherit; cursor:pointer; }
.wc-tide .wc-file:hover { text-decoration:underline; text-decoration-color:color-mix(in srgb,currentColor 40%,transparent); text-underline-offset:3px; }
.wc-tide .wc-tag { display:inline-flex; align-items:center; gap:4px; }
.wc-tide .wc-more { flex:none; position:relative; opacity:0; }
.wc-tide .wc-row:hover .wc-more, .wc-tide .wc-row:focus-within .wc-more, .wc-tide .wc-more[open] { opacity:1; }
@media (hover:none) { .wc-tide .wc-more { opacity:1; } }
.wc-tide .wc-more summary { list-style:none; display:flex; align-items:center; justify-content:center; width:24px; height:24px; border-radius:6px; color:var(--wc-sub); cursor:pointer; }
.wc-tide .wc-more summary::-webkit-details-marker { display:none; }
.wc-tide .wc-more summary:hover, .wc-tide .wc-more[open] summary { background:color-mix(in srgb,currentColor 10%,transparent); color:var(--dsw-alias-label-primary,inherit); }
.wc-tide .wc-actions { position:absolute; right:0; top:28px; z-index:5; min-width:148px; display:flex; flex-direction:column; gap:2px; padding:4px; border-radius:12px; border:1px solid var(--dsw-alias-border-l4,rgba(128,128,128,.22)); background:var(--dsw-alias-bg-layer-1,#1f2024); box-shadow:0 12px 32px rgba(0,0,0,.22); }
.wc-tide .wc-actions > button { justify-content:flex-start; width:100%; height:30px; border-radius:8px; }
.wc-tide .wc-actions select { height:30px; }
.wc-tide .wc-group { display:flex; align-items:center; gap:8px; padding:16px 8px 6px; font-size:12px; line-height:16px; font-weight:500; color:var(--wc-sub); }
.wc-tide .wc-group::after { content:''; flex:1; height:1px; background:var(--wc-line); }

/* 底栏 */
.wc-tide .wc-foot { display:grid; gap:10px; padding:12px; border-top:1px solid var(--wc-line); background:color-mix(in srgb,currentColor 2%,transparent); }
.wc-tide .wc-water { position:relative; height:4px; border-radius:2px; background:color-mix(in srgb,currentColor 9%,transparent); overflow:hidden; }
.wc-tide .wc-water i { position:absolute; inset:0 auto 0 0; border-radius:2px; background:linear-gradient(90deg,color-mix(in srgb,var(--wc-accent) 70%,transparent),var(--wc-accent)); }

/* 历史：时间线 */
.wc-tide .wc-tl { position:relative; padding:12px 12px 12px 36px; }
.wc-tide .wc-tl::before { content:''; position:absolute; left:19px; top:0; bottom:0; width:1px; background:var(--wc-line); }
.wc-tide .wc-tl:first-child::before { top:20px; }
.wc-tide .wc-tl:last-child::before { bottom:calc(100% - 20px); }
.wc-tide .wc-tl-dot { position:absolute; left:15px; top:16px; width:9px; height:9px; border-radius:50%; box-sizing:border-box; border:2px solid var(--wc-faint); background:var(--dsw-alias-bg-layer-1,#1f2024); }
.wc-tide .wc-tl:first-child .wc-tl-dot { border-color:var(--wc-accent); background:var(--wc-accent); box-shadow:0 0 0 3px color-mix(in srgb,var(--wc-accent) 22%,transparent); }

.wc-tide :is(.wc-icon-btn,.wc-seg button,.wc-ghost,.wc-legend button,.wc-scope):hover:not(:disabled) { color:var(--dsw-alias-label-primary,inherit); }
.wc-tide :is(.wc-icon-btn,.wc-ghost):hover:not(:disabled) { background:color-mix(in srgb,currentColor 8%,transparent); }
.wc-tide .wc-legend button:hover:not([aria-pressed=true]) { background:color-mix(in srgb,currentColor 6%,transparent); }

@keyframes wc-in { from { opacity:0; transform:translateY(6px); } }
@media (prefers-reduced-motion:no-preference) {
  .wc-tide :is(button,summary,.wc-row) { transition:background-color 160ms var(--wc-ease), color 160ms var(--wc-ease), opacity 160ms var(--wc-ease), transform 120ms var(--wc-ease); }
  .wc-tide :is(button,summary):active:not(:disabled) { transform:scale(.97); }
  .wc-tide .wc-tile .wc-tick { transition:opacity 160ms var(--wc-ease), transform 220ms var(--wc-ease), background-color 160ms var(--wc-ease); }
  .wc-tide .wc-bar i, .wc-tide .wc-legend button { transition:opacity 200ms var(--wc-ease), background-color 160ms var(--wc-ease); }
  .wc-tide .wc-water i { transition:width 500ms var(--wc-ease); }
  .wc-tide .wc-row[data-enter] { animation:wc-in 380ms var(--wc-ease) both; }
  .wc-tide .wc-card { animation:wc-in 420ms var(--wc-ease) both; }
}
@media (prefers-reduced-motion:reduce) { .wc-tide .wc-icon-btn[data-busy=true] svg { animation:none; } }
@container (max-width:280px) { .wc-tide .wc-porthole { width:52px; height:52px; } .wc-tide .wc-figure b { font-size:24px; } }
`

      function Panel(props) {
        var t = typeof props.t === 'function' ? props.t : function (key) { return key }
        var sessionId = props.sessionId

        // useSession 是 session 作用域 slot 的标准 prop；这里只借它读 cwd，
        // 读不到就让 Host 自己去 active agent 里找（Host 那边是权威来源）。
        var useSession = typeof props.useSession === 'function' ? props.useSession : null
        var cwd = ''
        if (useSession !== null) {
          var value = useSession(function (snapshot) {
            return snapshot && typeof snapshot.cwd === 'string' ? snapshot.cwd : ''
          })
          if (typeof value === 'string') cwd = value
        }

        var dataState = React.useState(null)
        var data = dataState[0]
        var setData = dataState[1]

        var errorState = React.useState('')
        var error = errorState[0]
        var setError = errorState[1]

        var loadingState = React.useState(true)
        var loading = loadingState[0]
        var setLoading = loadingState[1]

        var busyState = React.useState('')
        var busy = busyState[0]
        var setBusy = busyState[1]

        var filterState = React.useState('all')
        var filter = filterState[0]
        var setFilter = filterState[1]

        var queryState = React.useState('')
        var query = queryState[0]
        var setQuery = queryState[1]

        var selectedState = React.useState(function () { return {} })
        var selected = selectedState[0]
        var setSelected = selectedState[1]

        var noticeState = React.useState('')
        var notice = noticeState[0]
        var setNotice = noticeState[1]

        // 行内 diff：同一时刻只展开一条，重复点同一条即收起。
        var diffState = React.useState(null)
        var diff = diffState[0]
        var setDiff = diffState[1]

        var groupedState = React.useState(false)
        var grouped = groupedState[0]
        var setGrouped = groupedState[1]

        // 排序只影响展示顺序；勾选与差异状态都按路径存，切换排序不会丢。
        var sortState = React.useState('mtime')
        var sortBy = sortState[0]
        var setSortBy = sortState[1]

        // 大列表分批渲染：先铺 PAGE 行，点「显示更多」再追加。
        var limitState = React.useState(PAGE)
        var limit = limitState[0]
        var setLimit = limitState[1]

        // 交付工作台：本次 / 历史两个视图
        var modeState = React.useState('current')
        var mode = modeState[0]
        var setMode = modeState[1]

        // 内容搜索开关与结果
        var contentSearchState = React.useState(false)
        var contentSearch = contentSearchState[0]
        var setContentSearch = contentSearchState[1]
        var searchState = React.useState(null)
        var search = searchState[0]
        var setSearch = searchState[1]

        // 交付体检结果（打包/归档前弹出）
        var preflightState = React.useState(null)
        var preflight = preflightState[0]
        var setPreflight = preflightState[1]

        var mounted = React.useRef(true)
        var loadSeq = React.useRef(0)
        var loadAbort = React.useRef(null)
        var inflight = React.useRef(false)
        var diffSeq = React.useRef(0)
        var diffAbort = React.useRef(null)

        React.useEffect(function () {
          mounted.current = true
          return function () {
            mounted.current = false
            if (loadAbort.current) loadAbort.current.abort()
            if (diffAbort.current) diffAbort.current.abort()
          }
        }, [])

        /** Host 业务码 → 本地化文案；未知 code 才退回服务端 message。 */
        var ERROR_KEYS = {
          'no-cwd': 'noCwd',
          'empty': 'zipEmpty',
          'zip-too-large': 'zipTooLarge',
          'all-too-large': 'allTooLarge',
          'missing': 'fileGone',
          'not-in-basket': 'fileGone',
          'too-large': 'tooLargeFile',
          'bad-session': 'needSession',
          'archive-dir-cwd': 'archiveDirCwd',
        }

        function describeError(payload, status) {
          var error = payload && payload.error
          if (error && Object.prototype.hasOwnProperty.call(ERROR_KEYS, error.code)) return t(ERROR_KEYS[error.code])
          if (error && typeof error.message === 'string' && error.message !== '') return error.message
          return 'HTTP ' + status
        }

        var load = React.useCallback(function (force) {
          // 先让所有在途请求失效：sessionId 变空或页面卸载时，旧响应不能再写回。
          var seq = ++loadSeq.current
          if (loadAbort.current) {
            loadAbort.current.abort()
            loadAbort.current = null
          }
          if (typeof sessionId !== 'string' || sessionId === '') {
            setError(t('needSession'))
            setLoading(false)
            setBusy('')
            inflight.current = false
            return
          }

          // 后发先至的旧响应会把新数据覆盖掉：给每次请求编号，并取消上一笔。
          var controller = typeof AbortController === 'function' ? new AbortController() : null
          loadAbort.current = controller
          inflight.current = true

          var query = '?session=' + encodeURIComponent(sessionId) + (cwd ? '&cwd=' + encodeURIComponent(cwd) : '')
          var options = controller ? { signal: controller.signal } : undefined
          var request
          if (force) {
            setBusy('refresh')
            request = fetch(API + 'refresh', Object.assign({
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ session: sessionId, cwd: cwd || undefined }),
            }, options))
          } else {
            request = fetch(API + 'basket' + query, options)
          }

          request
            .then(function (response) {
              return response.json().then(function (body) { return { response: response, body: body } })
            })
            .then(function (result) {
              if (!mounted.current || seq !== loadSeq.current) return
              if (!result.body || result.body.ok !== true) {
                // no-cwd 这类业务错误直接给本地化文案，不再套一层「读取鱼篓失败」
                setError(describeError(result.body, result.response.status))
                return
              }
              setData(result.body.value)
              setError('')
            })
            .catch(function (cause) {
              if (!mounted.current || seq !== loadSeq.current) return
              if (cause && cause.name === 'AbortError') return
              setError(t('loadFailed', { message: String((cause && cause.message) || cause) }))
            })
            .finally(function () {
              if (!mounted.current || seq !== loadSeq.current) return
              setLoading(false)
              setBusy('')
              inflight.current = false
            })
        }, [sessionId, cwd, t])

        React.useEffect(function () {
          load(false)
        }, [load])

        // 每 5 秒静默刷新一次；页面不可见时跳过，别让后台标签页空转。
        React.useEffect(function () {
          var timer = setInterval(function () {
            if (typeof document !== 'undefined' && document.hidden) return
            // 上一笔还没回来就跳过这一轮，避免慢请求越堆越多。
            if (inflight.current) return
            load(false)
          }, 5000)
          return function () { clearInterval(timer) }
        }, [load])

        React.useEffect(function () {
          if (notice === '') return undefined
          var timer = setTimeout(function () { setNotice('') }, 4000)
          return function () { clearTimeout(timer) }
        }, [notice])

        var files = data && Array.isArray(data.files) ? data.files : []
        var counts = {}
        files.forEach(function (file) {
          if (file.missing) return
          counts[file.kind] = (counts[file.kind] || 0) + 1
        })
        var needle = query.trim().toLowerCase()
        var visible = files.filter(function (file) {
          if (filter !== 'all' && file.kind !== filter) return false
          if (needle === '') return true
          return (
            String(file.name).toLowerCase().indexOf(needle) >= 0 ||
            String(file.rel).toLowerCase().indexOf(needle) >= 0 ||
            (typeof file.description === 'string' && file.description.toLowerCase().indexOf(needle) >= 0)
          )
        })
        var chosen = visible.filter(function (file) { return selected[file.path] === true && !file.missing })
        var chosenAll = files.filter(function (file) { return selected[file.path] === true && !file.missing })
        var totals = data && data.totals ? data.totals : { count: 0, bytes: 0 }
        var deliveredCount = files.filter(function (file) { return file.delivery && file.delivery.state === 'done' }).length

        /** 排序：已删除的永远沉底，其余按所选维度。 */
        var sorted = visible.slice().sort(function (a, b) {
          if (a.missing !== b.missing) return a.missing ? 1 : -1
          if (sortBy === 'name') {
            return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) || a.path.localeCompare(b.path)
          }
          if (sortBy === 'size') return (b.size || 0) - (a.size || 0) || a.name.localeCompare(b.name)
          if (sortBy === 'kind') return String(a.kind).localeCompare(String(b.kind)) || (b.mtimeMs || 0) - (a.mtimeMs || 0)
          return (b.mtimeMs || 0) - (a.mtimeMs || 0) || a.name.localeCompare(b.name)
        })
        var shown = sorted.slice(0, limit)

        function toggle(file) {
          if (file.missing) return
          setSelected(function (previous) {
            var next = Object.assign({}, previous)
            if (next[file.path]) delete next[file.path]
            else next[file.path] = true
            return next
          })
        }

        function toggleAll() {
          if (chosen.length === visible.filter(function (f) { return !f.missing }).length && chosen.length > 0) {
            setSelected({})
            return
          }
          var next = {}
          visible.forEach(function (file) { if (!file.missing) next[file.path] = true })
          setSelected(next)
        }

        function post(path, body) {
          return fetch(API + path, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
          }).then(function (response) {
            return response.json().then(function (payload) {
              if (!payload.ok) throw new Error(describeError(payload, response.status))
              return payload.value
            })
          })
        }

        function downloadZip(paths) {
          if (paths.length === 0) {
            setNotice(t('zipEmpty'))
            return
          }
          setBusy('zip')
          fetch(API + 'zip', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ session: sessionId, paths: paths, cwd: cwd || undefined }),
          })
            .then(function (response) {
              if (!response.ok) {
                return response.json().then(function (payload) {
                  throw new Error(describeError(payload, response.status))
                })
              }
              var disposition = response.headers.get('content-disposition') || ''
              var match = /filename\*=UTF-8''([^;]+)/i.exec(disposition)
              var name = match ? decodeURIComponent(match[1]) : 'whale-catch.zip'
              // Host 在打包时会把超过单文件上限的文件剔除，并通过响应头告诉这里有几条
              var skipped = Number(response.headers.get('x-whale-catch-skipped') || 0) || 0
              return response.blob().then(function (blob) { return { blob: blob, name: name, skipped: skipped } })
            })
            .then(function (file) {
              var url = URL.createObjectURL(file.blob)
              var anchor = document.createElement('a')
              anchor.href = url
              anchor.download = file.name
              document.body.appendChild(anchor)
              anchor.click()
              document.body.removeChild(anchor)
              setTimeout(function () { URL.revokeObjectURL(url) }, 1000)
              setNotice(file.skipped > 0 ? t('zipSkipped', { count: file.skipped }) : t('tide.packed'))
            })
            .catch(function (cause) {
              setNotice(t('failed', { message: String((cause && cause.message) || cause) }))
            })
            .finally(function () { setBusy('') })
        }

        function archive(paths) {
          if (paths.length === 0) {
            setNotice(t('zipEmpty'))
            return
          }
          setBusy('archive')
          post('archive', { session: sessionId, paths: paths, cwd: cwd || undefined })
            .then(function (result) {
              var copied = Array.isArray(result.copied) ? result.copied.length : 0
              var failed = Array.isArray(result.failed) ? result.failed.length : 0
              var pruned = Array.isArray(result.pruned) ? result.pruned.length : 0
              if (failed > 0 && copied === 0) {
                setNotice(t('archiveFailed', { failed: failed }))
              } else if (failed > 0) {
                setNotice(t('archivePartial', { count: copied, failed: failed }))
              } else {
                var message = t('archived', { count: copied, dir: result.dir })
                if (pruned > 0) message += ' · ' + format(t('archivePruned'), { count: pruned })
                setNotice(message)
              }
            })
            .catch(function (cause) {
              setNotice(t('failed', { message: String((cause && cause.message) || cause) }))
            })
            .finally(function () { setBusy('') })
        }

        /** 打包 / 归档前先体检：block 项直接拦住，其余给一次确认。 */
        function guard(kind, paths) {
          var list = Array.isArray(paths) ? paths : []
          if (list.length === 0) {
            setNotice(t('zipEmpty'))
            return
          }
          setBusy('preflight')
          post('preflight', { session: sessionId, paths: list, cwd: cwd || undefined })
            .then(function (value) {
              setBusy('')
              if (!value || !Array.isArray(value.issues) || value.issues.length === 0) {
                if (kind === 'zip') downloadZip(list)
                else archive(list)
                return
              }
              setPreflight({ kind: kind, paths: list, value: value })
            })
            .catch(function (cause) {
              setBusy('')
              setNotice(t('preflight.failed', { message: String((cause && cause.message) || cause) }))
            })
        }

        /** 内容搜索：只读文件头，命中行带行号，点一下直接跳预览。 */
        function runContentSearch() {
          var q = query.trim()
          if (q === '') {
            setSearch(null)
            return
          }
          setSearch({ loading: true, query: q })
          fetch(API + 'search?session=' + encodeURIComponent(sessionId) + '&q=' + encodeURIComponent(q) + '&limit=20')
            .then(function (response) {
              return response.json().then(function (body) { return { status: response.status, body: body } })
            })
            .then(function (result) {
              if (!mounted.current) return
              if (!result.body || result.body.ok !== true) {
                setSearch({ error: describeError(result.body, result.status), query: q })
                return
              }
              setSearch({ data: result.body.value, query: q })
            })
            .catch(function (cause) {
              if (!mounted.current) return
              setSearch({ error: String((cause && cause.message) || cause), query: q })
            })
        }

        /** 交付状态；备注暂时沿用已有值，避免误清空。 */
        function toggleDelivery(file) {
          var done = file.delivery && file.delivery.state === 'done'
          post('delivery', {
            session: sessionId,
            path: file.path,
            state: done ? 'undone' : 'done',
            note: (file.delivery && file.delivery.note) || '',
          })
            .then(function (value) {
              if (!mounted.current) return
              setData(function (previous) {
                if (previous === null) return previous
                var next = Object.assign({}, previous)
                next.files = (previous.files || []).map(function (item) {
                  return item.path === file.path ? Object.assign({}, item, { delivery: value }) : item
                })
                return next
              })
              setNotice(done ? t('delivery.unmark') : t('delivery.mark'))
            })
            .catch(function (cause) {
              setNotice(t('failed', { message: String((cause && cause.message) || cause) }))
            })
        }

        /** 跳到 Document Preview 的某一行；没有原生地址就退回复制「路径:行号」。 */
        function openAtLine(file, line) {
          var right = null
          try {
            right = clientCtx && typeof clientCtx.get === 'function' ? clientCtx.get('sidebarRight') : null
          } catch (e) {
            right = null
          }
          if (right !== null && right !== undefined && typeof right.openResource === 'function' && typeof file.native === 'string') {
            try {
              right.openResource(file.native, { kind: 'text', params: { line: line } })
              return
            } catch (e) {
              // 落到复制路径
            }
          }
          copyText(file.path + ':' + line, t('copied'))
        }

        /**
         * 预览统一走 DSH 的 Document Preview。
         *
         * 不能用 window.open：Desktop 的 Electron 主进程把所有新窗口都 deny
         * （只把 https 外链交给系统浏览器），http 的本机 /file 地址会被静默拦掉，
         * 表现就是「点预览没反应」。Host 已经为 cwd 内文件生成好
         * `dsh-resource://file/session/…` 地址，这里直接让右侧栏认领；
         * cwd 外文件没有地址，明确给一句提示，不再假装能打开。
         */
        function openPreview(file) {
          if (file.missing) return
          var right = null
          try {
            right = clientCtx && typeof clientCtx.get === 'function' ? clientCtx.get('sidebarRight') : null
          } catch (e) {
            right = null
          }
          if (right === null || right === undefined || typeof right.openResource !== 'function' ||
              typeof file.native !== 'string' || file.native === '') {
            setNotice(t('previewUnavailable'))
            return
          }
          try {
            right.openResource(file.native, { kind: 'text' })
          } catch (e) {
            setNotice(t('previewFailed'))
          }
        }

        function copyText(text, done) {
          if (typeof navigator !== 'undefined' && navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(function () { setNotice(done) }, function () { setNotice(text) })
            return
          }
          // 没有 clipboard API（非安全上下文）时至少把内容摊在界面上，别假装复制成功
          setNotice(text)
        }

        function copyPath(file) {
          copyText(file.path, t('copied'))
        }

        /** 当前列表 → Markdown 清单：贴进周报、Issue、群聊都能直接读。 */
        function copyList(list) {
          if (list.length === 0) {
            setNotice(t('zipEmpty'))
            return
          }
          var lines = ['# ' + t('tab.title'), '']
          if (data && typeof data.cwd === 'string' && data.cwd !== '') lines.push('`' + data.cwd + '`', '')
          list.forEach(function (file) {
            var bits = ['- **' + file.name + '**', '`' + file.rel + '`', formatBytes(file.size)]
            if (typeof file.added === 'number') bits.push('+' + file.added + ' −' + file.deleted)
            if (typeof file.turn === 'number') bits.push(format(t('group.turn'), { n: file.turn }))
            if (file.description) bits.push(file.description)
            lines.push(bits.join(' · '))
          })
          copyText(lines.join('\n'), t('copiedList'))
        }

        /**
         * 差异接口的业务码 → 本地化文案。服务端 message 是中文的，
         * 英文界面下只在未知错误里兜底一次，别整句漏出去。
         */
        function describeDiffError(payload, status) {
          var error = payload && payload.error
          var code = error && error.code
          if (code === 'diff-timeout') return t('diff.timeout')
          if (code === 'no-diff' || code === 'no-change' || code === 'not-in-basket' || code === 'no-session') {
            return t('diff.unavailable')
          }
          if (error && typeof error.message === 'string' && error.message !== '') {
            return t('diff.failed', { message: error.message })
          }
          return t('diff.failed', { message: 'HTTP ' + status })
        }

        function toggleDiff(file, turn) {
          var wantedTurn = Number.isFinite(turn) ? Math.trunc(turn) : null
          var seq = ++diffSeq.current
          if (diffAbort.current) {
            diffAbort.current.abort()
            diffAbort.current = null
          }
          // 点「差异」按钮时再点一次是同一条 → 收起；从轮次下拉进来则总是切换
          if (wantedTurn === null && diff !== null && diff.path === file.path) {
            setDiff(null)
            return
          }
          if (typeof sessionId !== 'string' || sessionId === '') return

          setDiff({ path: file.path, loading: true, turn: wantedTurn })
          var controller = typeof AbortController === 'function' ? new AbortController() : null
          diffAbort.current = controller
          fetch(
            API + 'diff?session=' + encodeURIComponent(sessionId) + '&path=' + encodeURIComponent(file.path) +
              (wantedTurn === null ? '' : '&turn=' + wantedTurn),
            controller ? { signal: controller.signal } : undefined,
          )
            .then(function (response) {
              return response.json().then(function (body) { return { status: response.status, body: body } })
            })
            .then(function (result) {
              // 双击收起、或切到另一条之后，旧响应不能再把 diff 设回来。
              if (!mounted.current || seq !== diffSeq.current) return
              if (!result.body || result.body.ok !== true) {
                setDiff({ path: file.path, error: describeDiffError(result.body, result.status), turn: wantedTurn })
                return
              }
              setDiff({ path: file.path, data: result.body.value, turn: wantedTurn })
            })
            .catch(function (cause) {
              if (!mounted.current || seq !== diffSeq.current) return
              if (cause && cause.name === 'AbortError') return
              setDiff({ path: file.path, error: t('diff.failed', { message: String((cause && cause.message) || cause) }) })
            })
        }

        /**
         * 展开在某一行下面的差异块。数据来自 `/diff`，只读内核留好的对比，
         * 这里不重算任何内容；binary / oversized 直接给一句人话。
         */
        function diffBlock(file) {
          if (diff === null || diff.path !== file.path) return null

          var parts = []
          if (diff.loading) {
            parts.push(h('div', { key: 'loading', style: { color: C.sub } }, t('diff.loading')))
          } else if (diff.error) {
            parts.push(h('div', { key: 'error', style: { color: 'var(--dsw-alias-label-danger, #d9534f)' } }, diff.error))
          } else {
            var body = diff.data || {}
            var notes = []
            if (body.before === false) notes.push(h('span', { key: 'new', style: { color: C.positive } }, t('diff.newFile')))
            if (body.after === false) notes.push(h('span', { key: 'del', style: { color: C.negative } }, t('diff.deletedFile')))
            if (body.coarse) notes.push(h('span', { key: 'coarse' }, t('diff.coarse')))

            if (body.kind === 'binary') {
              notes.push(h('span', { key: 'binary' }, t('diff.binary')))
            } else if (body.kind === 'oversized') {
              notes.push(h('span', { key: 'oversized' }, t('diff.oversized')))
            } else {
              var hunks = Array.isArray(body.hunks) ? body.hunks : []
              var shown = 0
              hunks.forEach(function (hunk) { shown += Array.isArray(hunk.lines) ? hunk.lines.length : 0 })
              if (body.trimmed) notes.push(h('span', { key: 'trimmed' }, format(t('diff.trimmed'), { count: shown })))
              if (hunks.length === 0) notes.push(h('span', { key: 'empty' }, t('diff.empty')))

              if (hunks.length > 0) {
                var lines = []
                hunks.forEach(function (hunk, hunkIndex) {
                  lines.push(h('div', {
                    key: 'h' + hunkIndex,
                    style: { padding: '2px 8px', color: C.faint, background: C.bg },
                  }, '@@ -' + hunk.oldStart + ',' + hunk.oldLines + ' +' + hunk.newStart + ',' + hunk.newLines + ' @@'))
                  var bodyLines = Array.isArray(hunk.lines) ? hunk.lines : []
                  bodyLines.forEach(function (line, lineIndex) {
                    // 一条 hunk 最多铺 300 行：再长说明 Host 的裁剪没生效，别把面板撑爆
                    if (lineIndex >= 300) return
                    var text = String(line)
                    var head = text.charAt(0)
                    var tone = head === '+' ? C.positive : head === '-' ? C.negative : C.sub
                    var tint = head === '+' ? C.positiveTint : head === '-' ? C.negativeTint : 'transparent'
                    lines.push(h('div', {
                      key: 'l' + hunkIndex + '-' + lineIndex,
                      style: { padding: '0 8px', whiteSpace: 'pre', color: tone, background: tint },
                    }, text))
                  })
                })
                parts.push(h('div', {
                  key: 'lines',
                  style: {
                    marginTop: '4px',
                    maxHeight: '260px',
                    overflow: 'auto',
                    border: '1px solid ' + C.hairline,
                    borderRadius: '8px',
                    background: C.surface,
                    fontFamily: MONO,
                    fontSize: '11px',
                    lineHeight: '16px',
                  },
                }, lines))
              }
            }

            if (notes.length > 0) {
              parts.unshift(h('div', {
                key: 'notes',
                style: {
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '8px',
                  fontSize: '11px',
                  lineHeight: '16px',
                  color: C.sub,
                  marginBottom: parts.length > 0 ? '4px' : '0',
                },
              }, notes))
            }
          }

          return h('div', {
            key: file.path + ':diff',
            style: {
              padding: '0 6px 8px 52px',
            },
          }, parts)
        }

        /** 内容搜索结果：按文件分组，命中行可点。 */
        function renderSearchResults() {
          if (search === null) return null
          var wrap = function (node) {
            return h('div', { style: { flex: 1, minHeight: 0, overflowY: 'auto', padding: '8px 12px' } }, node)
          }
          if (search.loading) return wrap(h('div', { style: { color: C.sub } }, t('history.loading')))
          if (search.error) return wrap(h('div', { style: { color: 'var(--dsw-alias-label-danger, #d9534f)' } }, search.error))
          var data = search.data || {}
          var found = Array.isArray(data.files) ? data.files : []
          if (found.length === 0) return wrap(h('div', { style: { color: C.sub } }, t('search.none')))

          var nodes = []
          found.forEach(function (item) {
            var current = null
            for (var index = 0; index < files.length; index += 1) {
              if (files[index].path === item.path) {
                current = files[index]
                break
              }
            }
            var hitNodes = (Array.isArray(item.hits) ? item.hits : []).map(function (hit, hitIndex) {
              return h('div', {
                key: 'hit' + hitIndex,
                onClick: function () {
                  if (current !== null) openAtLine(current, hit.line)
                  else copyText(item.path + ':' + hit.line, t('copied'))
                },
                style: {
                  fontSize: '12px',
                  color: C.sub,
                  lineHeight: '20px',
                  cursor: 'pointer',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                },
              },
              h('span', { style: { display: 'inline-block', minWidth: '28px', color: C.faint, marginRight: '8px', fontFamily: MONO, fontSize: '11px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' } }, String(hit.line)),
              hit.text)
            })
            nodes.push(h('div', {
              key: item.path,
              style: { padding: '8px 0', borderBottom: '1px solid ' + C.hairline },
            },
            h('div', { style: { fontSize: '13px', fontWeight: 500, lineHeight: '20px', color: C.text, marginBottom: '4px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: item.path }, item.rel || item.name),
            hitNodes))
          })
          nodes.push(h('div', { style: { fontSize: '11px', color: C.faint, paddingTop: '8px' } },
            format(t('search.scanned'), { count: Number(data.scanned) || 0 }) +
              (data.truncated ? ' · ' + t('search.truncated') : '')))
          return wrap(nodes)
        }

        /** 体检结果弹层：block 项没有「继续」，warn 项允许确认后放行。 */
        function preflightOverlay() {
          if (preflight === null) return null
          var value = preflight.value || {}
          var issues = Array.isArray(value.issues) ? value.issues : []
          var summary = value.summary || {}
          var blockCount = Number(summary.block) || 0
          var levelText = { block: t('preflight.block'), warn: t('preflight.warn'), info: t('preflight.info') }
          var levelColor = { block: C.negative, warn: C.warn, info: C.sub }
          var current = preflight
          return h('div', {
            style: {
              position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex',
              alignItems: 'center', justifyContent: 'center', padding: '12px', zIndex: 30,
            },
          },
          h('div', {
            role: 'dialog',
            'aria-modal': true,
            style: {
              width: '100%', maxHeight: '85%', display: 'flex', flexDirection: 'column',
              background: C.surface, border: '1px solid ' + C.border,
              borderRadius: '12px', padding: '16px', boxSizing: 'border-box',
              boxShadow: '0 8px 24px rgba(0,0,0,0.18)',
            },
          },
          h('div', { style: { fontSize: '13px', fontWeight: 500, lineHeight: '20px' } }, t('preflight.title')),
          h('div', { style: { fontSize: '12px', color: C.sub, margin: '4px 0 12px' } },
            issues.length === 0
              ? t('preflight.clean')
              : (blockCount > 0 ? t('preflight.block') : t('preflight.warn')) + ' · ' + String(issues.length)),
          h('div', {
            style: {
              flex: 1, minHeight: '80px', maxHeight: '240px', overflowY: 'auto',
              border: '1px solid ' + C.hairline, borderRadius: '8px', padding: '4px 8px',
            },
          },
          issues.map(function (issue, index) {
            return h('div', { key: 'issue' + index, style: { fontSize: '12px', padding: '4px 0', lineHeight: '16px' } },
              h('span', { style: { color: levelColor[issue.level] || C.sub, marginRight: '8px' } }, levelText[issue.level] || issue.level),
              h('span', { style: { color: C.text } }, issue.rel || issue.code || ''),
              issue.detail ? h('span', { style: { color: C.sub } }, ' · ' + issue.detail) : null)
          })),
          h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '16px' } },
            h('button', {
              type: 'button',
              onClick: function () { setPreflight(null) },
              style: buttonStyle(false, false),
            }, t('preflight.cancel')),
            h('button', {
              type: 'button',
              disabled: blockCount > 0 || busy !== '',
              onClick: function () {
                setPreflight(null)
                if (current.kind === 'zip') downloadZip(current.paths)
                else archive(current.paths)
              },
              style: buttonStyle(true, blockCount > 0 || busy !== ''),
            }, t('preflight.continue')))))
        }

        /* ── 渲染 ── */

        var rootStyle = {
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          height: '100%',
          // 右侧栏只有两三百像素：根节点必须自己兜住宽度，
          // 否则一条不换行的中文文件名会把整栏顶宽、操作按钮被切掉。
          width: '100%',
          minWidth: 0,
          minHeight: 0,
          overflow: 'hidden',
          boxSizing: 'border-box',
          fontSize: '13px',
          lineHeight: '20px',
          color: C.text,
        }

        var topBar = h(React.Fragment, null,
          h('style', null, TIDE_CSS),
          h('div', { className: 'wc-top' },
            h('div', { className: 'wc-seg', role: 'group' },
              ['current', 'history'].map(function (item) {
                return h('button', { key: item, type: 'button', 'aria-pressed': mode === item,
                  onClick: function () { setMode(item) },
                }, t('mode.' + item))
              })),
            h('span', { style: { flex: 1 } }),
            mode === 'current'
              ? h('button', { type: 'button', className: 'wc-icon-btn', disabled: busy !== '',
                'data-busy': busy === 'refresh', title: busy === 'refresh' ? t('refreshing') : t('refresh'),
                'aria-label': busy === 'refresh' ? t('refreshing') : t('refresh'),
                onClick: function () { load(true) },
              }, icon('refresh'))
              : null))

        if (mode === 'history') {
          return h('div', { className: 'wc-tide', style: rootStyle },
          topBar,
          h(HistoryPanel, {
            sessionId: sessionId,
            t: t,
            currentFiles: files,
            onBack: function () { setMode('current') },
          }))
        }

        var liveFiles = files.filter(function (file) { return !file.missing })
        var liveCount = liveFiles.length

        /* 渔获卡：大数字 + 分类份额条 + 图例（图例即筛选） */
        var card = null
        if (files.length > 0) {
          var kindsPresent = KINDS.filter(function (kind) { return (counts[kind] || 0) > 0 })
          var filtered = filter !== 'all'
          var pick = function (kind) {
            setFilter(filter === kind ? 'all' : kind)
            setLimit(PAGE)
          }
          var stat = [h('span', { key: 'b' }, formatBytes(totals.bytes))]
          if (Number(totals.changed) > 0 && (Number(totals.added) > 0 || Number(totals.deleted) > 0)) {
            stat.push(' · ', h('span', { key: 'a', className: 'add' }, '+' + (Number(totals.added) || 0)),
              ' ', h('span', { key: 'd', className: 'del' }, '−' + (Number(totals.deleted) || 0)))
          }
          card = h('section', { className: 'wc-card', 'aria-label': 'Whale Catch' },
            h('div', { className: 'wc-card-head' },
              h('div', { className: 'wc-card-copy' },
                h('div', { className: 'wc-eyebrow' }, t('card.eyebrow')),
                h('div', { className: 'wc-figure' },
                  h('b', null, String(totals.count || liveCount)),
                  h('span', null, t('card.unit'))),
                h('div', { className: 'wc-stat wc-tabular' }, stat)),
              h('div', { className: 'wc-porthole', 'aria-hidden': true }, h(WhaleIcon, { size: '100%' }))),
            liveCount > 0
              ? h('div', { className: 'wc-bar', 'data-filtered': filtered, 'aria-hidden': true },
                kindsPresent.map(function (kind) {
                  return h('i', { key: kind, 'data-on': filter === kind, style: { flexGrow: counts[kind], background: KIND_COLOR[kind] } })
                }))
              : null,
            h('div', { className: 'wc-legend', role: 'group', 'data-filtered': filtered },
              kindsPresent.map(function (kind) {
                return h('button', {
                  key: kind,
                  type: 'button',
                  'aria-pressed': filter === kind,
                  onClick: function () { pick(kind) },
                },
                h('span', { className: 'dot', style: { background: KIND_COLOR[kind] } }),
                t('kind.' + kind),
                h('span', { className: 'n wc-tabular' }, String(counts[kind])))
              }),
              filtered
                ? h('button', { type: 'button', onClick: function () { setFilter('all'); setLimit(PAGE) } }, t('all'))
                : null))
        }

        var rowByPath = {}
        shown.forEach(function (file, index) {
          var isSelected = selected[file.path] === true
          var delivered = file.delivery && file.delivery.state === 'done'
          var tags = []
          tags.push(h('span', { key: 'size', className: 'wc-tabular' }, formatBytes(file.size)))
          if (file.mtimeMs > 0) tags.push(h('span', { key: 'time' }, formatTime(file.mtimeMs, t)))
          if (Array.isArray(file.sources) && file.sources.indexOf('presented') >= 0) tags.push(h('span', { key: 'presented' }, t('presented')))
          if (Array.isArray(file.sources) && file.sources.indexOf('changed') >= 0) tags.push(h('span', { key: 'changed' }, t('changed')))
          if (file.binary) tags.push(h('span', { key: 'binary' }, t('binary')))
          if (file.oversized) tags.push(h('span', { key: 'oversized' }, t('oversizedFile')))
          if (file.missing) tags.push(h('span', { key: 'missing', style: { color: C.negative } }, t('missing')))
          if (delivered) {
            tags.push(h('span', { key: 'delivered', className: 'wc-tag', style: { color: C.positive } }, icon('check', 12), t('delivered')))
          }
          var tagNodes = []
          tags.forEach(function (node, i) {
            if (i > 0) tagNodes.push(h('span', { key: 'sep' + i, 'aria-hidden': true, style: { opacity: 0.6 } }, ' · '))
            tagNodes.push(node)
          })

          rowByPath[file.path] = h('div', {
            key: file.path,
            className: 'wc-row',
            role: 'checkbox',
            tabIndex: file.missing ? -1 : 0,
            'aria-checked': isSelected,
            'aria-disabled': file.missing || undefined,
            'aria-label': t('select') + ' ' + file.name,
            'data-enter': index < 8 ? '' : undefined,
            onClick: function () { toggle(file) },
            onKeyDown: function (event) {
              if (event.target !== event.currentTarget) return
              if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); toggle(file) }
            },
            style: index < 8 ? { animationDelay: (index * 40) + 'ms' } : undefined,
          },
          h('span', { className: 'wc-tile', style: { '--k': file.missing ? C.faint : (KIND_COLOR[file.kind] || KIND_COLOR.other) } },
            icon(file.kind),
            h('span', { className: 'wc-tick' }, icon('tick', 16))),
          h('div', { style: { minWidth: 0, flex: 1 } },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 } },
              h('button', {
                type: 'button', className: 'wc-file', disabled: file.missing, tabIndex: -1,
                onClick: function (event) { event.stopPropagation(); openPreview(file) },
                title: file.name,
                style: {
                  fontSize: '13px',
                  fontWeight: 500,
                  color: C.text,
                  lineHeight: '20px',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  flex: '0 1 auto',
                  minWidth: 0,
                  textDecoration: file.missing ? 'line-through' : undefined,
                },
              }, file.name),
              h('span', { style: { flex: 1 } }),
              typeof file.added === 'number'
                ? h('span', {
                  title: '+' + file.added + ' / −' + file.deleted,
                  className: 'wc-tabular',
                  style: { display: 'inline-flex', gap: '4px', flex: 'none', fontSize: '11px', lineHeight: '16px' },
                },
                h('span', { style: { color: C.positive } }, '+' + file.added),
                h('span', { style: { color: C.negative } }, '−' + file.deleted))
                : null,
            ),
            h('div', {
              title: file.rel + (file.description ? '\n' + file.description : ''),
              style: { fontSize: '12px', color: C.sub, lineHeight: '16px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
            }, (file.description ? file.description + ' · ' : '') + file.rel),
            h('div', {
              style: { fontSize: '11px', color: C.faint, lineHeight: '16px', marginTop: '4px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
            }, tagNodes),
          ),
          h('details', { className: 'wc-more', onClick: function (event) { event.stopPropagation() } },
            h('summary', { title: t('tide.more'), 'aria-label': t('tide.more') + ' · ' + file.name }, icon('more')),
            h('div', { className: 'wc-actions' },
            h('button', {
              type: 'button',
              className: 'wc-ghost',
              disabled: file.missing,
              onClick: function (event) { event.stopPropagation(); openPreview(file) },
              style: ghostStyle(false, file.missing),
            }, icon('doc'), t('open')),
            file.diffable
              ? h('button', {
                type: 'button',
                className: 'wc-ghost',
                onClick: function (event) { event.stopPropagation(); toggleDiff(file) },
                style: ghostStyle(diff !== null && diff.path === file.path, false),
              }, icon('diff'), t('diff'))
              : null,
            file.changeCount > 1
              ? h('select', {
                title: t('version.label'),
                'aria-label': t('version.label'),
                value: diff !== null && diff.path === file.path && diff.turn !== null ? String(diff.turn) : '',
                onClick: function (event) { event.stopPropagation() },
                onChange: function (event) {
                  if (event.target.value === '') return
                  toggleDiff(file, Number(event.target.value))
                },
                style: {
                  font: 'inherit',
                  fontSize: '12px',
                  padding: '0 6px',
                  borderRadius: '8px',
                  border: '1px solid ' + C.hairline,
                  background: 'transparent',
                  color: C.sub,
                  cursor: 'pointer',
                },
              },
              h('option', { value: '' }, t('version.label')),
              (file.changeTurns || []).map(function (turn) {
                return h('option', { key: 'v' + turn, value: String(turn) }, format(t('group.turn'), { n: turn }))
              }))
              : null,
            file.missing
              ? null
              : h('button', {
                type: 'button',
                className: 'wc-ghost',
                onClick: function (event) { event.stopPropagation(); toggleDelivery(file) },
                style: Object.assign(ghostStyle(false, false), delivered ? { color: C.positive } : null),
              }, icon(delivered ? 'check' : 'circle'), delivered ? t('delivery.unmark') : t('delivery.mark')),
            h('button', {
              type: 'button',
              className: 'wc-ghost',
              'aria-label': t('copy') + ' ' + file.name,
              onClick: function (event) { event.stopPropagation(); copyPath(file) },
              style: ghostStyle(false, false),
            }, icon('copy'), t('copy')),
          )))
        })

        /** 差异块紧跟在所属行后面：分组与非分组共用同一份行元素。 */
        function pushRow(target, file) {
          var row = rowByPath[file.path]
          if (row === undefined) return
          target.push(row)
          // 只给"当前仍可看差异"的行挂展开块：Host 重启或条目被替换后，
          // 残留的 diff 状态不该在没有「差异」按钮的行下面冒出来
          if (!file.diffable) return
          var block = diffBlock(file)
          if (block !== null) target.push(block)
        }

        var rowNodes = []
        if (grouped) {
          var buckets = []
          var bucketByTurn = {}
          shown.forEach(function (file) {
            var key = typeof file.turn === 'number' ? 't' + file.turn : 'none'
            if (bucketByTurn[key] === undefined) {
              bucketByTurn[key] = { turn: typeof file.turn === 'number' ? file.turn : null, files: [] }
              buckets.push(bucketByTurn[key])
            }
            bucketByTurn[key].files.push(file)
          })
          // 轮次倒序，没标轮次的沉底：越新的东西越靠近视线
          buckets.sort(function (a, b) {
            if (a.turn === null) return 1
            if (b.turn === null) return -1
            return b.turn - a.turn
          })
          buckets.forEach(function (bucket) {
            rowNodes.push(h('div', {
              key: 'bucket-' + (bucket.turn === null ? 'none' : bucket.turn),
              className: 'wc-group',
            }, bucket.turn === null ? t('group.unmarked') : format(t('group.turn'), { n: bucket.turn })))
            bucket.files.forEach(function (file) { pushRow(rowNodes, file) })
          })
        } else {
          shown.forEach(function (file) { pushRow(rowNodes, file) })
        }

        var searchResults = contentSearch ? renderSearchResults() : null
        var body
        if (loading && data === null) {
          body = h('div', { style: { padding: '24px 12px', color: C.sub, fontSize: '12px', textAlign: 'center' } }, t('refreshing'))
        } else if (error !== '') {
          body = h('div', { style: { padding: '16px 12px' } },
            h('div', { style: { color: C.danger, fontSize: '12px', lineHeight: '16px' } }, error),
            h('div', { style: { height: '12px' } }),
            h('button', { type: 'button', onClick: function () { load(true) }, style: buttonStyle(false, false) }, t('refresh')))
        } else if (searchResults !== null) {
          body = searchResults
        } else if (files.length === 0) {
          body = h('div', { style: { flex: 1, padding: '48px 24px', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' } },
            h('div', { className: 'wc-porthole', 'aria-hidden': true, style: { width: '96px', height: '96px' } }, h(WhaleIcon, { size: '100%' })),
            h('div', { style: { fontSize: '14px', fontWeight: 500, color: C.text, marginTop: '20px' } }, t('empty.title')),
            h('div', { style: { fontSize: '12px', color: C.sub, marginTop: '4px', lineHeight: '18px', maxWidth: '220px' } }, t('empty.hint')))
        } else if (visible.length === 0) {
          body = h('div', {
            style: { padding: '24px 12px', textAlign: 'center', color: C.sub, fontSize: '12px' },
          }, needle === '' ? t('empty.filter') : t('empty.search'))
        } else {
          var allChosen = chosen.length > 0 && chosen.length === visible.filter(function (f) { return !f.missing }).length
          body = h('div', { style: { padding: '4px 8px', display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '2px' } },
            h('button', {
              type: 'button',
              className: 'wc-ghost',
              onClick: toggleAll,
              style: ghostStyle(false, false),
            }, allChosen ? t('clear') : t('selectAll')),
            chosen.length > 0 && !allChosen
              ? h('button', {
                type: 'button',
                className: 'wc-ghost',
                onClick: function () { setSelected({}) },
                style: ghostStyle(false, false),
              }, t('clear'))
              : null,
            h('button', {
              type: 'button',
              className: 'wc-ghost',
              onClick: function () { copyList(chosenAll.length ? chosenAll : visible.filter(function (f) { return !f.missing })) },
              style: ghostStyle(false, false),
            }, t('copyList')),
            h('button', {
              type: 'button',
              className: 'wc-ghost',
              'aria-pressed': grouped,
              onClick: function () { setGrouped(!grouped); setLimit(PAGE) },
              style: ghostStyle(grouped, false),
            }, t('group')),
            h('span', { style: { flex: 1 } }),
            h('select', {
              value: sortBy,
              title: t('sort.aria'),
              'aria-label': t('sort.aria'),
              onChange: function (event) { setSortBy(event.target.value); setLimit(PAGE) },
              style: {
                font: 'inherit',
                fontSize: '12px',
                height: '24px',
                padding: '0 4px',
                borderRadius: '6px',
                border: 0,
                background: 'transparent',
                color: C.sub,
                cursor: 'pointer',
              },
            }, ['mtime', 'name', 'size', 'kind'].map(function (key) {
              return h('option', { key: key, value: key }, t('sort.' + key))
            })),
            data && data.truncated
              ? h('div', { style: { flexBasis: '100%', padding: '0 8px 4px', fontSize: '11px', color: C.faint } }, format(t('truncated'), { count: files.length }))
              : null)
        }

        var footer = null
        if (files.length > 0) {
          var livePaths = function () {
            return chosenAll.length ? chosenAll.map(function (f) { return f.path }) : liveFiles.map(function (f) { return f.path })
          }
          var waterline = liveCount > 0 ? Math.min(100, Math.round(deliveredCount / liveCount * 100)) : 0
          footer = h('div', { className: 'wc-foot' },
          // 交付水位线：已交付 / 全部，鱼篓自己的那根刻度
          h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '8px', fontSize: '12px', lineHeight: '16px' } },
            h('span', { 'aria-live': 'polite', style: { flex: 1, minWidth: 0, color: chosenAll.length ? C.text : C.sub, fontWeight: chosenAll.length ? 500 : 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
              chosenAll.length ? format(t('selected'), { count: chosenAll.length }) : t('footer.none')),
            h('span', { className: 'wc-tabular', style: { flex: 'none', fontSize: '11px', color: C.sub } },
              format(t('delivery.progress'), { done: deliveredCount, total: liveCount }))),
          h('div', {
            className: 'wc-water',
            role: 'progressbar',
            'aria-valuemin': 0,
            'aria-valuemax': liveCount,
            'aria-valuenow': deliveredCount,
            'aria-label': format(t('delivery.progress'), { done: deliveredCount, total: liveCount }),
          }, h('i', { style: { width: waterline + '%' } })),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
            data && data.scannedAt
              ? h('span', { style: { flex: 1, minWidth: 0, fontSize: '11px', color: C.faint, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, format(t('scanAt'), { time: formatTime(data.scannedAt, t) }))
              : h('span', { style: { flex: 1 } }),
            h('button', {
              type: 'button',
              onClick: function () { guard('archive', livePaths()) },
              disabled: busy !== '' || files.length === 0,
              style: buttonStyle(false, busy !== '' || files.length === 0),
            }, icon('box', 14), busy === 'archive' || busy === 'preflight' ? '…' : t('archive')),
            h('button', {
              type: 'button',
              onClick: function () { guard('zip', livePaths()) },
              disabled: busy !== '',
              style: buttonStyle(true, busy !== ''),
            }, icon('download', 14), busy === 'zip' || busy === 'preflight' ? '…' : (chosenAll.length ? t('zip') : t('zipAll')))),
          notice !== ''
            ? h('div', {
              role: 'status',
              'aria-live': 'polite',
              style: { fontSize: '11px', color: C.sub, lineHeight: '16px', wordBreak: 'break-all' },
            }, notice)
            : null)
        }

        /** 还有没铺出来的行时给一个「显示更多」，800 条也不会一次全渲染。 */
        var remaining = sorted.length - shown.length
        var moreNode = remaining > 0
          ? h('div', { key: 'load-more', style: { padding: '12px', textAlign: 'center' } },
            h('button', {
              type: 'button',
              onClick: function () { setLimit(limit + PAGE) },
              style: buttonStyle(false, false),
            }, format(t('showMore'), { count: remaining })))
          : null

        return h('div', { className: 'wc-tide', style: rootStyle },
        topBar,
        card,
        files.length > 0
          ? h('div', { style: { padding: '8px 12px 0', display: 'flex', alignItems: 'center' } },
            h('label', { className: 'wc-search' },
              icon('search', 14),
              h('input', {
                type: 'search',
                value: query,
                placeholder: contentSearch ? t('search.contentPlaceholder') : t('search'),
                'aria-label': contentSearch ? t('search.contentPlaceholder') : t('search'),
                onChange: function (event) { setQuery(event.target.value); setSearch(null); setLimit(PAGE) },
                onKeyDown: function (event) {
                  if (event.key === 'Enter' && contentSearch) runContentSearch()
                },
              }),
              h('button', {
                type: 'button',
                className: 'wc-scope',
                'aria-pressed': contentSearch,
                title: t('search.content'),
                onClick: function (event) {
                  event.preventDefault()
                  setContentSearch(!contentSearch)
                  setSearch(null)
                  setLimit(PAGE)
                },
              }, t('search.scope'))))
          : null,
        body,
        rowNodes.length
          ? h('div', { className: 'wc-list' }, rowNodes, moreNode)
          : null,
        footer,
        preflightOverlay())
      }

      /* ───────────────────────────── 交付台账 ───────────────────────────── */

      function ArchiveCheck(props) {
        var t = props.t
        var [state, setState] = React.useState({ busy: false })
        var active = React.useRef(true)
        React.useEffect(function () {
          active.current = true
          return function () { active.current = false }
        }, [])

        async function verify() {
          setState({ busy: true })
          try {
            var value = await postJson('ledger/verify', { session: props.session, run: props.run })
            if (active.current) setState({ busy: false, rows: value.verified })
          } catch (error) {
            if (active.current) setState({ busy: false, error: String(error.message || error) })
          }
        }

        var rows = state.rows
        var tone = { ok: C.positive, mismatch: C.warn, missing: C.negative, 'unsafe-source': C.negative }
        return h('div', { style: { padding: '4px 12px 8px', fontSize: '12px', lineHeight: '16px' } },
          h('button', { type: 'button', disabled: state.busy, onClick: verify, style: buttonStyle(false, state.busy) },
            t(state.busy ? 'verify.busy' : 'verify.button')),
          state.error && h('div', { role: 'alert', style: { color: C.danger, marginTop: '8px' } }, state.error),
          rows && (rows.length === 0 ? h('div', { style: { color: C.sub, marginTop: '8px' } }, t('verify.empty')) :
            h('div', { style: { marginTop: '8px', display: 'grid', gap: '4px' } }, rows.map(function (row, index) {
              var known = ['ok', 'mismatch', 'missing', 'no-hash', 'unsafe-source']
              var reason = known.includes(row.reason) ? row.reason : 'unknown'
              return h('div', { key: index, style: { display: 'flex', gap: '8px', minWidth: 0 } },
                h('span', { style: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: C.text } }, row.rel),
                h('span', { style: { flex: 'none', color: tone[reason] || C.sub } }, t('verify.' + reason)))
            }))))
      }

      /**
       * 「历史」视图：列台账里的归档批次，能看详情、下载回执、还原、
       * 以及把某个文件与当前工作区里的同名文件对比。
       */
      function HistoryPanel(props) {
        var t = props.t
        var sessionId = props.sessionId
        var currentFiles = Array.isArray(props.currentFiles) ? props.currentFiles : []

        var listState = React.useState(null)
        var list = listState[0]
        var setList = listState[1]

        var loadingState = React.useState(true)
        var loading = loadingState[0]
        var setLoading = loadingState[1]

        var errorState = React.useState('')
        var error = errorState[0]
        var setError = errorState[1]

        var runState = React.useState(null)
        var run = runState[0]
        var setRun = runState[1]

        var diffState = React.useState(null)
        var diff = diffState[0]
        var setDiff = diffState[1]

        var restoreState = React.useState(null)
        var restore = restoreState[0]
        var setRestore = restoreState[1]

        var noticeState = React.useState('')
        var notice = noticeState[0]
        var setNotice = noticeState[1]

        // 跨会话汇总：只读本机台账，面板顶部给一行总量。
        var hubState = React.useState(null)
        var hub = hubState[0]
        var setHub = hubState[1]

        var mounted = React.useRef(true)
        React.useEffect(function () {
          mounted.current = true
          return function () { mounted.current = false }
        }, [])

        function errorText(body, status) {
          if (body && body.error && typeof body.error.message === 'string' && body.error.message !== '') {
            return body.error.message
          }
          return 'HTTP ' + status
        }

        function load() {
          setLoading(true)
          setError('')
          fetch(API + 'ledger?session=' + encodeURIComponent(sessionId) + '&limit=50')
            .then(function (response) {
              return response.json().then(function (body) { return { status: response.status, body: body } })
            })
            .then(function (result) {
              if (!mounted.current) return
              if (!result.body || result.body.ok !== true) {
                setError(errorText(result.body, result.status))
                return
              }
              var events = Array.isArray(result.body.value.events) ? result.body.value.events : []
              setList(events.filter(function (event) { return event.t === 'archive' }).reverse())
            })
            .catch(function (cause) {
              if (!mounted.current) return
              setError(String((cause && cause.message) || cause))
            })
            .finally(function () {
              if (mounted.current) setLoading(false)
            })
        }

        React.useEffect(function () {
          load()
          fetch(API + 'aggregate?limit=1')
            .then(function (response) {
              return response.json()
            })
            .then(function (body) {
              if (mounted.current && body && body.ok === true) setHub(body.value.totals)
            })
            .catch(function () {
              // 汇总失败不影响历史列表；顶部那行不显示就是了。
            })
          // eslint-disable-next-line react-hooks/exhaustive-deps
        }, [sessionId])

        React.useEffect(function () {
          if (notice === '') return undefined
          var timer = setTimeout(function () { setNotice('') }, 4000)
          return function () { clearTimeout(timer) }
        }, [notice])

        function openRun(event) {
          setRun({ run: event.run, loading: true })
          fetch(API + 'ledger/run?session=' + encodeURIComponent(sessionId) + '&run=' + encodeURIComponent(event.run))
            .then(function (response) {
              return response.json().then(function (body) { return { status: response.status, body: body } })
            })
            .then(function (result) {
              if (!mounted.current) return
              if (!result.body || result.body.ok !== true) {
                setRun({ run: event.run, error: errorText(result.body, result.status) })
                return
              }
              setRun({
                run: result.body.value.run,
                manifest: result.body.value.manifest,
                archivedAt: result.body.value.archivedAt,
                loading: false,
              })
            })
            .catch(function (cause) {
              if (mounted.current) setRun({ run: event.run, error: String((cause && cause.message) || cause) })
            })
        }

        function downloadReceipt(event) {
          setNotice(t('receipt.generating'))
          fetch(API + 'receipt?session=' + encodeURIComponent(sessionId) + '&run=' + encodeURIComponent(event.run))
            .then(function (response) {
              if (!response.ok) {
                return response.json().then(function (body) { throw new Error(errorText(body, response.status)) })
              }
              var disposition = response.headers.get('content-disposition') || ''
              var match = /filename\*=UTF-8''([^;]+)/i.exec(disposition)
              var name = match ? decodeURIComponent(match[1]) : 'receipt-' + event.run + '.html'
              return response.blob().then(function (blob) {
                saveBlob(blob, name)
                setNotice(t('history.receipt'))
              })
            })
            .catch(function (cause) {
              setNotice(String((cause && cause.message) || cause))
            })
        }

        function downloadPortal(event, includeFiles) {
          setNotice(t('portal.generating'))
          fetch(API + 'portal', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ session: sessionId, run: event.run, includeFiles: includeFiles }),
          })
            .then(function (response) {
              if (!response.ok) {
                return response.json().then(function (body) { throw new Error(errorText(body, response.status)) })
              }
              var disposition = response.headers.get('content-disposition') || ''
              var match = /filename\*=UTF-8''([^;]+)/i.exec(disposition)
              var name = match ? decodeURIComponent(match[1]) : 'portal-' + event.run + (includeFiles ? '-full.zip' : '-manifest.zip')
              return response.blob().then(function (blob) {
                saveBlob(blob, name)
                var packed = response.headers.get('X-Whale-Catch-Packed')
                var total = response.headers.get('X-Whale-Catch-Files')
                setNotice(includeFiles && packed !== null && total !== null
                  ? format(t('portal.result'), { packed: packed, total: total })
                  : t('portal.done'))
              })
            })
            .catch(function (cause) {
              setNotice(String((cause && cause.message) || cause))
            })
        }

        function openRestore(event) {
          setRestore({ run: event.run, mode: 'skip', loading: true, plan: [] })
          postJson('archive/restore', { session: sessionId, run: event.run, mode: 'skip', dryRun: true })
            .then(function (value) {
              if (!mounted.current) return
              setRestore({ run: event.run, mode: 'skip', loading: false, plan: value.plan || [], blocked: value.blocked || [] })
            })
            .catch(function (cause) {
              if (!mounted.current) return
              setRestore({ run: event.run, loading: false, error: String((cause && cause.message) || cause), plan: [] })
            })
        }

        function changeRestoreMode(mode) {
          if (restore === null) return
          setRestore(Object.assign({}, restore, { mode: mode, loading: true }))
          postJson('archive/restore', { session: sessionId, run: restore.run, mode: mode, dryRun: true })
            .then(function (value) {
              if (!mounted.current) return
              setRestore({ run: restore.run, mode: mode, loading: false, plan: value.plan || [], blocked: value.blocked || [] })
            })
            .catch(function (cause) {
              if (!mounted.current) return
              setRestore(Object.assign({}, restore, { mode: mode, loading: false, error: String((cause && cause.message) || cause) }))
            })
        }

        function applyRestore() {
          if (restore === null) return
          var mode = restore.mode
          setRestore(Object.assign({}, restore, { loading: true }))
          postJson('archive/restore', { session: sessionId, run: restore.run, mode: mode, dryRun: false })
            .then(function (value) {
              if (!mounted.current) return
              setRestore({ run: restore.run, done: true, result: value, plan: restore.plan || [] })
              setNotice(format(t('restore.done'), { count: (value.restored || []).length }))
              load()
            })
            .catch(function (cause) {
              if (!mounted.current) return
              setRestore(Object.assign({}, restore, { loading: false, error: String((cause && cause.message) || cause) }))
            })
        }

        function compare(file, event) {
          var current = null
          for (var index = 0; index < currentFiles.length; index += 1) {
            if (currentFiles[index].rel === file.rel) {
              current = currentFiles[index]
              break
            }
          }
          if (current === null || typeof current.native !== 'string') {
            setNotice(t('error.noArchiveCopy'))
            return
          }
          setDiff({ rel: file.rel, loading: true })
          fetch(
            API + 'diff/archive?session=' + encodeURIComponent(sessionId) +
            '&path=' + encodeURIComponent(current.path) +
            '&run=' + encodeURIComponent(event.run),
          )
            .then(function (response) {
              return response.json().then(function (body) { return { status: response.status, body: body } })
            })
            .then(function (result) {
              if (!mounted.current) return
              if (!result.body || result.body.ok !== true) {
                setDiff({ rel: file.rel, error: errorText(result.body, result.status) })
                return
              }
              setDiff({ rel: file.rel, data: result.body.value })
            })
            .catch(function (cause) {
              if (mounted.current) setDiff({ rel: file.rel, error: String((cause && cause.message) || cause) })
            })
        }

        function diffBlock(file) {
          if (diff === null || diff.rel !== file.rel) return null
          if (diff.loading) {
            return h('div', { style: { padding: '4px 0 8px', color: C.sub } }, t('diff.archiveLoading'))
          }
          if (diff.error) {
            return h('div', { style: { padding: '4px 0 8px', color: C.danger } }, diff.error)
          }
          var body = diff.data || {}
          if (body.kind === 'binary') return h('div', { style: { padding: '4px 0 8px', color: C.sub } }, t('diff.binary'))
          if (body.kind === 'oversized') return h('div', { style: { padding: '4px 0 8px', color: C.sub } }, t('diff.oversized'))
          var hunks = Array.isArray(body.hunks) ? body.hunks : []
          if (hunks.length === 0) return h('div', { style: { padding: '4px 0 8px', color: C.sub } }, t('diff.empty'))
          var lines = []
          hunks.forEach(function (hunk, hunkIndex) {
            lines.push(h('div', {
              key: 'hh' + hunkIndex,
              style: { padding: '2px 8px', color: C.faint, background: C.bg },
            }, '@@ -' + hunk.oldStart + ',' + hunk.oldLines + ' +' + hunk.newStart + ',' + hunk.newLines + ' @@'))
            ;(hunk.lines || []).forEach(function (line, lineIndex) {
              if (lineIndex >= 200) return
              var text = String(line)
              var head = text.charAt(0)
              var tone = head === '+' ? C.positive : head === '-' ? C.negative : C.sub
              var tint = head === '+' ? C.positiveTint : head === '-' ? C.negativeTint : 'transparent'
              lines.push(h('div', { key: 'hl' + hunkIndex + '-' + lineIndex, style: { padding: '0 8px', whiteSpace: 'pre', color: tone, background: tint } }, text))
            })
          })
          return h('div', {
            style: {
              margin: '8px 0 4px',
              maxHeight: '220px',
              overflow: 'auto',
              border: '1px solid ' + C.hairline,
              borderRadius: '8px',
              background: C.surface,
              fontFamily: MONO,
              fontSize: '11px',
              lineHeight: '16px',
            },
          }, lines)
        }

        var header = h('div', {
          style: { display: 'flex', alignItems: 'center', gap: '8px', padding: '8px 8px 8px 12px', borderBottom: '1px solid ' + C.hairline },
        },
        h('div', { style: { display: 'flex', flexDirection: 'column', minWidth: 0, flex: 1 } },
          h('span', { style: { fontSize: '13px', fontWeight: 500, lineHeight: '20px' } }, t('mode.history')),
          h('span', { className: 'wc-tabular', style: { fontSize: '11px', color: C.sub, lineHeight: '16px' } }, t('history.batches').replace('{count}', String(list === null ? 0 : list.length)))),
        h('button', {
          type: 'button', className: 'wc-icon-btn', onClick: load, disabled: loading, 'data-busy': loading,
          title: loading ? t('refreshing') : t('refresh'), 'aria-label': loading ? t('refreshing') : t('refresh'),
        }, icon('refresh')))

        var hubBar = hub === null ? null : h('div', {
          className: 'wc-tabular',
          style: {
            padding: '8px 12px', fontSize: '11px', lineHeight: '16px', color: C.faint, borderBottom: '1px solid ' + C.hairline,
            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
          },
          title: format(t('history.hub'), {
            sessions: Number(hub.sessions) || 0,
            runs: Number(hub.runs) || 0,
            files: Number(hub.files) || 0,
            bytes: formatBytes(hub.bytes),
          }),
        }, format(t('history.hub'), {
          sessions: Number(hub.sessions) || 0,
          runs: Number(hub.runs) || 0,
          files: Number(hub.files) || 0,
          bytes: formatBytes(hub.bytes),
        }))

        var body
        if (run !== null) {
          var manifest = run.manifest || {}
          var runFiles = Array.isArray(manifest.files) ? manifest.files : []
          body = h('div', { style: { flex: 1, minHeight: 0, overflowY: 'auto' } },
            h('div', { style: { padding: '8px 12px 8px 8px', display: 'flex', alignItems: 'center', gap: '8px' } },
              h('button', { type: 'button', className: 'wc-ghost', onClick: function () { setRun(null); setDiff(null) }, style: ghostStyle(false, false) }, icon('back', 14), t('history.back')),
              h('span', { className: 'wc-tabular', style: { flex: 1, minWidth: 0, textAlign: 'right', fontSize: '11px', color: C.faint, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, run.run)),
            run.manifest && h(ArchiveCheck, { key: sessionId + '/' + run.run, session: sessionId, run: run.run, t: t }),
            run.loading
              ? h('div', { style: { padding: '12px', color: C.sub, fontSize: '12px' } }, t('history.loading'))
              : run.error
                ? h('div', { style: { padding: '12px', color: C.danger, fontSize: '12px' } }, run.error)
                : h('div', null, runFiles.map(function (file, index) {
                  return h('div', {
                    key: (file.rel || 'file') + index,
                    style: { padding: '8px 12px', borderTop: '1px solid ' + C.hairline },
                  },
                  h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
                    h('span', { style: { color: C.faint, flex: 'none' } }, icon('other')),
                    h('span', { style: { fontSize: '13px', fontWeight: 500, lineHeight: '20px', color: C.text, flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }, title: file.rel }, file.rel),
                    h('span', { className: 'wc-tabular', style: { fontSize: '11px', color: C.faint, flex: 'none' } }, formatBytes(file.size))),
                  h('div', { style: { display: 'flex', gap: '2px', margin: '4px 0 0 16px' } },
                    h('button', {
                      type: 'button',
                      className: 'wc-ghost',
                      onClick: function () { copyText(file.rel, t('copied')) },
                      style: ghostStyle(false, false),
                    }, icon('copy', 14), t('copy')),
                    h('button', {
                      type: 'button',
                      className: 'wc-ghost',
                      onClick: function () { compare(file, run) },
                      style: ghostStyle(diff !== null && diff.rel === file.rel, false),
                    }, icon('diff', 14), t('history.compare'))),
                  diffBlock(file))
                })))
        } else if (loading && list === null) {
          body = h('div', { style: { flex: 1, padding: '24px 12px', textAlign: 'center', color: C.sub, fontSize: '12px' } }, t('history.loading'))
        } else if (error !== '') {
          body = h('div', { style: { flex: 1, padding: '16px 12px', color: C.danger, fontSize: '12px' } }, error)
        } else if (list === null || list.length === 0) {
          body = h('div', { style: { flex: 1, padding: '40px 24px', display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' } },
            h('span', { style: { color: C.faint } }, icon('box', 24)),
            h('div', { style: { fontSize: '13px', fontWeight: 500, marginTop: '12px' } }, t('history.empty')),
            h('div', { style: { fontSize: '12px', lineHeight: '16px', color: C.sub, marginTop: '4px' } }, t('history.emptyHint')))
        } else {
          body = h('div', { style: { flex: 1, minHeight: 0, overflowY: 'auto' } },
            list.map(function (event) {
              var action = function (label, run) {
                return h('button', { type: 'button', className: 'wc-ghost', onClick: run, style: ghostStyle(false, false) }, label)
              }
              return h('div', { key: event.run, className: 'wc-tl' },
              h('span', { className: 'wc-tl-dot', 'aria-hidden': true }),
              h('div', { style: { display: 'flex', alignItems: 'baseline', gap: '8px' } },
                h('span', { className: 'wc-tabular', style: { fontSize: '13px', fontWeight: 500, lineHeight: '20px' } }, formatDate(event.at)),
                h('span', { className: 'wc-tabular', style: { fontSize: '11px', color: C.faint, flex: 1, minWidth: 0, textAlign: 'right', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, event.run)),
              h('div', { className: 'wc-tabular', style: { fontSize: '11px', lineHeight: '16px', color: C.sub } },
                format(t('history.files'), { count: Number(event.count) || 0 }) + ' · ' + formatBytes(event.bytes)),
              h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '2px', margin: '8px 0 0 -8px' } },
                action(t('history.detail'), function () { openRun(event) }),
                action(t('history.receipt'), function () { downloadReceipt(event) }),
                action(t('history.portal'), function () { downloadPortal(event, false) }),
                action(t('portal.full'), function () { downloadPortal(event, true) }),
                action(t('history.restore'), function () { openRestore(event) })))
            }))
        }

        var restoreOverlay = null
        if (restore !== null) {
          var plan = Array.isArray(restore.plan) ? restore.plan : []
          restoreOverlay = h('div', {
            style: {
              position: 'absolute', inset: 0, background: 'rgba(0,0,0,0.4)', display: 'flex',
              alignItems: 'center', justifyContent: 'center', padding: '12px', zIndex: 30,
            },
          },
          h('div', {
            role: 'dialog',
            'aria-modal': true,
            style: {
              width: '100%', maxHeight: '85%', display: 'flex', flexDirection: 'column',
              background: C.surface, border: '1px solid ' + C.border,
              borderRadius: '12px', padding: '16px', boxSizing: 'border-box',
              boxShadow: '0 8px 24px rgba(0,0,0,0.18)', fontSize: '12px', lineHeight: '16px',
            },
          },
          h('div', { style: { fontSize: '13px', fontWeight: 500, lineHeight: '20px' } }, t('restore.title')),
          h('div', { className: 'wc-tabular', style: { fontSize: '11px', color: C.faint, marginBottom: '12px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, restore.run),
          h('select', {
            value: restore.mode || 'skip',
            'aria-label': t('restore.title'),
            onChange: function (event) { changeRestoreMode(event.target.value) },
            style: { font: 'inherit', fontSize: '12px', height: '28px', padding: '0 8px', marginBottom: '8px', borderRadius: '8px', border: '1px solid ' + C.hairline, background: C.bg, color: C.text },
          },
          h('option', { value: 'skip' }, t('restore.mode.skip')),
          h('option', { value: 'rename' }, t('restore.mode.rename')),
          h('option', { value: 'overwrite' }, t('restore.mode.overwrite'))),
          h('div', { style: { flex: 1, minHeight: '80px', maxHeight: '220px', overflowY: 'auto', border: '1px solid ' + C.hairline, borderRadius: '8px', padding: '4px 8px' } },
            restore.done
              ? h('div', { style: { padding: '4px 0', color: C.positive } },
                t('restore.done').replace('{count}', String(((restore.result || {}).restored || []).length)))
              : restore.error
                ? h('div', { style: { padding: '4px 0', color: C.danger } }, restore.error)
                : restore.loading
                  ? h('div', { style: { padding: '4px 0', color: C.sub } }, t('history.loading'))
                  : plan.length === 0
                    ? h('div', { style: { padding: '4px 0', color: C.sub } }, t('restore.empty'))
                    : plan.map(function (entry, index) {
                      var mark = entry.action === 'create' ? '+' : entry.action === 'overwrite' ? '~' : '·'
                      var markColor = entry.action === 'create' ? C.positive : entry.action === 'overwrite' ? C.warn : C.faint
                      return h('div', { key: index, style: { display: 'flex', gap: '8px', padding: '2px 0' } },
                        h('span', { style: { width: '8px', flex: 'none', fontFamily: MONO, color: markColor } }, mark),
                        h('span', { style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, entry.rel))
                    })),
          h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '16px' } },
            h('button', { type: 'button', onClick: function () { setRestore(null) }, style: buttonStyle(false, false) }, t('restore.cancel')),
            restore.done
              ? null
              : h('button', {
                type: 'button',
                onClick: applyRestore,
                disabled: restore.loading === true || (plan.length === 0 && !restore.error),
                style: buttonStyle(true, restore.loading === true || (plan.length === 0 && !restore.error)),
              }, t('restore.confirm')))))
        }

        return h('div', {
          style: {
            position: 'relative', display: 'flex', flexDirection: 'column', flex: 1,
            width: '100%', minWidth: 0, minHeight: 0, overflow: 'hidden',
            fontSize: '13px', lineHeight: '20px', color: C.text,
          },
        },
        header,
        hubBar,
        body,
        notice === ''
          ? null
          : h('div', { role: 'status', 'aria-live': 'polite', style: { padding: '8px 12px', fontSize: '11px', lineHeight: '16px', color: C.sub, borderTop: '1px solid ' + C.hairline } }, notice),
        restoreOverlay)
      }

      function WhaleIcon(props) {
        var size = props && props.size ? props.size : 16
        return h('img', { src: API + 'mascot.svg', alt: '', width: size, height: size, draggable: false })
      }

      function apply(ctx) {
        // 面板里的原生预览按钮要用 sidebarRight；它由同一个右侧栏插件提供，
        // 这里不做硬性 inject，取不到时回退普通预览。
        clientCtx = ctx
        ctx.effect(function () {
          return ctx.locale.register(NS, { zh: zh, en: en })
        }, 'dsh-whale-catch: dictionaries')

        ctx.effect(function () {
          var name = function () { return ctx.locale.bind(NS)('tab.title') }
          return ctx.sidebarRightTabs.register({
            id: KIND,
            kind: KIND,
            title: name,
            guide: [{
              id: KIND,
              order: 2400,
              title: function () { return ctx.locale.bind(NS)('tab.guide') },
              description: function () { return ctx.locale.bind(NS)('tab.guideDesc') },
              icon: WhaleIcon,
            }],
          })
        }, 'dsh-whale-catch: tab type')

        ctx.effect(function () {
          return ctx.slots.inject('sidebar.right.pane.tab', function () {
            return ctx.slots.register({
              name: 'sidebar.right.pane.tab',
              key: KIND,
              locale: NS,
            }, Panel)
          })
        }, 'dsh-whale-catch: pane body')
      }

      exports.name = 'dsh-whale-catch'
      exports.inject = ['slots', 'locale', 'sidebarRightTabs']
      exports.apply = apply
      return module.exports
    },
  })
})()
