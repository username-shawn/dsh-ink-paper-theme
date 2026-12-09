/**
 * dsh-ink-paper-theme —— 主题文件的解析与校验（纯函数，无 DOM、无副作用）。
 *
 * 这份模块把「墨与纸的设计理念」翻译成可判定的规则，浏览器半侧与设置页共用：
 *
 *   1. 解析：把一份 CSS 变量文件拆成 { light, dark } 两套 token 值。
 *      · `:root { … }`（或 `html`、`body`）里的 --dsw-* 变量 = 浅色
 *      · `body[data-ds-dark-theme]` / `[data-ds-dark-theme]` 里的 = 深色
 *   2. 校验：三级规则（阻断 / 警告 / 通过），阻断项不通过就拒绝导入。
 *   3. 对比度：WCAG 2.1 相对亮度公式，支持 hex / rgb / rgba / 具名色。
 *
 * 这里的规则为什么是这些：
 *   · 明暗两套齐全 —— 少一套，用户切到另一模式必然不可读（阻断）。
 *   · 核心 token 齐全 —— 缺了关键几个，界面会有整块透明或死黑（阻断）。
 *   · 承载内容的表面必须不透明 —— 半透明面板会把背后的对话内容透出来，
 *     这是本插件真实踩过的缺陷（阻断）。
 *   · 主文字对页面底 ≥ 4.5:1 —— 可读性底线（阻断）。
 *   · 次级/三级文字、信号色、焦点环 —— 不足只警告，因为不同设计有取舍。
 */

/* ───────────────────────── 核心 token ───────────────────────── */

/**
 * 导入时必须提供的 token（少了任何一个就拒绝）。
 * 选这些的理由：它们决定「能不能画出完整界面」——
 * 页面底、四个层级的面、主/次级文字、边框、主按钮、焦点环。
 * 其余 100 多个 token 留空时由宿主的默认值兜底。
 */
export const REQUIRED_TOKENS = [
  '--dsw-alias-bg-base',
  '--dsw-alias-bg-layer-1',
  '--dsw-alias-bg-layer-2',
  '--dsw-alias-label-primary',
  '--dsw-alias-label-secondary',
  '--dsw-alias-border-l1',
  '--dsw-alias-border-l2',
  '--dsw-alias-button-primary-fill',
  '--dsw-alias-label-on-color',
]

/**
 * 「承载内容的表面」：这些 token 是面板、卡片、输入框、菜单、浮层的底色。
 * 它们的 alpha 必须足够高，否则背后的内容会透出来。
 */
export const OPAQUE_SURFACES = [
  '--dsw-alias-bg-base',
  '--dsw-alias-bg-layer-1',
  '--dsw-alias-bg-layer-2',
  '--dsw-alias-bg-layer-3',
  '--dsw-alias-bg-overlay',
  '--dsw-alias-bg-module-platform',
  '--dsw-alias-card-fill',
  '--dsw-alias-button-elevated-fill',
  '--dsw-alias-button-floating-fill',
  '--dsw-specific-menu',
  '--dsw-specific-input-major',
  '--dsw-specific-bubble',
  '--dsw-specific-selector',
  '--dsw-specific-tip',
  '--dsw-alias-markdown-code-block',
]

/** 需要「文字压在上面读得清」的对比度检查对。 */
export const TEXT_PAIRS = [
  { fg: '--dsw-alias-label-primary', bg: '--dsw-alias-bg-base', min: 4.5, blocking: true, label: '主文字 / 页面底' },
  { fg: '--dsw-alias-label-primary', bg: '--dsw-alias-bg-layer-2', min: 4.5, blocking: true, label: '主文字 / 面板底' },
  { fg: '--dsw-alias-label-on-color', bg: '--dsw-alias-button-primary-fill', min: 4.5, blocking: true, label: '主按钮文字 / 按钮底' },
  { fg: '--dsw-alias-label-secondary', bg: '--dsw-alias-bg-base', min: 4.5, blocking: false, label: '次级文字 / 页面底' },
  { fg: '--dsw-alias-label-tertiary', bg: '--dsw-alias-bg-base', min: 4.5, blocking: false, label: '三级文字 / 页面底' },
  { fg: '--dsw-alias-state-error-primary', bg: '--dsw-alias-bg-base', min: 4.5, blocking: false, label: '错误色 / 页面底' },
  { fg: '--dsw-alias-state-success-primary', bg: '--dsw-alias-bg-base', min: 4.5, blocking: false, label: '成功色 / 页面底' },
  { fg: '--dsw-alias-state-warn-primary', bg: '--dsw-alias-bg-base', min: 4.5, blocking: false, label: '警告色 / 页面底' },
  { fg: '--dsw-alias-link', bg: '--dsw-alias-bg-base', min: 4.5, blocking: false, label: '链接色 / 页面底' },
  { fg: '--dsw-focus-ring-color', bg: '--dsw-alias-bg-base', min: 3.0, blocking: false, label: '焦点环 / 页面底' },
]

/* ───────────────────────── 颜色解析 ───────────────────────── */

const NAMED = {
  transparent: [0, 0, 0, 0],
  black: [0, 0, 0, 1],
  white: [255, 255, 255, 1],
  red: [255, 0, 0, 1],
  green: [0, 128, 0, 1],
}

/**
 * 解析一个 CSS 颜色成 [r, g, b, a]。
 * @param {string} value - CSS 颜色文本。
 * @returns {number[] | undefined} 解析失败返回 undefined。
 */
export function parseColor(value) {
  if (typeof value !== 'string') return undefined
  var v = value.trim().toLowerCase()
  if (v === '') return undefined
  if (Object.prototype.hasOwnProperty.call(NAMED, v)) return NAMED[v].slice()

  // #rgb / #rgba / #rrggbb / #rrggbbaa
  var m = /^#([0-9a-f]{3,8})$/.exec(v)
  if (m !== null) {
    var hex = m[1]
    if (hex.length === 3 || hex.length === 4) {
      var r3 = parseInt(hex[0] + hex[0], 16)
      var g3 = parseInt(hex[1] + hex[1], 16)
      var b3 = parseInt(hex[2] + hex[2], 16)
      var a3 = hex.length === 4 ? parseInt(hex[3] + hex[3], 16) / 255 : 1
      return [r3, g3, b3, a3]
    }
    if (hex.length === 6 || hex.length === 8) {
      return [
        parseInt(hex.slice(0, 2), 16),
        parseInt(hex.slice(2, 4), 16),
        parseInt(hex.slice(4, 6), 16),
        hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1,
      ]
    }
    return undefined
  }

  // rgb() / rgba()
  var fn = /^rgba?\(([^)]*)\)$/.exec(v)
  if (fn !== null) {
    var parts = fn[1].split(/[,/\s]+/).filter(function (s) { return s !== '' })
    if (parts.length < 3) return undefined
    var chan = function (s) {
      if (s.indexOf('%') >= 0) return Math.round(parseFloat(s) * 2.55)
      return parseFloat(s)
    }
    var r = chan(parts[0])
    var g = chan(parts[1])
    var b = chan(parts[2])
    var a = parts.length > 3 ? (parts[3].indexOf('%') >= 0 ? parseFloat(parts[3]) / 100 : parseFloat(parts[3])) : 1
    if ([r, g, b].some(function (n) { return !isFinite(n) }) || !isFinite(a)) return undefined
    return [r, g, b, a]
  }

  // color-mix() 与其它表达式：能算不算「合法颜色」是浏览器的事，
  // 这里只确认它是 CSS 值，对比度检查跳过。
  if (/^(color-mix|color|lab|lch|oklab|oklch|hsl|hwb)\(/.test(v)) return 'unsupported'
  return undefined
}

/** WCAG 相对亮度。 */
function luminance(rgb) {
  var f = function (c) {
    var s = c / 255
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4)
  }
  return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2])
}

/** 把带 alpha 的前景合成到不透明背景上。 */
function composite(fg, bg) {
  var a = fg[3] === undefined ? 1 : fg[3]
  return [
    fg[0] * a + bg[0] * (1 - a),
    fg[1] * a + bg[1] * (1 - a),
    fg[2] * a + bg[2] * (1 - a),
    1,
  ]
}

/**
 * 两个颜色的对比度（1..21）。
 *
 * 半透明值按真实渲染顺序合成：
 *   背景（可能是淡洗色）→ 叠到 `ground` 上变成实色 → 前景（可能带 alpha）→ 叠上去
 *
 * @param {string} fgValue - 前景色。
 * @param {string} bgValue - 背景色（可带 alpha）。
 * @param {string} [ground] - 背景之下的一层，默认白。
 *   深色模式的调用方应传该模式的页面底色，否则深底上的淡洗色会算错。
 * @returns {number | undefined} 任一不可解析返回 undefined。
 */
export function contrast(fgValue, bgValue, ground) {
  var fg = parseColor(fgValue)
  var bg = parseColor(bgValue)
  if (fg === undefined || bg === undefined || fg === 'unsupported' || bg === 'unsupported') return undefined
  var base = parseColor(ground === undefined ? '#ffffff' : ground)
  if (base === undefined || base === 'unsupported') base = [255, 255, 255, 1]
  var solid = composite(bg, base)
  var front = composite(fg, solid)
  var a = luminance(front)
  var b = luminance(solid)
  var hi = Math.max(a, b)
  var lo = Math.min(a, b)
  return (hi + 0.05) / (lo + 0.05)
}

/* ───────────────────────── CSS 解析 ───────────────────────── */

/**
 * 去掉 CSS 注释（保留字符串里的 `/*` 不算，但主题文件里极少见）。
 */
function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, '')
}

/**
 * 从一个声明块里抽出 `--dsw-*: value` 对。
 * @param {string} block - 大括号内的文本。
 * @returns {Object<string, string>}
 */
function declarations(block) {
  var out = {}
  // 以分号切分，但跳过括号内的分号（rgb(0 0 0 / 0.5) 里的不算，
  // 真正的风险是 url(data:...) 里的分号；主题 token 里不会有 url）。
  var depth = 0
  var start = 0
  var push = function (chunk) {
    var idx = chunk.indexOf(':')
    if (idx < 0) return
    var name = chunk.slice(0, idx).trim()
    var value = chunk.slice(idx + 1).trim()
    if (name.indexOf('--') !== 0) return
    // 去掉值末尾可能残留的分号与空白
    out[name] = value.replace(/;+$/, '').trim()
  }
  for (var i = 0; i < block.length; i++) {
    var ch = block[i]
    if (ch === '(') depth++
    else if (ch === ')') depth = Math.max(0, depth - 1)
    else if (ch === ';' && depth === 0) {
      push(block.slice(start, i))
      start = i + 1
    }
  }
  push(block.slice(start))
  return out
}

/**
 * 把一份 CSS 拆成浅色与深色两套 token。
 *
 * 选择器判定：
 *   · 含 `data-ds-dark-theme`（或 `prefers-color-scheme: dark` 媒体块）
 *     → 深色
 *   · 其余带 `--dsw-*` 声明的块 → 浅色
 *
 * @param {string} text - CSS 文本。
 * @returns {{ light: Object, dark: Object, problems: string[] }}
 */
export function parseThemeCss(text) {
  var light = {}
  var dark = {}
  var problems = []
  var css = stripComments(String(text === undefined || text === null ? '' : text))

  // 逐块扫描：找到 `selector { body }`，处理嵌套的 @media。
  var i = 0
  var stack = []
  var buffer = ''
  while (i < css.length) {
    var ch = css[i]
    if (ch === '{') {
      var selector = buffer.trim()
      stack.push(selector)
      buffer = ''
      i++
      continue
    }
    if (ch === '}') {
      var last = stack.pop()
      // 最内层不是 at-rule 时按声明块处理
      if (last !== undefined && last.charAt(0) !== '@') {
        var decls = declarations(buffer)
        if (Object.keys(decls).length > 0) {
          var context = stack.join(' ').toLowerCase() + ' ' + last.toLowerCase()
          var isDark = context.indexOf('data-ds-dark-theme') >= 0
            || context.indexOf('prefers-color-scheme: dark') >= 0
            || context.indexOf('[data-theme="dark"]') >= 0
            || context.indexOf("[data-theme='dark']") >= 0
          var target = isDark ? dark : light
          for (var k in decls) {
            if (!Object.prototype.hasOwnProperty.call(decls, k)) continue
            // 同一个 token 在多个块里重复：后者覆盖前者，与 CSS 一致。
            target[k] = decls[k]
          }
        }
      }
      buffer = ''
      i++
      continue
    }
    buffer += ch
    i++
  }

  if (Object.keys(light).length === 0 && Object.keys(dark).length === 0) {
    problems.push('没有读到任何 --dsw-* 变量声明；请确认这是一份 CSS 变量文件。')
  }
  return { light: light, dark: dark, problems: problems }
}

/* ───────────────────────── 变量分类 ───────────────────────── */

/**
 * 圆角变量：值是长度而不是颜色。
 * 导入的主题可以写这些来覆盖内置的方角。
 */
export function isRadiusToken(name) {
  return /^--dsw-radius-/.test(name)
}

/**
 * 字体变量：值是字体族或 font 简写，不是颜色。
 * 覆盖 --dsw-font-* 全家与 --ds-font-family-code。
 */
export function isFontToken(name) {
  return /^--dsw-font-/.test(name) || name === '--ds-font-family-code'
}

/** 是否为合法的 CSS 长度（0 也可以不带单位）。 */
export function isLength(value) {
  var v = String(value).trim()
  if (v === '') return false
  // var() / calc() / clamp() 等交给浏览器解析
  if (/^(var|calc|clamp|min|max)\(/.test(v)) return true
  // 0 可以不带单位
  if (v === '0') return true
  return /^-?\d*\.?\d+(px|rem|em|%|vw|vh|ch|ex|pt|cm|mm|in|q)$/i.test(v)
}

/* ───────────────────────── 校验 ───────────────────────── */

/**
 * 校验一套解析出来的主题。
 *
 * @param {{ light: Object, dark: Object, problems: string[] }} parsed
 * @returns {{
 *   ok: boolean,
 *   blocking: Array<{kind: string, message: string}>,
 *   warnings: Array<{kind: string, message: string}>,
 *   stats: { tokens: number, contrast: Array }
 * }}
 */
export function validate(parsed) {
  var blocking = []
  var warnings = []
  var contrastRows = []
  var lightKeys = Object.keys(parsed.light)
  var darkKeys = Object.keys(parsed.dark)

  ;(parsed.problems || []).forEach(function (p) {
    blocking.push({ kind: 'parse', message: p })
  })

  // 1) 明暗两套都必须有
  if (lightKeys.length === 0) blocking.push({ kind: 'light', message: '缺少浅色（light）一套。' })
  if (darkKeys.length === 0) {
    blocking.push({
      kind: 'dark',
      message: '缺少深色（dark）一套。主题必须同时定义明暗两种模式——把深色写进 body[data-ds-dark-theme] { … } 块。',
    })
  }

  // 2) 核心 token 齐全（两套各查）
  ;['light', 'dark'].forEach(function (mode) {
    var set = mode === 'light' ? parsed.light : parsed.dark
    if (Object.keys(set).length === 0) return
    var missing = REQUIRED_TOKENS.filter(function (t) {
      return !Object.prototype.hasOwnProperty.call(set, t)
    })
    if (missing.length > 0) {
      var zhMode = mode === 'light' ? '浅色' : '深色'
      blocking.push({
        kind: 'required',
        message: zhMode + '缺少 ' + missing.length + ' 个必需变量：' + missing.join('、'),
      })
    }
  })

  // 3) 值合法性 + 表面不透明
  //
  // 变量分三类，不能一律按颜色校验：
  //   · 颜色（绝大多数）—— 必须能解析成颜色
  //   · 圆角（--dsw-radius-*）—— CSS 长度，如 0px / 2px / 0.5rem
  //   · 字体（--dsw-font-*、--ds-font-family-code）—— 字体族或 font 简写
  ;[['light', parsed.light], ['dark', parsed.dark]].forEach(function (entry) {
    var mode = entry[0]
    var set = entry[1]
    var zhMode = mode === 'light' ? '浅色' : '深色'
    Object.keys(set).forEach(function (name) {
      var raw = set[name]
      // var() 引用无法在此求值，跳过（浏览器会解析）。
      if (/^var\(/.test(raw)) return
      if (isRadiusToken(name)) {
        if (!isLength(raw)) {
          blocking.push({ kind: 'length', message: zhMode + ' ' + name + ' 是圆角，应该是一个长度值（如 0px / 4px / 0.5rem），但读到：' + raw })
        }
        return
      }
      if (isFontToken(name)) {
        if (String(raw).trim() === '') {
          blocking.push({ kind: 'font', message: zhMode + ' ' + name + ' 是字体变量，值不能为空。' })
        }
        return
      }
      var parsedColor = parseColor(raw)
      if (parsedColor === undefined) {
        blocking.push({ kind: 'color', message: zhMode + ' ' + name + ' 的值无法识别：' + raw })
      }
    })
    OPAQUE_SURFACES.forEach(function (name) {
      if (!Object.prototype.hasOwnProperty.call(set, name)) return
      var c = parseColor(set[name])
      if (c === undefined || c === 'unsupported') return
      var alpha = c[3] === undefined ? 1 : c[3]
      if (alpha < 0.9) {
        blocking.push({
          kind: 'opacity',
          message: zhMode + ' ' + name + ' 是承载内容的表面，但透明度只有 '
            + Math.round(alpha * 100) + '%（需要 ≥90%）。半透明的面板会把背后的对话内容透出来。',
        })
      }
    })
  })

  // 4) 对比度
  ;['light', 'dark'].forEach(function (mode) {
    var set = mode === 'light' ? parsed.light : parsed.dark
    if (Object.keys(set).length === 0) return
    var zhMode = mode === 'light' ? '浅色' : '深色'
    TEXT_PAIRS.forEach(function (pair) {
      if (!Object.prototype.hasOwnProperty.call(set, pair.fg)) return
      if (!Object.prototype.hasOwnProperty.call(set, pair.bg)) return
      // 背景可能带 alpha（淡洗色）。它叠在该模式的页面底上，
      // 所以先把页面底色作为 ground 传进去 —— 否则深色模式下
      // 淡洗色会被错误地合成到白色上，算出假的高对比度。
      var ground = Object.prototype.hasOwnProperty.call(set, '--dsw-alias-bg-base')
        ? set['--dsw-alias-bg-base']
        : undefined
      var ratio = contrast(set[pair.fg], set[pair.bg], ground)
      if (ratio === undefined) return
      var rounded = Math.round(ratio * 100) / 100
      contrastRows.push({ mode: mode, pair: pair.label, ratio: rounded, min: pair.min })
      if (ratio < pair.min) {
        var entry = {
          kind: 'contrast',
          message: zhMode + '「' + pair.label + '」对比度 ' + rounded
            + ':1，低于 ' + pair.min + ':1 的要求。',
        }
        if (pair.blocking) blocking.push(entry)
        else warnings.push(entry)
      }
    })
  })

  // 5) 两套 token 集合差异
  //
  // 这条不只是「提醒」：客户端 tokensOfTheme() 在某个 token 只定义一边时，
  // 会用另一边的值把它补成两套（`{light: l, dark: d ?? l}`）。也就是说
  // 「只在浅色写 --dsw-alias-link」的结果是——深色模式直接复用那个浅色蓝，
  // 在深底上大概率不可读。这正是「必须同时定义明暗两套」要防的事，
  // 所以这里按阻断处理，而不是只警告。
  if (lightKeys.length > 0 && darkKeys.length > 0) {
    var onlyLight = lightKeys.filter(function (k) { return darkKeys.indexOf(k) < 0 })
    var onlyDark = darkKeys.filter(function (k) { return lightKeys.indexOf(k) < 0 })
    if (onlyLight.length > 0) {
      var listL = onlyLight.slice(0, 12).join('、')
        + (onlyLight.length > 12 ? ' 等 ' + onlyLight.length + ' 个' : '')
      blocking.push({
        kind: 'asymmetry',
        message: '这些变量只在浅色里定义：' + listL
          + '。导入后深色模式会直接复用浅色的值（不是回落到宿主默认色），在深底上很可能不可读。请给它们补上深色值。',
      })
    }
    if (onlyDark.length > 0) {
      var listD = onlyDark.slice(0, 12).join('、')
        + (onlyDark.length > 12 ? ' 等 ' + onlyDark.length + ' 个' : '')
      blocking.push({
        kind: 'asymmetry',
        message: '这些变量只在深色里定义：' + listD
          + '。导入后浅色模式会直接复用深色的值，在浅底上很可能不可读。请给它们补上浅色值。',
      })
    }
  }

  return {
    ok: blocking.length === 0,
    blocking: blocking,
    warnings: warnings,
    stats: {
      tokens: Object.keys(parsed.light).length + Object.keys(parsed.dark).length,
      light: lightKeys.length,
      dark: darkKeys.length,
      contrast: contrastRows,
    },
  }
}


