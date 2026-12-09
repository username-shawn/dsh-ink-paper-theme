# DSH 主题设计规范

> 面向为 DeepSeek Harness 设计主题的人。
> 读完这份文档，你能判断一个设计能不能做成 DSH 主题、需要提供哪些变量、写出一次通过导入校验的 CSS。

配套模板：[`theme-template.css`](./theme-template.css)。

---

## 零、先明确边界：这份规范管什么

**主题能改的只有三样：颜色、圆角、字体。** 全部通过同一份 CSS 变量文件提交，写进去就随主题生效，没有单独的开关。

DSH 有 194 个可覆盖的变量：155 个颜色 + 6 个圆角 + 33 个字体。**你不需要全部填。**

- **必须填的**：9 个核心颜色变量 × 2 套。少一个无法导入。
- **建议填的**：约 40 个颜色。决定界面「像不像一个完整设计」，不填会露宿主默认色。
- **按需填的**：约 55 个颜色。图表、插画、JSON 树这类专用区，用不到就不用管。
- **圆角与字体**：6 + 33 个，不写就沿用墨与纸的值。

**主题改不了的**：布局、间距、图标、阴影、组件结构。这不是我们保守——DSH 压根没给这些开变量（见第五节）。

模板填了前两档（约 100 个）。这份文档告诉你哪些能留空、留空的后果是什么——**不承诺「填满 155 个才能做出好主题」，也不假装留空没有代价**。

---

## 一、先理解约束：DSH 界面是「变量驱动」的

DSH 没有为每个页面写死颜色。整个界面（对话、侧栏、设置面板、菜单、代码块、输入框……）的所有颜色都从一组 CSS 变量取。

**好消息**：改一个变量，所有用到它的地方一起变。

**坏消息**：这套变量按 DSH 的实际结构设计，不是为某个设计稿定制。你设计稿里叫「surface-raised」的东西，在这里可能对应三个变量（`bg-layer-1`、`card-fill`、`button-elevated-fill`），因为它们在不同层级承担不同职责。

所以主题设计的本质是：**把你的设计语言映射到 DSH 的变量语义上**，不是逐像素还原设计稿。

---

## 二、硬性要求（不满足无法导入）

### 2.1 必须同时提供明暗两套

DSH 的明暗由用户的「外观」设置驱动，可随时切换。只给一套的设计，切到另一模式必然不可读。

```css
/* 浅色 */
:root {
  --dsw-alias-bg-base: #edeae6;
}

/* 深色 */
body[data-ds-dark-theme] {
  --dsw-alias-bg-base: #1c2728;
}
```

深色也可以写进 `[data-theme="dark"]` 或 `@media (prefers-color-scheme: dark)`，导入器都认。

### 2.2 两套必须**对称**

这条比「两套都要有」更容易踩，后果也更隐蔽。

导入时，如果某个变量只在一边定义，**它会被另一边的值顶替**（不是回落到宿主默认色）。也就是说：

```css
:root { --dsw-alias-link: #1a4cb0; }   /* 只在浅色写了 */
body[data-ds-dark-theme] { /* 没写 link */ }
```

结果深色模式会**继续用那个深蓝 `#1a4cb0`**——在深色背景上几乎看不清。而 CSS 里你并没有写错什么，只是漏了一边。

所以导入校验把「两套变量集合不一致」列为**阻断项**，会明确告诉你是哪几个变量只在一侧。

**判断标准**：浅色块里出现的每个变量，深色块里都要有；反之亦然。

### 2.3 九个核心变量必须齐全

两套**各自**都要有这 9 个，这是「能不能画出完整界面」的最低要求：

| 变量 | 用途 | 设计上的意思 |
|---|---|---|
| `--dsw-alias-bg-base` | 页面底 | 主画布。对话区、设置面板背后都是它 |
| `--dsw-alias-bg-layer-1` | 抬高的面 | 卡片、输入框、悬浮按钮 |
| `--dsw-alias-bg-layer-2` | 设置面板底 | 模态面板/对话框的实色底 |
| `--dsw-alias-label-primary` | 主文字 | 正文、标题 |
| `--dsw-alias-label-secondary` | 次级文字 | 说明、标签 |
| `--dsw-alias-border-l1` | 最淡的线 | 分隔线 |
| `--dsw-alias-border-l2` | 常规线 | 行分隔、输入框边 |
| `--dsw-alias-button-primary-fill` | 主按钮底 | 「发送」「保存」这类主操作 |
| `--dsw-alias-label-on-color` | 主按钮上的文字 | 必须与上一行形成对比 |

> 关于 `label-on-color`：它主要用在主按钮的前景上，引用不多，但**少了它主按钮就会出现「自定义底色 + 宿主默认文字色」的错配**，通常直接不可读。所以它列在必填里。多数设计里它等于 `bg-base`，可以直接复用同一个值。

### 2.4 承载内容的表面必须不透明

**最容易毁掉整个主题的一条。**

有些变量是面板、卡片、输入框、菜单的**实色底**。给它们半透明值，背后内容会透出来——设置面板上会看见底下的对话文字。

必须 ≥90% 不透明（这 15 个，校验器逐个检查）：

```
--dsw-alias-bg-base           --dsw-alias-bg-layer-1
--dsw-alias-bg-layer-2        --dsw-alias-bg-layer-3
--dsw-alias-bg-overlay        --dsw-alias-bg-module-platform
--dsw-alias-card-fill         --dsw-alias-button-elevated-fill
--dsw-alias-button-floating-fill
--dsw-specific-menu           --dsw-specific-input-major
--dsw-specific-bubble         --dsw-specific-selector
--dsw-specific-tip            --dsw-alias-markdown-code-block
```

半透明只允许出现在**叠在内容之上**的洗色里：

```
--dsw-alias-interactive-bg-hover        （悬停）
--dsw-alias-interactive-bg-active       （按下）
--dsw-alias-bg-skeleton                 （骨架屏）
--dsw-alias-bg-mask-*                   （遮罩）
--dsw-alias-border-l*                   （边框）
```

**判断标准**：问自己「这个色块下面有没有别的文字？」有就必须不透明。

### 2.5 主文字对比度 ≥ 4.5:1

三个必须达到 4.5:1 的组合（两套各算）：

- 主文字 / 页面底
- 主文字 / 面板底
- 主按钮文字 / 主按钮底

### 2.6 颜色值必须能被解析

支持 `#rgb`、`#rrggbb`、`#rrggbbaa`、`rgb()`、`rgba()` 与少量具名色（`white`、`black`、`transparent`）。

`var()` 引用会跳过（浏览器解析）。`color-mix()`、`oklch()` 这类现代函数能识别为「合法 CSS 值」但**不参与对比度计算**——用了等于放弃该变量的对比度检查，建议至少在核心变量上别用。

---

## 三、软性要求（只警告，仍可导入）

| 检查 | 门槛 | 说明 |
|---|---|---|
| 次级文字 / 页面底 | 4.5:1 | 说明文字的常用层级 |
| 三级文字 / 页面底 | 4.5:1 | 时间戳、辅助信息 |
| 四个信号色 / 页面底 | 4.5:1 | 错误、成功、警告、链接 |
| 焦点环 / 页面底 | 3:1 | 非文字，门槛低一档 |

**关于三级文字的实测经验**：DSH 有 400 处用 `label-tertiary` 压正文，不只是辅助信息。设计稿里三级文字很淡（比如墨色 50%）的话，导入后大量正文会读起来吃力。**建议取主文字的 75–85% 不透明度。**

### 3.1 校验有盲区，别把「通过」当成「处处可读」

对比度只检查 `label-*` 压在 `bg-base` 与 `bg-layer-2` 上。但实际界面里文字还压在：

```
--dsw-alias-card-fill           --dsw-specific-menu
--dsw-alias-markdown-code-block --dsw-specific-bubble
--dsw-alias-bg-layer-1/3        --dsw-specific-input-major
…等 13 种表面
```

**通过了校验 ≠ 所有地方都读得清。** 如果这些表面的颜色与你选的文字色接近，仍可能出现局部不可读。导入后建议实际翻一遍：对话、设置面板、代码块、菜单、悬停卡。

---

## 四、变量语义地图

设计时最需要的部分：**你的设计元素对应哪些变量**。

### 4.1 表面层级

| 变量 | 层级 | 典型元素 | 优先级 |
|---|---|---|---|
| `bg-base` | 最底 | 主画布 | 必须 |
| `bg-layer-1` | 抬高 | 卡片、输入卡、悬浮按钮 | 必须 |
| `bg-layer-2` | 面板 | 设置面板、对话框 | 必须 |
| `bg-layer-3` | 更深 | 嵌套容器、代码块内层 | 建议 |
| `bg-overlay` | 浮层 | 弹出层 | 建议 |
| `bg-module-platform` | 控件底 | 下拉选择器、分段控件 | 建议 |
| `card-fill` | 卡片 | 设置页卡片、插件卡片 | 建议 |
| `specific-menu` | 菜单 | 右键菜单、下拉菜单 | 建议 |
| `specific-input-major` | 输入框 | 主输入框 | 建议 |
| `specific-bubble` | 气泡 | 消息气泡 | 建议 |

**设计建议**：不要给每层都换一个色相。参考「墨与纸」——页面底用纸色，抬高与下沉都用同一色相的极淡洗色（墨 4%、7%、12%）。层级差异靠明度，不靠色相，界面看起来才像「一张纸」而不是「一堆色块」。

### 4.2 文字层级

| 变量 | 用途 | 建议相对主文字的不透明度 | 优先级 |
|---|---|---|---|
| `label-primary` | 正文、标题 | 100% | 必须 |
| `label-secondary` | 说明、标签 | 80–85% | 必须 |
| `label-tertiary` | 辅助信息 | 75–85% | 建议 |
| `label-caption` | 占位符、极弱提示 | 60–70% | 建议 |
| `label-dimmed` | 禁用态 | 30–40% | 建议 |

用 `rgba()` 而不是预先混合成实色，这样文字在任何底色上都保持相对关系。

### 4.3 信号色

| 变量 | 含义 | 优先级 |
|---|---|---|
| `state-error-primary` | 错误、危险操作 | 建议 |
| `state-success-primary` | 成功 | 建议 |
| `state-warn-primary` / `state-warn-label` | 警告 | 建议 |
| `state-business-primary` | 强调、进行中 | 建议 |
| `state-done-primary` | 完成 | 按需 |
| `link` | 链接 | 建议 |
| `state-*-secondary` / `-tertiary` | 同色系更淡的版本 | 按需 |

**设计建议**：信号色在浅色模式要压暗（否则白底上看不清），深色模式要提亮。同一色相取两个明度档，不要换色相——「墨与纸」里错误色是 `#a32b1e`（浅）/ `#ee8e83`（深），同一个红。

### 4.4 圆角与字体（也写在主题里）

这两样**和颜色走同一条通道**——写进你的 CSS，选择该主题就一并生效，没有单独的开关。

**圆角**（6 个变量，两套写同样的值）：

```css
--dsw-radius-xs: 4px;    --dsw-radius-sm: 8px;
--dsw-radius-md: 12px;   --dsw-radius-lg: 16px;
--dsw-radius-xl: 20px;   --dsw-radius-panel: 28px;
```

不写就沿用墨与纸的方角（0/2/4px）。值必须是长度（`0` / `4px` / `0.5rem` / `calc(...)`），写成颜色会被校验拒绝。

**字体**（最常改的三个）：

```css
--dsw-font-family: "Inter", "PingFang SC", sans-serif;
--ds-font-family-code: "JetBrains Mono", monospace;
--dsw-font-s-14: 400 14px / 22px "Inter", sans-serif;
```

不写就沿用随包的 Chivo Mono / Platypi / Noto Sans SC / Noto Serif SC。

> **有两件事写在 CSS 里也做不到**：
> 1. **加载新字体文件**。`@font-face` 是 CSS 规则不是变量，导入通道只接受变量。你只能指定「用哪个字族」——那个字族必须已经在系统里，或是随包的。
> 2. **`corner-shape`**。宿主把所有元素设成 `superellipse(1.5)`（圆角会更「鼓」一点）。插件常驻注入了一条 `corner-shape: round` 把它拉回普通圆角，这条对**所有主题**生效，你不用管、也改不了。

### 4.5 按需填的专用区

以下区块**不填就沿用宿主默认色**。它们通常是中性灰或品牌色，与多数主题勉强能共存，但如果你要做出「浑然一体」的效果，建议一并覆盖：

| 区块 | 变量数 | 什么时候必须填 |
|---|---|---|
| **图表** | 3（`chart-messages` / `chart-system` / `chart-tools`） | 界面里会显示统计图 |
| **插画** | 6（`illustration-background` / `surface` / `backing` / `detail` / `inset` / `shadow`） | 空状态、新手引导会显示插画 |
| **JSON 树** | 7（`json-tree-keyword` / `number` / `property` / `string` / `punctuation` / `icon` / `hover`） | 会查看 JSON 工具结果 |
| **滚动条** | 4（`scrollbar-bg-l1/l2` / `scrollbar-hover-l1/l2`） | 页面内容会溢出滚动 |
| **品牌色** | 4（`brand-primary` / `brand-primary-invert` / `brand-text` / `brand-primary-new-color…`） | 用到品牌强调的位置 |
| **工具条按钮** | 3（`button-tool-bar-fill` / `-fill-invisible` / `-hover`） | 悬浮工具条 |
| **代码块细节** | 4（`markdown-code-segment-selected/unselected`、`markdown-placeholder`、`markdown-tag`） | 代码块有分段/标签 |
| **文件 diff** | 6（`file-diff-added/deleted-bg/gutter/marker`） | 会显示文件改动 |
| **其它状态** | 21（`state-idle-primary` / `switch-thumb` / `menu-group-header-fill` / `label-shimmer` / `label-primary-bluish` / `label-document-preview` / `label-deep-diving` / `label-deep-diving-shimmer` / `trajectory-accent` / `turn-trigger-bg` / `turn-trigger-bg-hover` / `guide-hero` / `file-upload-track` / `sidebar-right-flash` / `sidebar-nav-item-active` / `sidebar-nav-item-active-accent` / `border-l2-darkmode-thin` / `border-inverted` / `border-inverted2` / `hovercard-state-done` / `hovercard-state-error`） | 看你用到哪些功能：深度思考标签、悬停卡状态、反色边框 |

**务实建议**：先只填第一、二档（核心 + 建议），导入看一眼实际效果。**发现哪里颜色不对，再回来补对应区块**——比一开始就填满 155 个高效得多。

---

## 五、设计边界：什么做不到

| 限制 | 说明 |
|---|---|
| **125 处硬编码圆角** | 宿主有 125 处 `border-radius` 写的是字面像素值，不走变量。这些控件保留原圆角 |
| **部分硬编码色** | `shiki.css` 的语法高亮、`onboarding.css` 的部分色值不走 token |
| **`box-shadow` 与 `backdrop-filter`** | 宿主有 40 处字面阴影、5 处字面模糊，无法通过变量改 |
| **图表内部派生色** | `chart-*` 可覆盖，但图表内部还有基于它计算的色 |
| **布局与间距** | 没有 `--spacing-*` 这类变量存在。间距、尺寸全是组件自己的 CSS |
| **图标** | 见下 |
| **不能新增组件** | 这是主题，不是 UI 覆盖插件 |

### 5.1 为什么不管图标

你可能会想：一个完整的设计语言总得管图标。**但主题管不了，也不该管。**

技术上：导入通道 `overrideTokens()` 只接受颜色/长度/字体这类变量，**不接受图标**。（宿主内部另有 `register({ icons })` 能替换产品图标，但那是插件 API，不是 CSS 导入能触达的。）

更实际的原因：**界面上的图标分两类，主题只能碰到其中一类。**

1. **宿主自带图标**（设置齿轮、发送箭头等）—— 理论上可换，但要走插件 API
2. **第三方插件自带的图标**（插件市场、Skills Manager、WorkBuddy 等的品牌标记）—— 完全由各自插件渲染，主题碰不到

所以即便规范了图标风格，结果也只能是「宿主图标变了，插件图标还是原样」，界面反而更割裂。

**结论：如果你的设计依赖定制图标，把它做成独立插件，不要指望主题。** 这份规范也不对图标提任何要求。

**造型语言（卡片形状、阴影风格、间距节奏）同样无法通过主题实现。** 如果设计依赖这些，请在说明里写明「本主题只覆盖配色、圆角与字体」。

---

## 六、导入流程与常见问题

1. **写 CSS** —— 从模板开始，至少填满 9 个核心变量 × 2 套。
2. **导入** —— 设置 › 墨与纸主题 › 导入主题，选文件。
3. **看报告** —— 阻断项必须全部消除；警告项逐条判断。
4. **命名保存** —— 保存后自动切换到新主题。
5. **微调** —— 改 CSS 再导一次（会用新文件覆盖同名主题）。

### 常见报错与修法

| 报告 | 原因 | 修法 |
|---|---|---|
| 「缺少深色（dark）一套」 | 没有 `body[data-ds-dark-theme]` 块 | 补一块深色变量 |
| 「深色缺少 N 个必需变量」 | 深色块里漏了核心 token | 补齐 2.3 节的 9 个 |
| 「这些变量只在浅色里定义…」 | 两套不对称 | 给列出的变量补上深色值 |
| 「X 是承载内容的表面，但透明度只有 N%」 | 面板底给了半透明 | 改成实色 |
| 「X 的值无法识别」 | 拼写错误或用了不支持的函数 | 改成 hex 或 rgb |
| 「对比度 1.2:1，低于 4.5:1」 | 主文字与底色太接近 | 加深/提亮文字，或调整底色 |

### 调试技巧

- 先在浏览器 DevTools 里手动改变量看效果，确认后再写进 CSS 文件。
- 一次只改一个层级，避免「整体都变了但不知道哪一步坏了」。
- 深色模式单独看——很多设计在浅色下成立，深色下信号色会过饱和。

---

## 七、检查清单

**结构**
- [ ] 有 `:root` 块（浅色）
- [ ] 有 `body[data-ds-dark-theme]` 块（深色）
- [ ] 两套**各有** 9 个核心变量
- [ ] 两套的变量集合**完全一致**（没有只在一侧定义的）

**可读性**
- [ ] 主文字 / 页面底 ≥ 4.5:1（两套）
- [ ] 主文字 / 面板底 ≥ 4.5:1（两套）
- [ ] 主按钮文字 / 按钮底 ≥ 4.5:1（两套）
- [ ] 次级与三级文字 ≥ 4.5:1（否则接受警告并有理由）
- [ ] 四个信号色 ≥ 4.5:1

**表面**
- [ ] 15 个承载内容的表面是实色（≥90% 不透明）
- [ ] 半透明只用在悬停、遮罩、边框、骨架
- [ ] 层级差异靠明度而不是色相跳变

**模式**
- [ ] 深色下的信号色单独调过明度（不是浅色值的复制）

**圆角与字体（可选）**
- [ ] 如果写了 `--dsw-radius-*`，两套都写了、值是长度
- [ ] 如果写了 `--dsw-font-*`，两套都写了、字族在系统里或随包

**实测**
- [ ] 导入后翻过：对话、设置面板、代码块、菜单、悬停卡
- [ ] 明暗两套都看过

**说明**
- [ ] 注明设计来源与授权
- [ ] 注明已知限制（如果依赖阴影/布局/造型，说明不覆盖）

---

## 八、最小可用示例

```css
/* 浅色 */
:root {
  --dsw-alias-bg-base: #faf9f7;
  --dsw-alias-bg-layer-1: #f3f1ed;
  --dsw-alias-bg-layer-2: #ece9e3;

  --dsw-alias-label-primary: #1f2933;
  --dsw-alias-label-secondary: rgba(31, 41, 51, 0.82);

  --dsw-alias-border-l1: rgba(31, 41, 51, 0.08);
  --dsw-alias-border-l2: rgba(31, 41, 51, 0.16);

  --dsw-alias-button-primary-fill: #1f2933;
  --dsw-alias-label-on-color: #faf9f7;
}

/* 深色 */
body[data-ds-dark-theme] {
  --dsw-alias-bg-base: #16181c;
  --dsw-alias-bg-layer-1: #1e2126;
  --dsw-alias-bg-layer-2: #262a30;

  --dsw-alias-label-primary: #eceef1;
  --dsw-alias-label-secondary: rgba(236, 238, 241, 0.82);

  --dsw-alias-border-l1: rgba(236, 238, 241, 0.08);
  --dsw-alias-border-l2: rgba(236, 238, 241, 0.16);

  --dsw-alias-button-primary-fill: #eceef1;
  --dsw-alias-label-on-color: #16181c;
}
```

这份能通过全部阻断项。效果是「基础配色干净，细节处用 DSH 默认值」——能用，但不算完成度高的主题。要继续推进，按 4.1–4.4 逐层补。

---

## 九、从设计稿到可导入主题的最短路径

手上有一份设计稿或现成 token 文件时：

1. 找出**背景色**（通常 3–4 个层级）→ `bg-base` / `layer-1` / `layer-2` / `layer-3`
2. 找出**文字色**（通常 3–4 档）→ `label-primary` / `secondary` / `tertiary`
3. 找出**分割线色** → `border-l1` / `border-l2`
4. 找出**主色/品牌色** → `button-primary-fill` + `label-on-color`
5. 找出**语义色**（红/绿/黄/蓝）→ `state-*` / `link`
6. 深色版按同样顺序映射，**信号色单独调明度**
7. 逐条检查两套是否对称
8. 导入 → 看报告 → 修阻断项 → 看实际效果
9. 发现哪块颜色不对，回 4.5 节补对应区块

**通常映射前 5 类、约 20 个变量就能通过校验。** 剩下的是打磨。

---
