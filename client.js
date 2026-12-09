/**
 * dsh-ink-paper-theme —— 浏览器半侧。
 *
 * 一次注入，三样东西全部随「当前主题」生效，没有单独的开关：
 *   1. 配色 + 圆角 + 字体变量：ctx.theme.overrideTokens()，一次交给
 *      host 194 个 token（155 个颜色 + 6 个圆角 + 33 个字体），每个都是
 *      {light, dark} 对。宿主 ThemePresenter 把它们写成 body 的行内 CSS
 *      变量，所以所有消费这些 token 的宿主界面一起变，插件不碰宿主选择器。
 *   2. 字体文件（@font-face）：加载 Chivo Mono / Platypi / Noto Sans SC /
 *      Noto Serif SC。@font-face 是规则不是变量，没法走 token 通道。
 *   3. corner-shape 修正：CSS 属性，同样不是变量。
 *
 * 后两样通过自建 <style data-plugin="dsh-ink-paper-theme"> 标签常驻：
 * 静态包的模块表里没有 styles 这个词，而宿主在替换本包代码时会清掉
 * data-plugin 等于包名的标签，所以标签的生灭由宿主负责。
 */
(function () {
  'use strict'

  var PLUGIN_ID = 'dsh-ink-paper-theme'
  // 设置表单的命名空间是 patch 行的 id（dsh-settings 用 entry.options.id，
  // 宿主 ui-theme 同样用 'ui-theme'），不是 tree 限定的 entry.id（`include:…`）。
  var ENTRY_ID = 'ink-paper-theme'
  var NS = PLUGIN_ID
  // 内联 <style> 里的相对 url() 相对「文档」解析（dsh-app://app/ 或 http://host/），
  // 不是相对包目录，所以必须写成根路径；Host 半侧在同一个根路径下注册了前缀路由。
  var FONT_BASE = '/dsh-ink-paper/fonts/'
  // 主题存储路由（Host 半侧注册在同一前缀下）。
  var THEME_ROUTE = '/dsh-ink-paper/themes'
  // 校验模块：由 Host 以 ES 模块下发，动态 import 加载。
  // 带查询串是为了避开「同一 URL 的模块只求值一次」——插件代码被 HMR 替换后，
  // 若 URL 不变，浏览器会复用上一次求值的旧实例，校验规则就还是旧的。
  var MODULE_URL = '/dsh-ink-paper/module/theme-schema.js?v=' + Date.now().toString(36)
  // 文档路由：主题设计规范与模板（设置页直接下载）。
  var DOC_ROUTE = '/dsh-ink-paper/docs'

  /* ───────────────────────── 配色 ───────────────────────── */

  // 纸：100 最亮 → 400 最暗。墨：一个颜色分四档明度。
  // 参考截图实测：页面底、侧栏、右侧栏都是 #edeae5（paper-100），选中项是 #e2dfda
  // （墨 15% 压在纸上）。所以「更深的纸」只用于真正下沉的区域（代码块、选中态），
  // 抬高的面用更亮的纸（paper-100 上再叠一层极淡的墨），而不是更暗的纸。
  var P1 = '#edeae6', P2 = '#e5e2dd', P3 = '#d9d7d2', P4 = '#cfcdc8'
  var INK = '#293b3c', INKG = '#1c2728', INKR = '#253131', INK2 = '#2b3738', INK3 = '#33403f'

  // 第一个参数可以是 '#rrggbb' 或 0xrrggbb 数字（纯黑遮罩用 0 写更直观）。
  function rgba(hex, a) {
    var n = typeof hex === 'number' ? hex : parseInt(hex.slice(1), 16)
    return 'rgba(' + (n >> 16) + ', ' + ((n >> 8) & 255) + ', ' + (n & 255) + ', ' + a + ')'
  }
  function mix(fg, bg, a) {
    var f = parseInt(fg.slice(1), 16), b = parseInt(bg.slice(1), 16)
    function ch(s) { return Math.round(((f >> s) & 255) * a + ((b >> s) & 255) * (1 - a)) }
    return 'rgb(' + ch(16) + ', ' + ch(8) + ', ' + ch(0) + ')'
  }

  // 文字：主色直接用墨/纸；次级与三级用同一色相的透明度叠加。
  // 比例按「在所有表面（含各层背景、悬停/选中洗色）上都 ≥4.5:1」实算取定，
  // 三级文字在纸模式取 84%、墨模式取 76%（见 README 的对比度表）。
  // 这里必须用 rgba() 而不是 mix()：后者返回的是已经和底色混合过的 rgb()，
  // 再拿去当 rgba() 的第一个参数会解析失败。
  var TEXT = {
    primary: [INK, P1],
    secondary: [rgba(INK, 0.84), rgba(P1, 0.82)],
    tertiary: [rgba(INK, 0.84), rgba(P1, 0.76)],
    caption: [rgba(INK, 0.70), rgba(P1, 0.62)],
    dimmed: [rgba(INK, 0.35), rgba(P1, 0.30)],
  }
  // 信号色：取到「在四种底色上都 ≥4.5:1」的深/浅两端。
  var SIG = {
    error: ['#a32b1e', '#ee8e83'],
    success: ['#206427', '#7fb485'],
    warn: ['#784f08', '#e1991d'],
    info: ['#1c4fbe', '#8ba9e9'],
    accent: ['#504d9f', '#a3a1eb'],
  }
  function wash(light, dark, aL, aD) { return [mix(light, P1, aL), mix(dark, INKG, aD)] }

  function palette() {
    var t = {}
    function set(name, light, dark) { t[name] = { light: light, dark: dark } }
    function pair(name, v) { set(name, v[0], v[1]) }

    /* 背景：base 是页面底（截图实测 paper-100）。
       凡承载内容的表面（面板、卡片、输入框、菜单、浮层）一律**不透明** ——
       这些 token 同时是设置面板 `.panel`、卡片、输入框的底色，半透明会把
       背后的对话内容透出来。只有「悬停 / 选中 / 骨架」这类真正叠在内容之上的
       洗色才保留透明度（见下面的 interactive-* 与 wash 系列）。 */
    set('--dsw-alias-bg-base', P1, INKG)
    set('--dsw-alias-bg-layer-1', P1, INKR)
    set('--dsw-alias-bg-layer-2', P2, INK2)
    set('--dsw-alias-bg-layer-3', P3, INK3)
    set('--dsw-alias-bg-overlay', P2, INK3)
    set('--dsw-alias-bg-module-platform', P2, INK2)
    set('--dsw-alias-bg-multi-select', P2, INK2)
    set('--dsw-alias-bg-skeleton', rgba(INK, 0.07), rgba(P1, 0.08))
    set('--dsw-alias-bg-document-preview', P3, INKG)
    set('--dsw-alias-bg-document-selection', rgba(SIG.info[0], 0.18), rgba(SIG.info[1], 0.18))
    set('--dsw-alias-bg-mask-1', rgba(INK, 0.24), rgba(0, 0, 0, 0.5))
    set('--dsw-alias-bg-mask-2', rgba(INK, 0.12), rgba(0, 0, 0, 0.2))
    set('--dsw-alias-bg-mask-3', rgba(INK, 0.48), rgba(0, 0, 0, 0.48))
    set('--dsw-alias-bg-mask-drop', rgba(P1, 0.7), rgba(INK2, 0.7))
    set('--dsw-alias-bg-mask-photo', rgba(INK, 0.88), rgba(0, 0, 0, 0.88))

    /* 边框：发丝线用墨/纸的透明度，层级越深越实 */
    set('--dsw-alias-border-l1', rgba(INK, 0.07), rgba(P1, 0.07))
    set('--dsw-alias-border-l2', rgba(INK, 0.15), rgba(P1, 0.13))
    set('--dsw-alias-border-l3', rgba(INK, 0.24), rgba(P1, 0.2))
    set('--dsw-alias-border-l4', rgba(INK, 0.38), rgba(P1, 0.3))
    set('--dsw-alias-border-l2-darkmode-thin', rgba(INK, 0.15), rgba(P1, 0.07))
    set('--dsw-alias-border-selected', rgba(INK, 0.5), rgba(P1, 0.5))
    set('--dsw-alias-border-inverted', rgba(INK, 0), rgba(P1, 0.07))
    set('--dsw-alias-border-inverted2', rgba(INK, 0), rgba(P1, 0.1))

    /* 文字与图标 */
    pair('--dsw-alias-label-primary', TEXT.primary)
    pair('--dsw-alias-label-secondary', TEXT.secondary)
    pair('--dsw-alias-label-tertiary', TEXT.tertiary)
    pair('--dsw-alias-label-caption', TEXT.caption)
    pair('--dsw-alias-label-dimmed', TEXT.dimmed)
    pair('--dsw-alias-label-primary-dimmed', TEXT.secondary)
    set('--dsw-alias-label-primary-bluish', SIG.info[0], P1)
    set('--dsw-alias-label-primary-foreground', P1, INKG)
    set('--dsw-alias-label-primary-inverted', P1, INK2)
    set('--dsw-alias-label-on-color', P1, INKG)
    set('--dsw-alias-label-document-preview', TEXT.secondary[0], TEXT.secondary[1])
    set('--dsw-alias-label-shimmer', rgba(INK, 0.3), rgba(P1, 0.45))
    pair('--dsw-alias-label-deep-diving', [SIG.accent[0], SIG.accent[1]])
    pair('--dsw-alias-label-deep-diving-shimmer', wash(SIG.accent[0], SIG.accent[1], 0.3, 0.55))
    pair('--dsw-alias-menu-icon', TEXT.secondary)

    /* 品牌与链接：墨色做「主按钮」，紫只做强调与焦点 */
    pair('--dsw-alias-brand-primary', [INK, P1])
    pair('--dsw-alias-brand-primary-invert', [INK, P1])
    pair('--dsw-alias-brand-text', [INK, P1])
    pair('--dsw-alias-brand-primary-new-colorprimary-new-color', SIG.accent)
    pair('--dsw-alias-link', SIG.info)

    /* 按钮 */
    set('--dsw-alias-button-primary-fill', INK, P1)
    set('--dsw-alias-button-primary-hover', mix(INK, P1, 0.9), P2)
    set('--dsw-alias-button-primary-dimmed', rgba(INK, 0.12), rgba(P1, 0.12))
    set('--dsw-alias-button-elevated-fill', P1, INK2)
    set('--dsw-alias-button-floating-fill', P1, INK2)
    set('--dsw-alias-button-floating-hover', P2, INK3)
    set('--dsw-alias-button-contrast-fill', INK2, P2)
    set('--dsw-alias-button-info-fill', SIG.info[0], SIG.info[1])
    set('--dsw-alias-button-info-hover', mix(SIG.info[0], P1, 0.86), mix(SIG.info[1], P1, 0.14))
    set('--dsw-alias-button-ghost-active-border', rgba(INK, 0.38), rgba(P1, 0.4))
    set('--dsw-alias-button-ghost-active-fill', rgba(INK, 0.07), rgba(P1, 0.1))
    set('--dsw-alias-button-ghost-active-hover', rgba(INK, 0.12), rgba(P1, 0.12))
    set('--dsw-alias-button-tool-bar-fill', rgba(INK, 0.5), rgba(INK, 0.5))
    set('--dsw-alias-button-tool-bar-fill-invisible', rgba(INK, 0.36), rgba(INK, 0.36))
    set('--dsw-alias-button-tool-bar-hover', rgba(INK, 0.6), rgba(INK, 0.6))

    /* 卡片与悬停卡 */
    set('--dsw-alias-card-fill', P1, INKR)
    set('--dsw-alias-card-fill-hover', P2, INK2)
    set('--dsw-alias-card-tile-fill', P2, INK2)
    set('--dsw-alias-hovercard-bg', INK, INK3)
    set('--dsw-alias-hovercard-label-primary', P1, P1)
    set('--dsw-alias-hovercard-label-secondary', mix(P1, INK, 0.78), mix(P1, INK3, 0.78))
    set('--dsw-alias-hovercard-label-tertiary', mix(P1, INK, 0.62), mix(P1, INK3, 0.62))
    set('--dsw-alias-hovercard-state-done', SIG.accent[1], SIG.accent[1])
    set('--dsw-alias-hovercard-state-error', SIG.error[1], SIG.error[1])

    /* 交互态：悬停是一层薄墨/薄纸 */
    set('--dsw-alias-interactive-bg-hover', rgba(INK, 0.07), rgba(P1, 0.08))
    set('--dsw-alias-interactive-bg-active', rgba(INK, 0.15), rgba(P1, 0.12))
    set('--dsw-alias-interactive-bg-hover-accent', rgba(SIG.accent[0], 0.14), rgba(SIG.accent[1], 0.18))
    set('--dsw-alias-interactive-bg-hover-danger', rgba(SIG.error[0], 0.1), rgba(SIG.error[1], 0.16))
    set('--dsw-alias-interactive-bg-hover-solid', P2, INK3)

    /* Markdown 与代码 */
    set('--dsw-alias-markdown-inline-code', P2, INK2)
    set('--dsw-alias-markdown-code-block', P2, INKR)
    set('--dsw-alias-markdown-code-block-banner', P3, INK2)
    set('--dsw-alias-markdown-code-segment-selected', P2, INK2)
    set('--dsw-alias-markdown-code-segment-unselected', P3, INKR)
    set('--dsw-alias-markdown-citation', rgba(INK, 0.15), rgba(P1, 0.12))
    set('--dsw-alias-markdown-placeholder', P2, INK2)
    set('--dsw-alias-markdown-tag', P2, INK2)

    /* 滚动条 */
    set('--dsw-alias-scrollbar-bg-l1', rgba(INK, 0.2), rgba(P1, 0.2))
    set('--dsw-alias-scrollbar-bg-l2', rgba(INK, 0.28), rgba(P1, 0.28))
    set('--dsw-alias-scrollbar-hover-l1', rgba(INK, 0.36), rgba(P1, 0.36))
    set('--dsw-alias-scrollbar-hover-l2', rgba(INK, 0.44), rgba(P1, 0.44))

    /* 状态色与它们的浅底 */
    pair('--dsw-alias-state-business-primary', SIG.accent)
    set('--dsw-alias-state-business-tertiary', mix(SIG.accent[0], P1, 0.16), mix(SIG.accent[1], INKG, 0.18))
    pair('--dsw-alias-state-done-primary', SIG.accent)
    pair('--dsw-alias-state-error-primary', SIG.error)
    pair('--dsw-alias-state-error-secondary', [SIG.error[0], SIG.error[1]])
    pair('--dsw-alias-state-success-primary', SIG.success)
    pair('--dsw-alias-state-success-secondary', [SIG.success[0], SIG.success[1]])
    set('--dsw-alias-state-success-tertiary', mix(SIG.success[0], P1, 0.16), mix(SIG.success[1], INKG, 0.18))
    pair('--dsw-alias-state-warn-primary', SIG.warn)
    pair('--dsw-alias-state-warn-label', SIG.warn)
    pair('--dsw-alias-state-warn-secondary', SIG.warn)
    set('--dsw-alias-state-warn-tertiary', mix(SIG.warn[0], P1, 0.16), mix(SIG.warn[1], INKG, 0.18))
    set('--dsw-alias-state-idle-primary', rgba(INK, 0.3), rgba(P1, 0.3))

    /* 浮层：tooltip/toast/hovercard 用墨底压纸字（浅色模式）与墨字压纸底（深色模式） */
    set('--dsw-alias-toast-bg', INK, P1)
    set('--dsw-alias-toast-label', P1, INKG)
    set('--dsw-alias-toast-action', SIG.accent[1], SIG.accent[0])
    set('--dsw-alias-tooltip-bg', INK, P1)
    set('--dsw-alias-tooltip-label', P1, INKG)
    set('--dsw-alias-tooltip-key-bg', mix(P1, INK, 0.18), mix(INK, P1, 0.18))
    set('--dsw-alias-switch-thumb', P1, P1)
    set('--dsw-alias-menu-group-header-fill', P2, INK2)

    /* 图表、插画、JSON 树、diff */
    pair('--dsw-alias-chart-messages', SIG.info)
    set('--dsw-alias-chart-system', rgba(INK, 0.35), rgba(P1, 0.35))
    pair('--dsw-alias-chart-tools', SIG.accent)
    set('--dsw-alias-illustration-background', P2, INK2)
    set('--dsw-alias-illustration-surface', P1, INK3)
    set('--dsw-alias-illustration-backing', P4, INKR)
    set('--dsw-alias-illustration-detail', rgba(INK, 0.35), rgba(P1, 0.4))
    set('--dsw-alias-illustration-inset', P2, INKR)
    set('--dsw-alias-illustration-shadow', P3, INKR)
    set('--dsw-alias-json-tree-hover', rgba(INK, 0.05), rgba(P1, 0.06))
    pair('--dsw-alias-json-tree-icon', TEXT.secondary)
    pair('--dsw-alias-json-tree-keyword', SIG.info)
    pair('--dsw-alias-json-tree-number', SIG.info)
    pair('--dsw-alias-json-tree-property', SIG.accent)
    pair('--dsw-alias-json-tree-punctuation', TEXT.primary)
    pair('--dsw-alias-json-tree-string', SIG.error)
    set('--dsw-alias-code-diff-added', rgba(SIG.success[0], 0.12), rgba(SIG.success[1], 0.14))
    set('--dsw-alias-code-diff-deleted', rgba(SIG.error[0], 0.12), rgba(SIG.error[1], 0.14))
    set('--dsw-alias-file-diff-added-bg', mix(SIG.success[0], P1, 0.12), mix(SIG.success[1], INKG, 0.14))
    set('--dsw-alias-file-diff-added-gutter', mix(SIG.success[0], P1, 0.06), mix(SIG.success[1], INKG, 0.1))
    pair('--dsw-alias-file-diff-added-marker', SIG.success)
    set('--dsw-alias-file-diff-deleted-bg', mix(SIG.error[0], P1, 0.12), mix(SIG.error[1], INKG, 0.14))
    set('--dsw-alias-file-diff-deleted-gutter', mix(SIG.error[0], P1, 0.06), mix(SIG.error[1], INKG, 0.1))
    pair('--dsw-alias-file-diff-deleted-marker', SIG.error)
    pair('--dsw-alias-trajectory-accent', SIG.info)
    set('--dsw-alias-turn-trigger-bg', P2, INK2)
    set('--dsw-alias-turn-trigger-bg-hover', P3, rgba(P1, 0.12))

    /* 组件专用 */
    set('--dsw-specific-bubble', P1, INK2)
    set('--dsw-specific-bubble-highlight', P3, INK3)
    set('--dsw-specific-input-major', P1, INKR)
    set('--dsw-specific-login-input', P1, INKR)
    set('--dsw-specific-menu', P1, INK2)
    set('--dsw-specific-selector', P2, INK2)
    set('--dsw-specific-tip', P2, INK2)
    set('--dsw-specific-guide-hero', TEXT.primary[0], TEXT.primary[1])
    set('--dsw-specific-file-upload-track', rgba(INK, 0.12), rgba(P1, 0.12))
    set('--dsw-specific-sidebar-fill', P1, INKG)
    /* macOS 玻璃层：宿主在 `html[data-platform='darwin'] body` 上把侧栏画成
       「40% 不透明的 tint + 上下两层蓝紫 wash」，左栏因此半透明发蓝。
       右侧栏是纯 `--dsw-alias-bg-base`。这里把 tint 压成不透明的纸色、
       两层 wash 全部透明，左栏就与右栏一致：同一张纸，没有玻璃。 */
    set('--dsw-specific-sidebar-tint', P1, INKG)
    set('--dsw-specific-sidebar-wash-top', rgba(INK, 0), rgba(P1, 0))
    set('--dsw-specific-sidebar-wash-top-clear', rgba(INK, 0), rgba(P1, 0))
    set('--dsw-specific-sidebar-wash-bottom', rgba(INK, 0), rgba(P1, 0))
    set('--dsw-specific-sidebar-wash-bottom-clear', rgba(INK, 0), rgba(P1, 0))
    /* 「新建会话」按钮在玻璃侧栏上用的是白色玻璃 token（浅色 55% / 深色 15% 白），
       换成与右栏一致的抬高面。 */
    set('--dsw-specific-sidebar-glass-fill', P2, INK2)
    set('--dsw-specific-sidebar-glass-hover', P3, INK3)
    set('--dsw-specific-sidebar-glass-collapsed-fill', P2, INK2)
    set('--dsw-specific-sidebar-glass-collapsed-hover', P3, INK3)
    set('--dsw-specific-sidebar-nav-item-active', rgba(INK, 0.15), rgba(P1, 0.12))
    set('--dsw-specific-sidebar-nav-item-active-accent', mix(SIG.accent[0], P1, 0.18), mix(SIG.accent[1], INKG, 0.18))
    set('--dsw-specific-sidebar-right-flash', SIG.accent[0], P1)

    /* 焦点环：紫色只做焦点与选中，在四种底色上都 ≥3:1 */
    set('--dsw-focus-ring-color', '#655fd6', '#a9a6f4')

    /* ── 圆角：并进同一层 token，选择主题即生效，不再单独开关 ──
       overrideTokens 只要求值是 {light, dark} 字符串对，不限定必须是颜色，
       所以非颜色的 CSS 变量也能走同一条通道。两套同值（圆角不分明暗）。 */
    set('--dsw-radius-xs', '0px', '0px')
    set('--dsw-radius-sm', '2px', '2px')
    set('--dsw-radius-md', '2px', '2px')
    set('--dsw-radius-lg', '4px', '4px')
    set('--dsw-radius-xl', '4px', '4px')
    set('--dsw-radius-panel', '4px', '4px')

    /* ── 字体：与颜色、圆角同一条通道 ──
       这些是字体变量（字族、字重、字号行高）。@font-face 加载字体文件那步
       不是变量，仍由 FONT_FACES 样式表承担；这里只给出「用哪个字族、多粗」。
       两套同值（字体不分明暗）。 */
    fontTokenPairs().forEach(function (entry) { set(entry[0], entry[1], entry[1]) })
    return t
  }

  /* ───────────────────────── 方角的形状修正 ─────────────────────────
     六个 --dsw-radius-* 已经并进 palette()，走 overrideTokens 与颜色同一条
     通道（选择主题即生效）。这里只剩一条规则必须用样式表：
     宿主在 `*,*::before,*::after` 上声明了 corner-shape: superellipse(1.5)，
     会把 2px/4px 的圆角读成更圆的形。corner-shape 是 CSS 属性、不是变量，
     没法走 token 通道。 */

  var CORNER_CSS = [
    '*,*::before,*::after{corner-shape:round;}',
  ].join('')

  var MONO = '"Ink Paper Mono","Ink Paper CJK Sans",var(--dsh-font-family-text-default)'
  var MONO_CODE = '"Ink Paper Mono","Ink Paper CJK Sans",var(--dsh-font-family-code-default)'
  var SERIF = '"Ink Paper Serif","Ink Paper CJK Serif",' + MONO

  /**
   * 宿主把 30 个字体 token 声明成 `font` 简写（`字重 字号/行高 字族`），
   * 值在声明处就固定了 —— 只改同名的 `-font-family` / `-font-weight` 子 token
   * 不会影响简写。所以这里把每个简写整体重写一遍。
   * 字号与行高保持宿主的 calc()，用户的字号设置照常生效。
   * 参考设计全站用 Light（300），只有标题与按钮用 Platypi 500。
   */
  function fontToken(weight, size, line, family) {
    return weight + ' ' + size + ' / ' + line + ' ' + family
  }
  var CONTENT = 'var(--dsh-content-font-size, 14px)'
  var CONTENT_LH = 'calc(24px + var(--dsh-content-font-delta))'
  var SECONDARY = 'var(--dsh-content-font-size-secondary, 13px)'
  var SECONDARY_LH = 'calc(22px + var(--dsh-content-font-delta-secondary, 0px))'
  var CODE_SIZE = 'var(--dsh-code-font-size, 11px)'
  var CODE_LH = 'calc(19px + var(--dsh-code-font-delta))'

  /**
   * 字体分两部分：
   *   · FONT_FACES 是 @font-face 规则 —— 加载字体文件，只能作为样式表存在，
   *     没法变成 CSS 变量（它本身不是变量声明）。
   *   · fontTokenPairs() 是字体变量表 —— 它们走 overrideTokens，与颜色、
   *     圆角同一条通道，选择主题即生效。
   */
  var FONT_FACES = [
    '@font-face{font-family:"Ink Paper Mono";font-style:normal;font-weight:100 900;font-display:swap;src:url("' + FONT_BASE + 'chivo-mono.woff2") format("woff2");}',
    '@font-face{font-family:"Ink Paper Mono";font-style:italic;font-weight:100 900;font-display:swap;src:url("' + FONT_BASE + 'chivo-mono-italic.woff2") format("woff2");}',
    '@font-face{font-family:"Ink Paper Serif";font-style:normal;font-weight:300 800;font-display:swap;src:url("' + FONT_BASE + 'platypi.woff2") format("woff2");}',
    '@font-face{font-family:"Ink Paper Serif";font-style:italic;font-weight:300 800;font-display:swap;src:url("' + FONT_BASE + 'platypi-italic.woff2") format("woff2");}',
    '@font-face{font-family:"Ink Paper CJK Sans";font-style:normal;font-weight:300 700;font-display:swap;src:url("' + FONT_BASE + 'noto-sans-sc.woff2") format("woff2");}',
    '@font-face{font-family:"Ink Paper CJK Serif";font-style:normal;font-weight:300 700;font-display:swap;src:url("' + FONT_BASE + 'noto-serif-sc.woff2") format("woff2");}',
  ].join('')

  /** 字体变量声明（不含 @font-face）。返回 [[名, 值], …]。 */
  function fontTokenPairs() {
    return [
      ['--dsw-font-family', MONO],
      ['--ds-font-family-code', MONO_CODE],
      ['--dsw-font-family-brand', SERIF],

    /* Markdown 阶梯：标题用衬线 500，正文用等宽 300 */
      ['--dsw-font-markdown-h1', fontToken(500, 'calc(21px + var(--dsh-content-font-delta))', 'calc(30px + var(--dsh-content-font-delta))', SERIF)],
      ['--dsw-font-markdown-h2', fontToken(500, 'calc(19px + var(--dsh-content-font-delta))', 'calc(28px + var(--dsh-content-font-delta))', SERIF)],
      ['--dsw-font-markdown-h3', fontToken(500, 'calc(18px + var(--dsh-content-font-delta))', 'calc(26px + var(--dsh-content-font-delta))', SERIF)],
      ['--dsw-font-markdown-h4', fontToken(500, CONTENT, CONTENT_LH, SERIF)],
      ['--dsw-font-markdown-base', fontToken(300, CONTENT, CONTENT_LH, MONO)],
      ['--dsw-font-markdown-base-strong', fontToken(500, CONTENT, CONTENT_LH, MONO)],
      ['--dsw-font-markdown-base-italic', 'italic ' + fontToken(300, CONTENT, CONTENT_LH, MONO)],
      ['--dsw-font-markdown-base-strong-italic', 'italic ' + fontToken(500, CONTENT, CONTENT_LH, MONO)],
      ['--dsw-font-markdown-table', fontToken(300, SECONDARY, SECONDARY_LH, MONO)],
      ['--dsw-font-markdown-table-head', fontToken(500, SECONDARY, SECONDARY_LH, MONO)],
      ['--dsw-font-markdown-small', fontToken(300, '12px', '20px', MONO)],
      ['--dsw-font-markdown-small-strong', fontToken(500, '12px', '20px', MONO)],
      ['--dsw-font-markdown-small-italic', 'italic ' + fontToken(300, '12px', '20px', MONO)],
      ['--dsw-font-markdown-small-strong-italic', 'italic ' + fontToken(500, '12px', '20px', MONO)],

    /* 代码：Chivo Mono 只有 400 以上的字重读得清，保留 400 */
      ['--dsw-font-markdown-code', fontToken(400, 'calc(12px + var(--dsh-code-font-delta))', CODE_LH, MONO_CODE)],
      ['--dsw-font-markdown-code-block', fontToken(400, CODE_SIZE, CODE_LH, MONO_CODE)],
      ['--dsw-font-markdown-code-block-small', fontToken(400, CODE_SIZE, 'calc(16px + var(--dsh-code-font-delta))', MONO_CODE)],

    /* 界面字号阶梯：大字用衬线（参考设计的 figure / wordmark），其余等宽 300 */
      ['--dsw-font-xl-24', fontToken(500, '24px', '32px', SERIF)],
      ['--dsw-font-l-20', fontToken(500, '20px', '28px', SERIF)],
      ['--dsw-font-m-18', fontToken(500, '16px', '28px', SERIF)],
      ['--dsw-font-base-16', fontToken(300, '16px', '24px', MONO)],
      ['--dsw-font-base-strong-16', fontToken(500, '16px', '24px', MONO)],
      ['--dsw-font-s-14', fontToken(300, '14px', '22px', MONO)],
      ['--dsw-font-s-strong-14', fontToken(500, '14px', '22px', MONO)],
      ['--dsw-font-xs-13', fontToken(300, '13px', '20px', MONO)],
      ['--dsw-font-xs-strong-13', fontToken(500, '13px', '20px', MONO)],
      ['--dsw-font-xxs-12', fontToken(300, '12px', '18px', MONO)],
      ['--dsw-font-xxs-strong-12', fontToken(500, '12px', '18px', MONO)],
      ['--dsw-font-xxxs-11', fontToken(300, '11px', '14px', MONO)],
      ['--dsw-font-xxxs-strong-11', fontToken(500, '11px', '14px', MONO)],
    ]
  }


  /* ───────────────────────── 设置行的样式 ───────────────────────── */

  /* ───────────────────────── 设置页的样式 ─────────────────────────
     照宿主设置页的几何（PreferenceRow.module.css）：一行 = 左列标题+说明、
     右列固定宽度控件，行间用 0.5px 分隔线，末行去掉分隔线。 */

  var ROW_CSS = [
    '.dsh-ink-paper-page{display:flex;flex-direction:column;width:100%;}',
    '.dsh-ink-paper-page__lead{margin:0 0 8px;color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;}',
    '.dsh-ink-paper-row{display:flex;align-items:center;gap:8px;padding:16px 0;border-bottom:0.5px solid var(--dsw-alias-border-l2);}',
    '.dsh-ink-paper-row:last-child{border-bottom:none;}',
    '.dsh-ink-paper-row__text{flex:1;min-width:0;display:flex;flex-direction:column;gap:4px;padding-right:48px;}',
    '.dsh-ink-paper-row__title{color:var(--dsw-alias-label-primary);font-size:14px;line-height:22px;}',
    '.dsh-ink-paper-row__desc{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px;}',
    '.dsh-ink-paper-row__controls{display:flex;flex:none;flex-direction:column;gap:12px;}',
    // ── 主题选择：原生 select，样式照宿主的 selector pill ──
    '.dsh-ink-paper-select{flex:none;box-sizing:border-box;height:36px;min-width:160px;max-width:280px;padding:0 12px;border:0;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;line-height:22px;cursor:pointer;}',
    '.dsh-ink-paper-select:focus-visible{outline:var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));outline-offset:2px;}',
    '.dsh-ink-paper-select:disabled{cursor:default;opacity:0.5;}',
    // 主题列表里的行内按钮
    '.dsh-ink-paper-actions{display:flex;flex:none;align-items:center;gap:8px;}',
    '.dsh-ink-paper-btn{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;height:32px;padding:0 12px;border:0;border-radius:var(--dsw-radius-md);background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:13px;line-height:20px;cursor:pointer;white-space:nowrap;text-decoration:none;}',
    '.dsh-ink-paper-btn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);}',
    '.dsh-ink-paper-btn:focus-visible{outline:var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));outline-offset:2px;}',
    '.dsh-ink-paper-btn--primary{background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-on-color);}',
    '.dsh-ink-paper-btn--primary:hover{background:var(--dsw-alias-button-primary-hover);color:var(--dsw-alias-label-on-color);}',
    '.dsh-ink-paper-btn:disabled{cursor:default;opacity:0.5;}',
    '.dsh-ink-paper-btn--danger:hover{background:var(--dsw-alias-interactive-bg-hover-danger);color:var(--dsw-alias-state-error-primary);}',

    // ── 导入面板 ──
    '.dsh-ink-paper-panel{margin:4px 0 0;padding:16px;box-sizing:border-box;border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-layer-1);border:0.5px solid var(--dsw-alias-border-l2);display:flex;flex-direction:column;gap:12px;}',
    '.dsh-ink-paper-panel__title{font-size:14px;line-height:22px;color:var(--dsw-alias-label-primary);}',
    '.dsh-ink-paper-panel__hint{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);}',
    '.dsh-ink-paper-field{display:flex;flex-direction:column;gap:6px;}',
    '.dsh-ink-paper-field__label{font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary);}',
    '.dsh-ink-paper-input{box-sizing:border-box;height:36px;padding:0 12px;border:0.5px solid var(--dsw-alias-border-l3);border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:14px;line-height:22px;width:100%;max-width:320px;}',
    '.dsh-ink-paper-input:focus-visible{outline:var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));outline-offset:0;}',
    '.dsh-ink-paper-file{font-size:13px;line-height:20px;color:var(--dsw-alias-label-primary);}',

    // ── 校验结果 ──
    '.dsh-ink-paper-report{display:flex;flex-direction:column;gap:8px;padding:12px;box-sizing:border-box;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-bg-base);border:0.5px solid var(--dsw-alias-border-l2);}',
    '.dsh-ink-paper-report__head{display:flex;align-items:center;gap:8px;font-size:13px;line-height:20px;font-weight:500;}',
    '.dsh-ink-paper-report__head--ok{color:var(--dsw-alias-state-success-primary);}',
    '.dsh-ink-paper-report__head--fail{color:var(--dsw-alias-state-error-primary);}',
    '.dsh-ink-paper-report__stats{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);}',
    '.dsh-ink-paper-report__group{display:flex;flex-direction:column;gap:4px;}',
    '.dsh-ink-paper-report__glabel{font-size:12px;line-height:18px;font-weight:500;color:var(--dsw-alias-label-secondary);}',
    '.dsh-ink-paper-report__item{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);padding-left:12px;position:relative;}',
    '.dsh-ink-paper-report__item::before{content:"·";position:absolute;left:2px;color:var(--dsw-alias-label-dimmed);}',
    '.dsh-ink-paper-report__item--fail{color:var(--dsw-alias-state-error-primary);}',
    '.dsh-ink-paper-report__item--warn{color:var(--dsw-alias-state-warn-primary);}',
    '.dsh-ink-paper-report__table{border-collapse:collapse;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);margin-top:4px;}',
    '.dsh-ink-paper-report__table td{padding:2px 12px 2px 0;white-space:nowrap;}',
    '.dsh-ink-paper-report__table td:last-child{text-align:right;}',

    // ── 规范阅读区（页内 Markdown） ──
    '.dsh-ink-paper-spec{margin:4px 0 8px;padding:16px 20px;box-sizing:border-box;border-radius:var(--dsw-radius-lg);background:var(--dsw-alias-bg-layer-1);border:0.5px solid var(--dsw-alias-border-l2);max-height:520px;overflow-y:auto;}',
    '.dsh-ink-paper-md__h{margin:16px 0 8px;color:var(--dsw-alias-label-primary);font-weight:600;}',
    '.dsh-ink-paper-md__h:first-child{margin-top:0;}',
    '.dsh-ink-paper-md__h--1{font-size:20px;line-height:28px;}',
    '.dsh-ink-paper-md__h--2{font-size:16px;line-height:24px;padding-bottom:6px;border-bottom:0.5px solid var(--dsw-alias-border-l2);}',
    '.dsh-ink-paper-md__h--3{font-size:14px;line-height:22px;}',
    '.dsh-ink-paper-md__h--4{font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary);}',
    '.dsh-ink-paper-md__p{margin:8px 0;color:var(--dsw-alias-label-primary);font-size:13px;line-height:21px;}',
    '.dsh-ink-paper-md__ul,.dsh-ink-paper-md__ol{margin:8px 0;padding-left:22px;color:var(--dsw-alias-label-primary);font-size:13px;line-height:21px;}',
    '.dsh-ink-paper-md__ul li,.dsh-ink-paper-md__ol li{margin:3px 0;}',
    '.dsh-ink-paper-md__code{padding:1px 5px;border-radius:3px;background:var(--dsw-alias-markdown-inline-code);font-family:var(--ds-font-family-code);font-size:12px;color:var(--dsw-alias-label-primary);}',
    '.dsh-ink-paper-md__pre{margin:10px 0;padding:12px 14px;box-sizing:border-box;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-markdown-code-block);color:var(--dsw-alias-label-primary);font-family:var(--ds-font-family-code);font-size:12px;line-height:19px;overflow-x:auto;white-space:pre;}',
    '.dsh-ink-paper-md__hr{margin:16px 0;border:0;border-top:0.5px solid var(--dsw-alias-border-l2);}',
    '.dsh-ink-paper-md__quote{margin:10px 0;padding:8px 14px;border-left:2px solid var(--dsw-alias-border-l3);color:var(--dsw-alias-label-secondary);font-size:13px;line-height:21px;}',
    '.dsh-ink-paper-md__link{color:var(--dsw-alias-link);}',
    '.dsh-ink-paper-md__tablewrap{margin:10px 0;overflow-x:auto;}',
    '.dsh-ink-paper-md__table{border-collapse:collapse;font-size:12px;line-height:19px;width:100%;}',
    '.dsh-ink-paper-md__table th{text-align:left;padding:6px 10px;background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-primary);font-weight:500;white-space:nowrap;}',
    '.dsh-ink-paper-md__table td{padding:6px 10px;border-top:0.5px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary);vertical-align:top;}',

    // ── 会话标题栏右上角的明暗切换 ──
    // 规格照该簇既有的工具按钮（ScheduleCatalogAction.module.css）：
    // 28×28 圆形、label-tertiary 色、hover 变 label-secondary + 淡背景。
    // 这个槽位本身右对齐，不需要任何定位技巧。
    '.dsh-ink-paper-toggle{display:inline-flex;flex:none;align-items:center;justify-content:center;width:28px;height:28px;padding:0;margin-left:4px;border:0;border-radius:28px;background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer;transition:color 120ms var(--ds-ease-in-out, ease), background-color 120ms var(--ds-ease-in-out, ease);}',
    '@media (hover: hover){.dsh-ink-paper-toggle:hover{color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-interactive-bg-hover);}}',
    '.dsh-ink-paper-toggle:focus-visible{color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-interactive-bg-hover);outline:var(--dsw-focus-ring-width, 2px) solid var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));outline-offset:-2px;}',
    '.dsh-ink-paper-toggle__icon{display:flex;align-items:center;justify-content:center;width:16px;height:16px;}',
    '.dsh-ink-paper-toggle__icon svg{display:block;}',
    // 标题栏里只放图标，文字用作无障碍名称与悬停提示。
    '.dsh-ink-paper-toggle__label{display:none;}',
  ].join('')

  /* ───────────────────────── 词条 ───────────────────────── */

  var DICT_EN = {
    '墨与纸主题': 'Ink and paper',
    '把界面换成纸与墨的配色。颜色、圆角、字体都随所选主题生效；浅色与深色跟随「外观」设置。关闭本插件才恢复宿主默认外观。': 'Replaces the interface palette with paper and ink. Corners and fonts follow the selected theme with no separate switches; light and dark follow the Appearance setting. Only turning this plugin off restores the default palette.',
    '明暗模式': 'Light or dark',
    '跟随系统': 'System',
    '浅色': 'Light',
    '深色': 'Dark',
    '点击切换到': 'Switch to',
    '正在读取设置…': 'Reading settings…',
    '这个 profile 的设置是只读的，无法在这里更改。': 'Settings in this profile are read-only and cannot be changed here.',
    '设置暂时不可用': 'Settings are temporarily unavailable',
    '保存失败，已恢复原值。': 'Could not save; the previous value was restored.',

    // 主题管理
    '主题': 'Theme',
    '当前使用的配色方案。内置的墨与纸不可删除；导入的主题可以重命名或删除。': 'The palette in use. The built-in Ink and paper cannot be removed; imported themes can be renamed or deleted.',
    '导入主题…': 'Import theme…',
    '导入主题': 'Import theme',
    '选择一份 CSS 变量文件。它必须同时定义明暗两套：:root 为浅色，body[data-ds-dark-theme] 为深色。': 'Choose a CSS variables file. It must define both modes: :root for light, body[data-ds-dark-theme] for dark.',
    '选择文件': 'Choose file',
    '主题名称': 'Theme name',
    '校验中…': 'Validating…',
    '导入并保存': 'Import and save',
    '取消': 'Cancel',
    '导入失败': 'Import failed',
    '校验通过': 'Validation passed',
    '保存': 'Save',
    '重命名': 'Rename',
    '删除': 'Delete',
    '确定删除这个主题？': 'Remove this theme?',
    '正在读取主题…': 'Loading themes…',
    '还没有导入任何主题。': 'No imported themes yet.',
    '个变量': 'variables',
    '警告': 'Warnings',
    '必须修正': 'Must fix',

    // 设计规范
    '主题设计规范': 'Theme design spec',
    '变量语义地图、硬性与软性要求、设计边界、检查清单。先读它再动手，能省一轮返工。': 'Variable semantics, hard and soft requirements, design boundaries, and a checklist. Read it first to save a round of rework.',
    '阅读规范': 'Read spec',
    '收起规范': 'Hide spec',
    '下载模板': 'Download template',
    '正在读取规范…': 'Reading spec…',
    '读取规范失败。': 'Could not load the spec.',
  }
  var DICT_ZH = {}
  Object.keys(DICT_EN).forEach(function (k) { DICT_ZH[k] = k })

  function fallbackTranslate(key) {
    var lang = (document.documentElement.getAttribute('lang') || '').toLowerCase()
    if (lang.indexOf('zh') === 0) return key
    return Object.prototype.hasOwnProperty.call(DICT_EN, key) ? DICT_EN[key] : key
  }

  /* ───────────────────────── 插件 ───────────────────────── */

  window.__ModuleLoader__.load({
    id: PLUGIN_ID,
    factory: function (require) {
      var React = require('react')
      var h = React.createElement

      /** 往 head 里放一张由本包持有的样式表；返回移除函数。 */
      function insertStyle(name, css) {
        var tag = document.createElement('style')
        tag.setAttribute('data-plugin', PLUGIN_ID)
        tag.setAttribute('data-plugin-css', PLUGIN_ID + '/' + name)
        tag.textContent = css
        document.head.appendChild(tag)
        return function () { tag.remove() }
      }

      return {
        inject: ['slots'],
        apply: function (ctx) {
          var translate = fallbackTranslate
          var listeners = []
          function notify() { listeners.slice().forEach(function (fn) { fn() }) }

          /* 词条：可选依赖，locale 服务不在时退回按 <html lang> 猜。 */
          ctx.inject(['locale'], function (scope) {
            var locale = scope.locale
            scope.effect(function () {
              var off = locale.register(NS, { zh: DICT_ZH, en: DICT_EN })
              return typeof off === 'function' ? off : function () {}
            }, 'ink-paper: dictionaries')
            scope.effect(function () {
              translate = locale.bind(NS)
              notify()
              var off = locale.subscribe ? locale.subscribe(notify) : undefined
              return function () {
                translate = fallbackTranslate
                if (typeof off === 'function') off()
              }
            }, 'ink-paper: bind locale')
          })

          /* 状态：读 Host 配置里的当前主题（volatile 字段），写回同一条路径。
             `failed` 只在一次写入被拒后短暂为真，用来在行内说明发生了什么。 */
          var BUILTIN_THEME = { id: 'ink-paper', name: '墨与纸', builtin: true }
          var state = {
            status: 'loading',
            writable: false,
            failed: false,
            activeTheme: 'ink-paper',
            themes: [BUILTIN_THEME],
            themesStatus: 'idle',
            themesError: '',
          }
          var form = null
          var applyPalette = function () {}
          function setPaletteApplier(fn) { applyPalette = fn }
          // null 表示使用内置墨与纸的 palette()；否则是导入主题的 token 表。
          var activeTokens = null
          // 校验模块（动态 import 得到）。加载失败时导入功能不可用，
          // 其余功能（配色、开关）不受影响。
          var themeSchema = null
          function loadThemeSchema() {
            return import(MODULE_URL).then(function (mod) {
              themeSchema = mod
              return mod
            }, function () {
              themeSchema = null
              return null
            })
          }

          /**
           * 把一份导入主题的 { light, dark } 转成 overrideTokens 要的结构：
           * 每个 token 一个 { light, dark }。导入主题可能只给了部分 token，
           * 缺的那些不覆盖 —— 宿主默认值兜底，这与校验器的 REQUIRED 一致。
           */
          function tokensOfTheme(theme) {
            if (!theme || typeof theme !== 'object') return null
            var light = theme.light && typeof theme.light === 'object' ? theme.light : {}
            var dark = theme.dark && typeof theme.dark === 'object' ? theme.dark : {}
            var out = {}
            var names = {}
            Object.keys(light).forEach(function (n) { names[n] = true })
            Object.keys(dark).forEach(function (n) { names[n] = true })
            var any = false
            Object.keys(names).forEach(function (n) {
              var l = light[n]
              var d = dark[n]
              // 单边缺值时用另一边兜底，避免某个模式出现空值。
              if (typeof l !== 'string' && typeof d !== 'string') return
              out[n] = { light: typeof l === 'string' ? l : d, dark: typeof d === 'string' ? d : l }
              any = true
            })
            return any ? out : null
          }

          /** 拉取导入主题列表。 */
          function loadThemes() {
            state.themesStatus = 'loading'
            notify()
            return fetch(THEME_ROUTE, { credentials: 'same-origin' })
              .then(function (r) {
                if (!r.ok) throw new Error('HTTP ' + r.status)
                return r.json()
              })
              .then(function (data) {
                var list = Array.isArray(data && data.themes) ? data.themes : []
                state.themes = [BUILTIN_THEME].concat(list.map(function (t) {
                  return { id: String(t.id), name: String(t.name || t.id), builtin: false }
                }))
                state.themesStatus = 'ready'
                state.themesError = ''
                notify()
                return state.themes
              }, function (e) {
                state.themesStatus = 'error'
                state.themesError = String(e && e.message ? e.message : e)
                notify()
                return state.themes
              })
          }

          /** 载入当前活动主题的 token 并应用。 */
          function applyActiveTheme() {
            var id = state.activeTheme
            if (id === 'ink-paper') {
              activeTokens = null
              applyPalette()
              return Promise.resolve(true)
            }
            return fetch(THEME_ROUTE + '/' + encodeURIComponent(id), { credentials: 'same-origin' })
              .then(function (r) {
                if (!r.ok) throw new Error('HTTP ' + r.status)
                return r.json()
              })
              .then(function (data) {
                var tokens = tokensOfTheme(data && data.theme)
                if (tokens === null) throw new Error('empty')
                activeTokens = tokens
                applyPalette()
                return true
              }, function () {
                // 读不到就退回内置主题，界面不会停在半套色上。
                activeTokens = null
                applyPalette()
                state.themesError = '读取主题失败，已退回墨与纸。'
                notify()
                return false
              })
          }

          function readSnapshot() {
            if (form === null) return
            var snap = form.getSnapshot()
            state.status = snap.status
            state.writable = snap.writable
            var value = snap.value
            var nextTheme = state.activeTheme
            if (value && typeof value === 'object') {
              if (typeof value.activeTheme === 'string' && value.activeTheme !== '') nextTheme = value.activeTheme
            }
            var changed = nextTheme !== state.activeTheme
            state.activeTheme = nextTheme
            if (changed) applyActiveTheme()
            notify()
          }

          ctx.inject(['configForms'], function (scope) {
            form = scope.configForms.get(ENTRY_ID)
            scope.effect(function () {
              var off = form.subscribe(readSnapshot)
              readSnapshot()
              // 配置到手后再拉主题列表：先知道活动主题 id，才知道要应用哪个。
              // 顺序反过来会让导入主题在首帧用内置配色闪一下。
              // 校验模块与主题列表并行加载，导入面板打开前就绪。
              void loadThemeSchema()
              void loadThemes().then(function () { return applyActiveTheme() })
              return off
            }, 'ink-paper: settings form')
          })

          /**
           * 写一个设置字段。
           *
           * 注意 activeTheme 的处理：这里先乐观更新 state，随后 readSnapshot()
           * 读回来的 Host 值跟 state 已经相同，`changed` 判定永远为 false ——
           * 所以不能把「重新应用主题」寄托在那个判定上，否则切换主题不会立即生效
           * （表现为必须重启 DSH）。
           * 这里在写入成功后直接应用一次，保证即时生效。
           */
          function write(field, value) {
            state[field] = value
            state.failed = false
            notify()
            if (form === null) return Promise.resolve(false)
            var applyNow = field === 'activeTheme'
            if (applyNow) void applyActiveTheme()
            return form.set(field, value).then(function (accepted) {
              state.failed = !accepted
              readSnapshot()
              // Host 拒绝写入时，applyActiveTheme 已经按旧 state 应用过一次；
              // readSnapshot 发现回滚后的值与 state 不同，会再纠正一次。
              return accepted
            }, function () {
              state.failed = true
              readSnapshot()
              return false
            })
          }

          /* 配色层：内置主题是 palette()；导入的主题从 Host 的
             /dsh-ink-paper/themes 读回来，两套 token 直接喂给同一个
             overrideTokens。切换主题 = 用新的 token 覆盖同一层
             （同 source 会替换整层）。 */
          ctx.inject(['theme'], function (scope) {
            var theme = scope.theme
            var disposeTheme = null
            var applyPalette = function () {
              if (disposeTheme !== null) { disposeTheme(); disposeTheme = null }
              // 内置主题：整套 palette（颜色 + 圆角 + 字体）。
              // 导入主题：以内置的「非颜色部分」打底，再叠加主题自己的 token ——
              // 这样导入主题没写圆角/字体时仍有随包字体与方角，不会掉回宿主默认；
              // 主题里写了 --dsw-radius-* / --dsw-font-* 就覆盖掉，正好实现
              // 「圆角与字体写在主题 CSS 里」。
              var tokens = palette()
              if (activeTokens !== null) {
                var base = tokens
                tokens = {}
                Object.keys(base).forEach(function (n) { tokens[n] = base[n] })
                Object.keys(activeTokens).forEach(function (n) { tokens[n] = activeTokens[n] })
              }
              disposeTheme = theme.overrideTokens(PLUGIN_ID, tokens)
            }
            scope.effect(function () {
              applyPalette()
              return function () { if (disposeTheme !== null) disposeTheme() }
            }, 'ink-paper: palette tokens')
            setPaletteApplier(applyPalette)
          })

          /* 两份常驻样式表：
             · 字体文件（@font-face）—— 加载字体要用，不是变量，没法走 token
             · corner-shape 修正 —— CSS 属性，同样不是变量
             圆角与字体变量本身已经在 palette() 里，随主题切换。 */
          ctx.effect(function () {
            var offFaces = insertStyle('font-faces', FONT_FACES)
            var offShape = insertStyle('corner-shape', CORNER_CSS)
            return function () { offFaces(); offShape() }
          }, 'ink-paper: font files and corner shape')

          /* 设置页：独立一页。
             页面标题与左侧导航文字由 settings.section 的 label 提供，这里只画内容列。
             说明文字全部放在左列（标题下方），右列只放控件或状态标签 ——
             右列是 flex:none，放长文字会把左列挤成竖排。 */

          /* 主题选择行 + 导入面板。 */
          function ThemeRow(props) {
            var disabled = props.disabled
            var themes = state.themes
            var options = themes.map(function (t) {
              return h('option', { key: t.id, value: t.id }, t.name)
            })
            return h('div', { className: 'dsh-ink-paper-row' },
              h('div', { className: 'dsh-ink-paper-row__text' },
                h('div', { className: 'dsh-ink-paper-row__title', id: 'dsh-ink-paper-title-theme' }, translate('主题')),
                h('div', { className: 'dsh-ink-paper-row__desc' },
                  state.themesStatus === 'error' && state.themesError !== ''
                    ? state.themesError
                    : translate('当前使用的配色方案。内置的墨与纸不可删除；导入的主题可以重命名或删除。'))),
              h('div', { className: 'dsh-ink-paper-row__controls' },
                h('select', {
                  className: 'dsh-ink-paper-select',
                  value: state.activeTheme,
                  disabled: disabled || state.themesStatus === 'loading',
                  'aria-labelledby': 'dsh-ink-paper-title-theme',
                  onChange: function (e) { void props.onSelect(e.target.value) },
                }, options)))
          }

          /**
           * 极简 Markdown 渲染器。只支持规范文档实际用到的语法：
           * # 标题、- 列表、1. 有序列表、| 表格、``` 代码块、`行内代码`、
           * **粗体**、[链接](url)、> 引用、--- 分隔线。
           *
           * 为什么自己写：静态包的模块表里没有 markdown 库，而这份文档是
           * 我们自己的固定文件，语法可控。渲染成 React 元素而不是
           * dangerouslySetInnerHTML，避免把文档里的尖括号当 HTML 执行。
           */
          function renderMarkdown(text) {
            var lines = String(text).split('\n')
            var blocks = []
            var i = 0
            var key = 0
            var inline = function (s) {
              // 行内代码 / 粗体 / 链接 三种，按出现顺序切成片段。
              var out = []
              var re = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\[[^\]]+\]\([^)]+\))/
              var rest = s
              var guard = 0
              while (rest !== '' && guard < 200) {
                guard++
                var m = re.exec(rest)
                if (m === null) { out.push(rest); break }
                if (m.index > 0) out.push(rest.slice(0, m.index))
                var tok = m[0]
                if (tok.charAt(0) === '`') {
                  out.push(h('code', { key: 'c' + (key++), className: 'dsh-ink-paper-md__code' }, tok.slice(1, -1)))
                } else if (tok.slice(0, 2) === '**') {
                  out.push(h('strong', { key: 'b' + (key++) }, tok.slice(2, -2)))
                } else {
                  var mm = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(tok)
                  if (mm !== null) {
                    // 只渲染为文本 + 地址提示：Electron 里点外链不会打开新窗，
                    // 做成可点链接反而误导。
                    out.push(h('span', { key: 'l' + (key++), className: 'dsh-ink-paper-md__link' }, mm[1]))
                  } else {
                    out.push(tok)
                  }
                }
                rest = rest.slice(m.index + tok.length)
              }
              return out.length === 0 ? s : out
            }

            while (i < lines.length) {
              var line = lines[i]

              // 代码块
              if (/^```/.test(line)) {
                var buf = []
                i++
                while (i < lines.length && !/^```/.test(lines[i])) { buf.push(lines[i]); i++ }
                i++
                blocks.push(h('pre', { key: 'p' + (key++), className: 'dsh-ink-paper-md__pre' }, buf.join('\n')))
                continue
              }

              // 标题
              var hd = /^(#{1,4})\s+(.*)$/.exec(line)
              if (hd !== null) {
                var lvl = hd[1].length
                blocks.push(h('div', {
                  key: 'h' + (key++),
                  className: 'dsh-ink-paper-md__h dsh-ink-paper-md__h--' + lvl,
                }, inline(hd[2])))
                i++
                continue
              }

              // 分隔线
              if (/^---+$/.test(line.trim())) {
                blocks.push(h('hr', { key: 'r' + (key++), className: 'dsh-ink-paper-md__hr' }))
                i++
                continue
              }

              // 引用
              if (/^>\s?/.test(line)) {
                var qbuf = []
                while (i < lines.length && /^>\s?/.test(lines[i])) { qbuf.push(lines[i].replace(/^>\s?/, '')); i++ }
                blocks.push(h('blockquote', { key: 'q' + (key++), className: 'dsh-ink-paper-md__quote' }, inline(qbuf.join(' '))))
                continue
              }

              // 表格
              if (line.indexOf('|') === 0 && i + 1 < lines.length && /^\|[\s:|-]+\|$/.test(lines[i + 1].trim())) {
                var rows = []
                var head = line
                i += 2
                while (i < lines.length && lines[i].indexOf('|') === 0) { rows.push(lines[i]); i++ }
                var cells = function (row) {
                  return row.replace(/^\|/, '').replace(/\|$/, '').split('|').map(function (c) { return c.trim() })
                }
                blocks.push(h('div', { key: 't' + (key++), className: 'dsh-ink-paper-md__tablewrap' },
                  h('table', { className: 'dsh-ink-paper-md__table' },
                    h('thead', null, h('tr', null, cells(head).map(function (c, ci) {
                      return h('th', { key: ci }, inline(c))
                    }))),
                    h('tbody', null, rows.map(function (r, ri) {
                      return h('tr', { key: ri }, cells(r).map(function (c, ci) {
                        return h('td', { key: ci }, inline(c))
                      }))
                    })))))
                continue
              }

              // 无序列表
              if (/^[-*]\s+/.test(line)) {
                var items = []
                while (i < lines.length && /^[-*]\s+/.test(lines[i])) {
                  items.push(lines[i].replace(/^[-*]\s+/, ''))
                  i++
                }
                blocks.push(h('ul', { key: 'u' + (key++), className: 'dsh-ink-paper-md__ul' },
                  items.map(function (it, ii) { return h('li', { key: ii }, inline(it)) })))
                continue
              }

              // 有序列表
              if (/^\d+\.\s+/.test(line)) {
                var oitems = []
                while (i < lines.length && /^\d+\.\s+/.test(lines[i])) {
                  oitems.push(lines[i].replace(/^\d+\.\s+/, ''))
                  i++
                }
                blocks.push(h('ol', { key: 'o' + (key++), className: 'dsh-ink-paper-md__ol' },
                  oitems.map(function (it, ii) { return h('li', { key: ii }, inline(it)) })))
                continue
              }

              // 空行
              if (line.trim() === '') { i++; continue }

              // 普通段落（连续非空行合并）
              var pbuf = []
              while (i < lines.length && lines[i].trim() !== ''
                && !/^(#{1,4}\s|```|>|[-*]\s|\d+\.\s|---)/.test(lines[i])
                && lines[i].indexOf('|') !== 0) {
                pbuf.push(lines[i])
                i++
              }
              if (pbuf.length > 0) {
                blocks.push(h('p', { key: 'pp' + (key++), className: 'dsh-ink-paper-md__p' }, inline(pbuf.join(' '))))
              } else {
                i++
              }
            }
            return blocks
          }

          /** 页内规范阅读区。 */
          function SpecView(props) {
            if (props.loading) {
              return h('div', { className: 'dsh-ink-paper-spec' },
                h('div', { className: 'dsh-ink-paper-row__desc' }, translate('正在读取规范…')))
            }
            if (props.text === '') {
              return h('div', { className: 'dsh-ink-paper-spec' },
                h('div', { className: 'dsh-ink-paper-row__desc' }, translate('读取规范失败。')))
            }
            return h('div', { className: 'dsh-ink-paper-spec' }, renderMarkdown(props.text))
          }

          /** 导入面板：选文件 → 校验 → 命名 → 保存。 */
          function ImportPanel(props) {
            var report = props.report
            var rows = []
            if (report !== null) {
              rows.push(h('div', {
                key: 'head',
                className: 'dsh-ink-paper-report__head ' + (report.ok ? 'dsh-ink-paper-report__head--ok' : 'dsh-ink-paper-report__head--fail'),
              }, report.ok ? '✓ ' + translate('校验通过') : '✕ ' + translate('导入失败')))
              rows.push(h('div', { key: 'stats', className: 'dsh-ink-paper-report__stats' },
                translate('浅色') + ' ' + report.stats.light + ' ' + translate('个变量')
                + ' · ' + translate('深色') + ' ' + report.stats.dark + ' ' + translate('个变量')))
              if (report.blocking.length > 0) {
                rows.push(h('div', { key: 'b', className: 'dsh-ink-paper-report__group' },
                  h('div', { className: 'dsh-ink-paper-report__glabel' }, translate('必须修正') + ' (' + report.blocking.length + ')'),
                  report.blocking.map(function (item, i) {
                    return h('div', { key: i, className: 'dsh-ink-paper-report__item dsh-ink-paper-report__item--fail' }, item.message)
                  })))
              }
              if (report.warnings.length > 0) {
                rows.push(h('div', { key: 'w', className: 'dsh-ink-paper-report__group' },
                  h('div', { className: 'dsh-ink-paper-report__glabel' }, translate('警告') + ' (' + report.warnings.length + ')'),
                  report.warnings.slice(0, 8).map(function (item, i) {
                    return h('div', { key: i, className: 'dsh-ink-paper-report__item dsh-ink-paper-report__item--warn' }, item.message)
                  })))
              }
              var contrast = (report.stats.contrast || []).filter(function (c) { return c.ratio < c.min })
              if (contrast.length === 0 && report.stats.contrast && report.stats.contrast.length > 0) {
                rows.push(h('div', { key: 'ct', className: 'dsh-ink-paper-report__stats' },
                  report.stats.contrast.map(function (c) {
                    return translate(c.mode === 'light' ? '浅色' : '深色') + ' ' + c.pair + ' ' + c.ratio + ':1'
                  }).join(' · ')))
              }
            }
            return h('div', { className: 'dsh-ink-paper-panel' },
              h('div', { className: 'dsh-ink-paper-panel__title' }, translate('导入主题')),
              h('p', { className: 'dsh-ink-paper-panel__hint' },
                translate('选择一份 CSS 变量文件。它必须同时定义明暗两套：:root 为浅色，body[data-ds-dark-theme] 为深色。')),
              h('div', { className: 'dsh-ink-paper-field' },
                h('label', { className: 'dsh-ink-paper-field__label', htmlFor: 'dsh-ink-paper-file' }, translate('选择文件')),
                h('input', {
                  id: 'dsh-ink-paper-file',
                  className: 'dsh-ink-paper-file',
                  type: 'file',
                  accept: '.css,text/css',
                  onChange: function (e) {
                    var input = e.target
                    var file = input.files && input.files[0]
                    if (!file) return
                    void props.onFile(file)
                  },
                })),
              report !== null && report.ok
                ? h('div', { className: 'dsh-ink-paper-field' },
                    h('label', { className: 'dsh-ink-paper-field__label', htmlFor: 'dsh-ink-paper-name' }, translate('主题名称')),
                    h('input', {
                      id: 'dsh-ink-paper-name',
                      className: 'dsh-ink-paper-input',
                      type: 'text',
                      value: props.name,
                      maxLength: 80,
                      onChange: function (e) { props.onName(e.target.value) },
                    }))
                : null,
              report !== null ? h('div', { className: 'dsh-ink-paper-report' }, rows) : null,
              h('div', { className: 'dsh-ink-paper-actions' },
                h('button', {
                  type: 'button',
                  className: 'dsh-ink-paper-btn dsh-ink-paper-btn--primary',
                  disabled: report === null || !report.ok || props.saving,
                  onClick: function () { void props.onSave() },
                }, props.saving ? translate('校验中…') : translate('导入并保存')),
                h('button', {
                  type: 'button',
                  className: 'dsh-ink-paper-btn',
                  onClick: function () { props.onCancel() },
                }, translate('取消'))))
          }

          /** 已导入主题的管理列表。 */
          function ThemeList(props) {
            var imported = state.themes.filter(function (t) { return !t.builtin })
            if (state.themesStatus === 'loading') {
              return h('div', { className: 'dsh-ink-paper-row__desc' }, translate('正在读取主题…'))
            }
            if (imported.length === 0) {
              return h('div', { className: 'dsh-ink-paper-row__desc' }, translate('还没有导入任何主题。'))
            }
            return h('div', null, imported.map(function (t) {
              var editing = props.renaming === t.id
              return h('div', { key: t.id, className: 'dsh-ink-paper-row' },
                editing
                  ? h('div', { className: 'dsh-ink-paper-row__text' },
                      h('input', {
                        className: 'dsh-ink-paper-input',
                        type: 'text',
                        value: props.renameText,
                        maxLength: 80,
                        autoFocus: true,
                        onChange: function (e) { props.onRenameText(e.target.value) },
                        onKeyDown: function (e) {
                          if (e.key === 'Enter') { e.preventDefault(); props.onRenameCommit(t) }
                          else if (e.key === 'Escape') { e.preventDefault(); props.onRenameCancel() }
                        },
                      }))
                  : h('div', { className: 'dsh-ink-paper-row__text' },
                      h('div', { className: 'dsh-ink-paper-row__title' }, t.name),
                      h('div', { className: 'dsh-ink-paper-row__desc' }, t.id)),
                h('div', { className: 'dsh-ink-paper-actions' },
                  editing
                    ? [
                        h('button', {
                          key: 'ok',
                          type: 'button',
                          className: 'dsh-ink-paper-btn dsh-ink-paper-btn--primary',
                          onClick: function () { props.onRenameCommit(t) },
                        }, translate('保存')),
                        h('button', {
                          key: 'no',
                          type: 'button',
                          className: 'dsh-ink-paper-btn',
                          onClick: function () { props.onRenameCancel() },
                        }, translate('取消')),
                      ]
                    : [
                        h('button', {
                          key: 'rn',
                          type: 'button',
                          className: 'dsh-ink-paper-btn',
                          disabled: props.disabled,
                          onClick: function () { props.onRenameStart(t) },
                        }, translate('重命名')),
                        h('button', {
                          key: 'rm',
                          type: 'button',
                          className: 'dsh-ink-paper-btn dsh-ink-paper-btn--danger',
                          disabled: props.disabled,
                          onClick: function () { void props.onDelete(t) },
                        }, translate('删除')),
                      ]))
            }))
          }

          function InkPaperPage() {
            var force = React.useState(0)
            React.useEffect(function () {
              var fn = function () { force[1](function (n) { return n + 1 }) }
              listeners.push(fn)
              return function () {
                var i = listeners.indexOf(fn)
                if (i >= 0) listeners.splice(i, 1)
              }
            }, [])
            // 导入面板的本地状态（不进 Config：它是一次性的操作流程）。
            var importOpen = React.useState(false)
            // 规范阅读区：首次展开时把 Markdown 读进来（只读一次）。
            var specOpen = React.useState(false)
            var specText = React.useState('')
            var specLoading = React.useState(false)

            var toggleSpec = function () {
              if (specOpen[0]) { specOpen[1](false); notify(); return }
              specOpen[1](true)
              notify()
              if (specText[0] !== '') return
              specLoading[1](true)
              notify()
              fetch(DOC_ROUTE + '/THEME-SPEC.md', { credentials: 'same-origin' })
                .then(function (r) {
                  if (!r.ok) throw new Error('HTTP ' + r.status)
                  return r.text()
                })
                .then(function (t) { specText[1](t); specLoading[1](false); notify() })
                .catch(function () { specText[1](''); specLoading[1](false); notify() })
            }
            var importReport = React.useState(null)
            var importSource = React.useState('')
            var importName = React.useState('')
            var importSaving = React.useState(false)

            var disabled = state.status !== 'ready' || !state.writable
            var statusLine = state.failed
              ? translate('保存失败，已恢复原值。')
              : state.status === 'loading'
                ? translate('正在读取设置…')
                : state.status === 'ready' && !state.writable
                  ? translate('这个 profile 的设置是只读的，无法在这里更改。')
                  : state.status === 'ready'
                    ? translate('把界面换成纸与墨的配色。颜色、圆角、字体都随所选主题生效；浅色与深色跟随「外观」设置。关闭本插件才恢复宿主默认外观。')
                    : translate('设置暂时不可用')

            /** 读文件 → 解析 → 校验，结果只放在本地状态里，不落盘。 */
            var onFile = function (file) {
              importSaving[1](false)
              var reader = new FileReader()
              reader.onload = function () {
                var text = String(reader.result || '')
                var parsed = themeSchema === null
                  ? { light: {}, dark: {}, problems: ['校验模块没有加载。'] }
                  : themeSchema.parseThemeCss(text)
                var verdict = themeSchema === null
                  ? { ok: false, blocking: [{ kind: 'module', message: '校验模块没有加载。' }], warnings: [], stats: { tokens: 0, light: 0, dark: 0, contrast: [] } }
                  : themeSchema.validate(parsed)
                importSource[1](text)
                importName[1](file.name.replace(/\.css$/i, ''))
                importReport[1](verdict)
                notify()
              }
              reader.onerror = function () {
                importReport[1]({
                  ok: false,
                  blocking: [{ kind: 'read', message: '文件读取失败。' }],
                  warnings: [],
                  stats: { tokens: 0, light: 0, dark: 0, contrast: [] },
                })
                notify()
              }
              reader.readAsText(file)
            }

            /** 保存：POST 到 Host 的主题路由，成功后刷新列表并切过去。 */
            var onSave = function () {
              var report = importReport[0]
              if (report === null || !report.ok) return
              var name = String(importName[0] || '').trim()
              if (name === '') return
              importSaving[1](true)
              notify()
              var parsed = themeSchema.parseThemeCss(String(importSource[0] || ''))
              var id = 'theme-' + Date.now().toString(36)
              fetch(THEME_ROUTE + '/' + id, {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ name: name, light: parsed.light, dark: parsed.dark, source: String(importSource[0] || '') }),
              }).then(function (r) {
                if (!r.ok) throw new Error('HTTP ' + r.status)
                return r.json()
              }).then(function () {
                importSaving[1](false)
                importOpen[1](false)
                importReport[1](null)
                importSource[1]('')
                return loadThemes().then(function () {
                  // 导入后直接切到新主题，省一次点击。
                  return write('activeTheme', id)
                })
              }).catch(function () {
                importSaving[1](false)
                importReport[1]({
                  ok: false,
                  blocking: [{ kind: 'save', message: '保存失败，请重试。' }],
                  warnings: [],
                  stats: { tokens: 0, light: 0, dark: 0, contrast: [] },
                })
                notify()
              })
            }

            var onSelect = function (id) {
              if (id === state.activeTheme) return
              void write('activeTheme', id)
            }

            // 重命名走行内输入框：Electron 里 window.prompt 不工作。
            var renaming = React.useState(null) // 正在改名的主题 id
            var renameText = React.useState('')

            var onRename = function (theme) {
              renaming[1](theme.id)
              renameText[1](theme.name)
              notify()
            }

            var commitRename = function (theme) {
              var name = String(renameText[0] || '').trim()
              renaming[1](null)
              if (name === '' || name === theme.name) { notify(); return }
              fetch(THEME_ROUTE + '/' + encodeURIComponent(theme.id), {
                method: 'PATCH',
                credentials: 'same-origin',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ name: name }),
              }).then(function () { return loadThemes() }).catch(function () { void 0 })
            }

            var onDelete = function (theme) {
              if (!window.confirm(translate('确定删除这个主题？'))) return
              fetch(THEME_ROUTE + '/' + encodeURIComponent(theme.id), {
                method: 'DELETE',
                credentials: 'same-origin',
              }).then(function () {
                // 删掉的正是当前主题时，退回内置墨与纸。
                if (state.activeTheme === theme.id) return write('activeTheme', 'ink-paper').then(function () { return loadThemes() })
                return loadThemes()
              }).catch(function () { void 0 })
            }

            return h('div', { className: 'dsh-ink-paper-page' },
              h('div', { className: 'dsh-ink-paper-page__lead' }, statusLine),

              // 主题选择
              h(ThemeRow, { disabled: disabled, onSelect: onSelect }),

              // 导入入口
              h('div', { className: 'dsh-ink-paper-row' },
                h('div', { className: 'dsh-ink-paper-row__text' },
                  h('div', { className: 'dsh-ink-paper-row__title' }, translate('导入主题')),
                  h('div', { className: 'dsh-ink-paper-row__desc' },
                    translate('选择一份 CSS 变量文件。它必须同时定义明暗两套：:root 为浅色，body[data-ds-dark-theme] 为深色。'))),
                h('div', { className: 'dsh-ink-paper-row__controls' },
                  h('div', { className: 'dsh-ink-paper-actions' },
                    h('button', {
                      type: 'button',
                      className: 'dsh-ink-paper-btn dsh-ink-paper-btn--primary',
                      disabled: disabled,
                      onClick: function () {
                        importOpen[1](!importOpen[0])
                        if (!importOpen[0]) {
                          importReport[1](null)
                          importSource[1]('')
                          importName[1]('')
                        }
                        notify()
                      },
                    }, importOpen[0] ? translate('取消') : translate('导入主题…'))))),

              // 设计规范入口：放在导入之下，先读再动手。
              // 「阅读规范」在页内展开 —— Electron 主窗口的 setWindowOpenHandler
              // 一律 deny，target=_blank 点了不会有任何反应。
              h('div', { className: 'dsh-ink-paper-row' },
                h('div', { className: 'dsh-ink-paper-row__text' },
                  h('div', { className: 'dsh-ink-paper-row__title' }, translate('主题设计规范')),
                  h('div', { className: 'dsh-ink-paper-row__desc' },
                    translate('变量语义地图、硬性与软性要求、设计边界、检查清单。先读它再动手，能省一轮返工。'))),
                h('div', { className: 'dsh-ink-paper-row__controls' },
                  h('div', { className: 'dsh-ink-paper-actions' },
                    h('button', {
                      type: 'button',
                      className: 'dsh-ink-paper-btn',
                      onClick: function () { toggleSpec() },
                    }, specOpen[0] ? translate('收起规范') : translate('阅读规范')),
                    h('a', {
                      className: 'dsh-ink-paper-btn',
                      href: DOC_ROUTE + '/theme-template.css',
                      download: 'dsh-theme-template.css',
                    }, translate('下载模板'))))),

              // 规范正文（点「阅读规范」后展开）
              specOpen[0] ? h(SpecView, { text: specText[0], loading: specLoading[0] }) : null,

              importOpen[0]
                ? h(ImportPanel, {
                    report: importReport[0],
                    name: importName[0],
                    saving: importSaving[0],
                    onFile: onFile,
                    onName: function (v) { importName[1](v); notify() },
                    onSave: onSave,
                    onCancel: function () {
                      importOpen[1](false)
                      importReport[1](null)
                      importSource[1]('')
                      importName[1]('')
                      notify()
                    },
                  })
                : null,

              // 已导入主题的管理列表
              h(ThemeList, {
                disabled: disabled,
                renaming: renaming[0],
                renameText: renameText[0],
                onRenameStart: onRename,
                onRenameText: function (v) { renameText[1](v); notify() },
                onRenameCommit: commitRename,
                onRenameCancel: function () { renaming[1](null); notify() },
                onDelete: onDelete,
              }))
          }

          /* ─────────── 明暗切换按钮（左侧栏底部，设置旁边） ───────────
             明暗是宿主的「外观」偏好，不是配色 token —— 主题 CSS 只能改颜色值，
             改不了当前处于哪个模式，所以这个按钮必须放在插件里、调 ctx.theme.setTheme。
             三态循环：跟随系统 → 浅色 → 深色 → 跟随系统。 */
          var SUN = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"><circle cx="8" cy="8" r="3.1"/><path d="M8 1.4v1.6M8 13v1.6M1.4 8h1.6M13 8h1.6M3.3 3.3l1.1 1.1M11.6 11.6l1.1 1.1M12.7 3.3l-1.1 1.1M4.4 11.6l-1.1 1.1"/></svg>'
          var MOON = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"><path d="M13.4 9.6A5.8 5.8 0 1 1 6.4 2.6a4.6 4.6 0 0 0 7 7Z"/></svg>'
          var AUTO = '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2"><circle cx="8" cy="8" r="5.6"/><path d="M8 2.4a5.6 5.6 0 0 1 0 11.2Z" fill="currentColor" stroke="none"/></svg>'
          var THEME_CYCLE = ['system', 'light', 'dark']
          var pref = 'system'
          var setPreference = function () {}

          ctx.inject(['theme'], function (scope) {
            var theme = scope.theme
            setPreference = function (id) {
              try { theme.setTheme(id) } catch (e) { /* 未知 id 宿主会抛，忽略 */ }
            }
            scope.effect(function () {
              var sync = function () {
                var snapshot = theme.getTheme()
                if (snapshot && typeof snapshot.preference === 'string') pref = snapshot.preference
                notify()
              }
              sync()
              var off = ctx.on('theme/change', sync)
              return typeof off === 'function' ? off : function () {}
            }, 'ink-paper: theme preference sync')
          })

          function prefLabel(p) {
            return p === 'system' ? translate('跟随系统') : p === 'dark' ? translate('深色') : translate('浅色')
          }

          function ThemeToggle(props) {
            var force = React.useState(0)
            React.useEffect(function () {
              var fn = function () { force[1](function (n) { return n + 1 }) }
              listeners.push(fn)
              return function () {
                var i = listeners.indexOf(fn)
                if (i >= 0) listeners.splice(i, 1)
              }
            }, [])
            var icon = pref === 'system' ? AUTO : pref === 'dark' ? MOON : SUN
            var next = THEME_CYCLE[(THEME_CYCLE.indexOf(pref) + 1) % THEME_CYCLE.length]
            var hint = translate('点击切换到') + ' ' + prefLabel(next)
            // 标题栏里只放图标：28×28 圆形，与同簇的其它工具按钮一致。
            // 文字标签不作为可见内容，只进 aria-label 与 title。
            return h('button', {
              type: 'button',
              className: 'dsh-ink-paper-toggle',
              'aria-label': translate('明暗模式') + '：' + prefLabel(pref) + '，' + hint,
              title: hint,
              onClick: function () { setPreference(next) },
            },
              // SVG 是本地常量，不是用户输入
              h('span', {
                className: 'dsh-ink-paper-toggle__icon',
                'aria-hidden': 'true',
                dangerouslySetInnerHTML: { __html: icon },
              }))
          }

          // 注册到会话标题栏右上角（"Right-aligned Session utilities"）。
          // 这个位置天然右对齐、不跟任何控件抢宽度，而且与会话工具按钮
          // （日程目录等）同一簇，视觉上对称和谐、点击顺手。
          ctx.slots.inject('conversation.session.header.utilities', function () {
            return ctx.slots.register({
              name: 'conversation.session.header.utilities',
              id: 'ink-paper-theme-toggle',
              // 排在日程目录（-5）之后，落在簇的右侧
              order: 0,
            }, ThemeToggle)
          })

          // 独立设置页：注册到 settings.section（设置左侧导航多一个入口），
          // 不再占用「通用设置」里的一行。order 30 排在「技能」(25) 之后。
          ctx.slots.inject('settings.section', function () {
            return ctx.slots.register({
              name: 'settings.section',
              id: 'ink-paper-theme',
              order: 30,
              label: function () { return translate('墨与纸主题') },
              locale: NS,
            }, InkPaperPage)
          })
          ctx.effect(function () {
            return insertStyle('page', ROW_CSS)
          }, 'ink-paper: settings page styles')
        },
      }
    },
  })
})()
