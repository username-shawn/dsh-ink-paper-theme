# dsh-ink-paper-theme

墨与纸主题（Ink and paper）——把 DeepSeek Harness 的界面换成「纸」与「墨」两套配色，连同方角与随包分发的开源字体。它同时是一个**主题管理器**：可以导入外部的 CSS 变量主题，校验通过后保存、命名、切换。

设计参考：SANROK Studio 的「深色模式与浅色模式的替代方案 → 墨水与纸张」。

## 安装

```bash
git clone <本仓库地址> dsh-ink-paper-theme
cd dsh-ink-paper-theme
pnpm install --prod
dsh plugin add "$PWD"
```

也可以在桌面端「插件 › 添加插件」里选择本目录。

**本地目录安装后必须在包目录里执行一次 `pnpm install --prod`**：宿主把包软链进 profile，Node 从包的真实路径向上找依赖，`@deepseek-ai/schemastery` 不在它的查找链上。

安装后插件自动插入 profile 的启动图；关闭插件即恢复默认配色、圆角与字体。

## 一次注入，三样东西

主题能改的只有颜色、圆角、字体。这三样**全部通过同一条 token 通道提交**（`ctx.theme.overrideTokens`），写进主题 CSS 就随主题生效，没有单独的开关。

| 内容 | 变量数 | 说明 |
|---|---|---|
| 颜色 | 155 | 132 个 `--dsw-alias-*` + 22 个 `--dsw-specific-*`（其中 9 个是 macOS 玻璃 token）+ 1 个焦点环 |
| 圆角 | 6 | `--dsw-radius-*`，压到 0 / 2 / 4px |
| 字体 | 33 | 字族、字重、字号行高；指向随包的 Chivo Mono / Platypi / Noto |

**两样必须用样式表（不是变量）**：`@font-face`（加载字体文件）与 `corner-shape: round`（把宿主那个 `superellipse(1.5)` 拉回普通圆角）。这两条常驻注入，对所有主题生效。

设置左侧导航里有独立的「墨与纸主题」一页（order 30，排在「技能」之后）。页内从上到下：主题选择（内置墨与纸 + 已导入的主题）、导入主题、主题设计规范（页内展开，附模板下载）、已导入主题列表（重命名/删除）。配色、方角、字体都随所选主题生效，页面上没有这三项的单独开关。

- 浅色与深色**跟随宿主内置的「外观」设置**，插件不持有明暗状态；会话标题栏右上角的图标按钮可在「跟随系统 / 浅色 / 深色」之间循环。
- 配色、圆角、字体通过官方 `ctx.theme.overrideTokens()` 写入，宿主把结果作为行内 CSS 变量写到 `body` 上，插件不碰任何宿主选择器。
- 当前主题存放在插件自己的 Config（volatile 字段）里，写入走宿主设置服务，重启与换浏览器后保留。
- **承载内容的表面一律不透明**：面板、卡片、输入框、菜单、浮层的底色都是实色纸/墨，只有悬停、选中、骨架这类真正叠在内容之上的洗色才带透明度。半透明的底色会把背后的对话内容透出来。
- **macOS 侧栏与右侧栏一致**：宿主在 macOS 上把左栏画成「40% 不透明的 tint + 上下两层蓝紫 wash」的毛玻璃，本主题把 tint 压成不透明纸色、两层 wash 全部透明，左栏因此是同一张纸，不再半透明发蓝。

## 导入 CSS 主题

### 文件格式

一份 CSS 变量文件。**必须同时定义明暗两套**——`selectors` 决定归属：

```css
/* 浅色：:root、html 或 body 上的 --dsw-* 变量 */
:root {
  --dsw-alias-bg-base: #edeae6;
  --dsw-alias-label-primary: #293b3c;
  /* … */
}

/* 深色：带 data-ds-dark-theme 的块 */
body[data-ds-dark-theme] {
  --dsw-alias-bg-base: #1c2728;
  --dsw-alias-label-primary: #edeae6;
  /* … */
}
```

也认 `[data-theme="dark"]` 与 `@media (prefers-color-scheme: dark)` 里的块作为深色。

### 校验规则

导入时按三级判定，**阻断项不通过就无法保存**：

| 级别 | 规则 | 为什么 |
|---|---|---|
| 阻断 | 明暗两套都要有 | 少一套，切到另一模式必然不可读 |
| 阻断 | 9 个核心 token 齐全（两套各查）：`bg-base`、`bg-layer-1/2`、`label-primary/secondary`、`border-l1/l2`、`button-primary-fill`、`label-on-color` | 缺了它们画不出完整界面 |
| 阻断 | 两套 token 集合必须一致（某变量只在一侧定义就拒绝） | 单边定义的值会被另一套直接复用，深色下可能不可读 |
| 阻断 | 颜色值可识别（hex / rgb / rgba / 少量具名色） | 解析不了就无法应用 |
| 阻断 | 主文字 / 页面底 ≥ 4.5:1、主文字 / 面板底 ≥ 4.5:1、主按钮文字 / 按钮底 ≥ 4.5:1（两套各算） | 可读性底线 |
| 阻断 | 承载内容的表面 alpha ≥ 90% | 半透明面板会透出背后的对话内容 |
| 警告 | 次级/三级文字、四个信号色、链接色 < 4.5:1；焦点环 < 3:1 | 不同设计有取舍，允许但明确提示 |

校验通过后可以直接看到每一条对比度的实测值。完整规则见 [主题设计规范](docs/THEME-SPEC.md)。

### 存储与切换

- 导入的主题存成 `$DSH_HOME/profiles/<profile>/themes/<id>.json`，一个主题一个文件，可以直接备份、拷贝、用文本编辑器改。
- 文件里同时保留原始 CSS（`source` 字段），方便回头对照与再导出。
- 主题可以重命名、删除；删除当前正在用的主题会自动退回内置墨与纸。
- 最多保存 60 个主题，单个文件上限 512 KB。
- 主题 id 只允许小写字母、数字与连字符，杜绝路径穿越。

### 实现要点

浏览器半侧是**静态包**：`client.js` 由宿主直接下发，模块表里只有 react 等固定条目，拿不到包内其它文件。所以校验器 `lib/theme-schema.js` 由 Host 通过 `/dsh-ink-paper/module/theme-schema.js` 以 ES 模块下发，浏览器用动态 `import()` 加载——Node 侧单元测试与浏览器运行时共用同一份规则，不会走岔。

## 示例主题：Claude

[`docs/claude-theme.css`](docs/claude-theme.css) 是从 Typora 的 Claude 浅色/深色主题移植的完整示例：两套各 194 个 token，可直接通过导入校验，导入后即出现在主题列表里。它也是「一个变量都不留空」的参考实现；常规主题从 [`docs/theme-template.css`](docs/theme-template.css) 起步更省事。

## 与参考设计的差异（有意为之）

参考设计里有两处「故意低于 WCAG AA」的值，本主题换成了通过 AA 的替代值：

| 位置 | 参考值 | 本主题 | 原因 |
|---|---|---|---|
| 三级文字 | 墨 50%（2.49:1） | 墨 84% / 纸 76% | 参考注明「绝不用于需要读才能行动的词」，但宿主多处用它压正文 |
| 焦点环 | `#706ce0`（2.97:1） | `#655fd6` / `#a9a6f4` | 非文字对比度需 ≥3:1 |

页面底色取参考截图实测的 `#edeae5`（paper-100，四舍五入为 `#edeae6`）；参考 token 文件里 `--surface-base` 写的是 paper-300，但截图实测的画布是 paper-100，本主题以截图为准。

## 配色表（节选）

| Token | 角色 | 纸（浅） | 墨（深） |
|---|---|---|---|
| `--dsw-alias-bg-base` | 页面底 | `#edeae6` | `#1c2728` |
| `--dsw-alias-bg-layer-1` | 抬高的面 | `#edeae6` | `#253131` |
| `--dsw-alias-bg-layer-2` | 设置面板、卡片底 | `#e5e2dd` | `#2b3738` |
| `--dsw-specific-sidebar-tint` | macOS 左栏底 | `#edeae6` | `#1c2728` |
| `--dsw-alias-label-primary` | 主文字 | `#293b3c` | `#edeae6` |
| `--dsw-alias-label-secondary` | 次级文字 | `rgba(41, 59, 60, 0.84)` | `rgba(237, 234, 230, 0.82)` |
| `--dsw-alias-label-tertiary` | 三级文字 | `rgba(41, 59, 60, 0.84)` | `rgba(237, 234, 230, 0.76)` |
| `--dsw-alias-label-caption` | 占位/说明 | `rgba(41, 59, 60, 0.7)` | `rgba(237, 234, 230, 0.62)` |
| `--dsw-alias-state-business-primary` | 强调紫 | `#504d9f` | `#a3a1eb` |
| `--dsw-alias-state-error-primary` | 错误 | `#a32b1e` | `#ee8e83` |
| `--dsw-alias-state-success-primary` | 成功 | `#206427` | `#7fb485` |
| `--dsw-alias-state-warn-primary` | 警告 | `#784f08` | `#e1991d` |
| `--dsw-alias-link` | 链接 | `#1c4fbe` | `#8ba9e9` |
| `--dsw-alias-button-primary-fill` | 主按钮底 | `#293b3c` | `#edeae6` |
| `--dsw-focus-ring-color` | 焦点环 | `#655fd6` | `#a9a6f4` |

完整 155 个颜色 token 见 `client.js` 的 `palette()`。

## 对比度（实算）

文字 token 压在**该模式下所有表面**（各层背景、悬停/选中洗色、卡片、代码块、侧栏等）上的最差值：

| Token | 角色 | 纸模式最差 | 墨模式最差 |
|---|---|---|---|
| `--dsw-alias-label-primary` | 主文字 | 7.47:1 | 9.00:1 |
| `--dsw-alias-label-secondary` | 次级文字 | 5.15:1 | 6.66:1 |
| `--dsw-alias-label-tertiary` | 三级文字 | 5.15:1 | 5.98:1 |
| `--dsw-alias-label-caption` | 占位与说明（按 3:1） | 3.72:1 | 4.57:1 |
| `--dsw-alias-link` | 链接 | 4.58:1 | 4.60:1 |
| `--dsw-alias-state-error-primary` | 错误 | 4.57:1 | 4.54:1 |
| `--dsw-alias-state-success-primary` | 成功 | 4.58:1 | 4.51:1 |
| `--dsw-alias-state-warn-primary` | 警告 | 4.57:1 | 4.51:1 |
| `--dsw-alias-state-business-primary` | 强调紫 | 4.59:1 | 4.55:1 |

反白表面上的专用前景：

| 前景 | 背景 | 纸模式 | 墨模式 |
|---|---|---|---|
| `--dsw-alias-label-on-color`（主按钮文字） | `--dsw-alias-button-primary-fill` | 9.81:1 | 12.78:1 |
| `--dsw-alias-tooltip-label` | `--dsw-alias-tooltip-bg` | 9.81:1 | 12.78:1 |
| `--dsw-alias-toast-label` | `--dsw-alias-toast-bg` | 9.81:1 | 12.78:1 |
| `--dsw-alias-hovercard-label-tertiary` | `--dsw-alias-hovercard-bg` | 4.87:1 | 4.55:1 |

焦点环（非文字，门槛 3:1）：纸模式最差 3.21:1，墨模式最差 4.86:1。

## 字体与授权

| 文件 | 字体 | 用途 | 授权 |
|---|---|---|---|
| `lib/fonts/chivo-mono.woff2` | Chivo Mono（可变字重 100–900） | 正文、界面、代码 | SIL OFL 1.1 |
| `lib/fonts/chivo-mono-italic.woff2` | Chivo Mono Italic（同上字重） | 斜体正文 | SIL OFL 1.1 |
| `lib/fonts/platypi.woff2` | Platypi（可变字重 300–800） | 标题与大字号 | SIL OFL 1.1 |
| `lib/fonts/platypi-italic.woff2` | Platypi Italic（同上字重） | 斜体标题 | SIL OFL 1.1 |
| `lib/fonts/noto-sans-sc.woff2` | Noto Sans SC（GB2312 + Big5 一级子集，wght 300–700） | 中文正文 | SIL OFL 1.1 |
| `lib/fonts/noto-serif-sc.woff2` | Noto Serif SC（同上子集） | 中文标题 | SIL OFL 1.1 |

每份授权全文放在 `lib/fonts/` 里对应文件旁边。字体由 Host 半侧注册的 `/dsh-ink-paper/fonts/<文件>` 路由提供，只读本包目录内的六个白名单文件。中文没有斜体字形，斜体中文由浏览器合成。

## 项目结构

```
dsh-ink-paper-theme/
├── index.js                 # Host 半侧：字体/文档/模块/主题存储路由 + Config
├── client.js                # 浏览器半侧：主题注入、设置页、明暗切换
├── cordis.patch.yml         # 安装时插入 profile 启动图
├── package.json             # 包元信息、导出、DSH 声明
├── icon.svg                 # 插件图标
├── locale/                  # 中英词条（meta 描述）
├── lib/
│   ├── theme-schema.js      # 主题 CSS 解析与校验（Node/浏览器共用）
│   └── fonts/               # 六份字体 + 四份 OFL 授权文本
├── docs/
│   ├── THEME-SPEC.md        # 主题设计规范
│   ├── theme-template.css   # 起步模板
│   └── claude-theme.css     # 完整示例主题
├── README.md
└── LICENSE                  # MIT；字体另行授权
```

## 已知限制

- **中文子集**：只含 GB2312 与 Big5 一级汉字（约 7600 字）加常用标点与假名；子集外的汉字回落到系统字体。
- **硬编码圆角**：宿主有 125 处 `border-radius` 写的是字面像素值（未走 `--dsw-radius-*`），方角层不改它们，这些控件仍保留圆角。
- **圆角只改形状不改布局**：6 个圆角变量不改变任何尺寸与间距。
- **字体覆盖「字体」设置**：正文与代码字族由主题指定，宿主「设置 › 字体」里的自定义字族不再生效。想要自定义字体，就在主题 CSS 里写 `--dsw-font-*`。
- **Host 半侧的改动需要重启**：浏览器半侧（`client.js`）的改动由宿主 HMR 自动替换；`index.js`（字体路由与 Config）改动后需要重启 DSH 才生效。
- **词条只提供中英两套**：宿主支持 ja/es/fr/de/ru/pt，这些语言下本插件的界面文字回落到英文。
- **与其它主题插件互斥**：本插件与其它通过 `overrideTokens` 覆盖同一批 token 的主题插件会互相叠层（后注册的层在上），请只开一个。
- **未做的第三层**：参考设计在墨色模式里把主区换成一块「纸」（见参考图下半部分的中央纸块）。按确认的范围，这一层留到 v2，V1.0 不含。

## 许可

MIT（见 [LICENSE](LICENSE)）。随包字体采用 SIL Open Font License 1.1，授权全文见 `lib/fonts/`。
