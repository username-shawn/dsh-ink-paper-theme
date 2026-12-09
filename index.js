/**
 * dsh-ink-paper-theme —— Host 半侧（Node）。
 *
 * 这一侧只做三件事：
 *   1. 把随包字体通过一条前缀路由交给浏览器（/dsh-ink-paper/fonts/<文件>）；
 *   2. 把导入的主题存成磁盘上的 JSON（$DSH_HOME/profiles/<profile>/themes/<id>.json），
 *      并提供增删查的 HTTP 路由，让浏览器半侧与设置页使用；
 *   3. 把「当前主题」存进插件自己的 Config（volatile 字段）；配色、圆角、
 *      字体都随主题走同一条 token 通道，没有单独的开关。
 *
 * 为什么主题文件落在磁盘而不是塞进 settings.yaml：
 *   · 一个主题是 155 个 token × 2 套，几十 KB；settings.yaml 是 YAML 文档，
 *     塞进去会让人工编辑变得困难。
 *   · 落在 themes/ 目录里，用户可以直接备份、拷贝给别人、用文本编辑器改。
 *
 * 字体不走 dsh-client-modules 的 /plugins/<包>/assets/ 路由：那条路由只服务
 * .svg/.png/.webp/.jpg/.jpeg，且要求打包器把资源改写进 ./assets/* 导出。
 * 纯 JS 插件拿不到那套构建步骤，所以直接注册一条 Web 路由读包内文件。
 */

import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import z from '@deepseek-ai/schemastery'

const PACKAGE_DIR = dirname(fileURLToPath(import.meta.url))
const FONT_DIR = join(PACKAGE_DIR, 'lib', 'fonts')

/** 路由前缀（不带尾斜杠）：前缀路由只匹配它本身与 `前缀/…`。 */
export const FONT_ROUTE_PREFIX = '/dsh-ink-paper/fonts'

/** 主题文件的读取/写入路由。 */
export const THEME_ROUTE_PREFIX = '/dsh-ink-paper/themes'

/**
 * 校验模块的路由。
 *
 * 浏览器半侧是「静态包」：它的 client.js 由宿主直接下发，模块表里只有
 * react 等固定几个条目，拿不到包内其它文件。所以校验器（lib/theme-schema.js）
 * 必须由这条路由以 ES 模块的形式交给浏览器，让它用动态 import() 加载——
 * 这样 Node 侧的单元测试与浏览器侧运行时共用同一份规则，不会走岔。
 */
export const MODULE_ROUTE_PREFIX = '/dsh-ink-paper/module'

/** 允许通过模块路由读取的文件（白名单）。 */
const MODULES = Object.freeze({
  'theme-schema.js': 'text/javascript; charset=utf-8',
})

/**
 * 文档路由：主题设计规范与模板直接下载。
 * 放在插件自己的路由下，用户不必去翻包目录。
 */
export const DOC_ROUTE_PREFIX = '/dsh-ink-paper/docs'

/** 允许通过文档路由读取的文件（白名单）。 */
const DOCS = Object.freeze({
  'THEME-SPEC.md': 'text/markdown; charset=utf-8',
  'theme-template.css': 'text/css; charset=utf-8',
  // 示例主题：从 Typora 的 Claude 主题移植，可直接导入
  'claude-theme.css': 'text/css; charset=utf-8',
})

/** 允许通过路由读取的字体文件（白名单，避免任何路径穿越）。 */
const FONTS = Object.freeze({
  'chivo-mono.woff2': 'font/woff2',
  'chivo-mono-italic.woff2': 'font/woff2',
  'platypi.woff2': 'font/woff2',
  'platypi-italic.woff2': 'font/woff2',
  'noto-sans-sc.woff2': 'font/woff2',
  'noto-serif-sc.woff2': 'font/woff2',
})

/** 单个主题文件的大小上限（字节）。155 个 token × 2 套远小于这个值。 */
const MAX_THEME_BYTES = 512 * 1024

/** 最多保存多少个导入的主题，避免误操作塞满磁盘。 */
const MAX_THEMES = 60

/** 主题 id 允许的字符：只允许 ASCII 字母数字与连字符，杜绝路径穿越。 */
const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,62}$/

/**
 * 插件配置。volatile：改值后宿主原地更新引用，不重启插件，
 * 因此设置页里切换主题立即生效。
 *
 * 配色、圆角、字体三样都随「当前主题」走同一条 token 通道，没有单独的
 * 开关 —— 选择主题就把这三样一起定下来。
 */
export const Config = z.object({
  activeTheme: z.string().default('ink-paper').volatile().description('Id of the active theme: "ink-paper" for the built-in palette, or an imported theme id.'),
})

/** 一次读取请求的 JSON 响应。 */
function sendJson(response, status, value) {
  const body = JSON.stringify(value)
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': String(Buffer.byteLength(body)),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  response.end(body)
}

/** 读取请求体（带上限）。 */
async function readBody(request) {
  const chunks = []
  let total = 0
  for await (const chunk of request) {
    total += chunk.length
    if (total > MAX_THEME_BYTES) throw new Error('too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}

/**
 * 造一个「只读静态文件」路由处理器：鉴权 → 方法 → 白名单 → 读文件。
 *
 * 字体、校验模块、文档三条路由的流程完全一致，只有白名单与目录不同。
 * 抽出来避免三份重复代码各自漂移（比如某天只给其中一条加了鉴权）。
 *
 * @param {object} connection - `ctx.connection`。
 * @param {string} prefix - 路由前缀（不带尾斜杠）。
 * @param {string} baseDir - 文件所在目录的绝对路径。
 * @param {Record<string, string>} allow - 文件名 → content-type 的白名单。
 * @param {string} cacheControl - 缓存策略。
 * @returns {(request: import('node:http').IncomingMessage, response: import('node:http').ServerResponse) => Promise<void>}
 */
function staticFileHandler(connection, prefix, baseDir, allow, cacheControl) {
  return async (request, response) => {
    const rejection = connection.requestRejection(request)
    if (rejection !== undefined) {
      response.statusCode = rejection
      response.end()
      return
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { allow: 'GET, HEAD' })
      response.end()
      return
    }
    const pathname = new URL(String(request.url), 'http://localhost').pathname
    const raw = pathname.slice(prefix.length).replace(/^\//, '')
    let name = raw
    try { name = decodeURIComponent(raw) } catch { /* 下面按白名单拒绝 */ }
    const type = Object.hasOwn(allow, name) ? allow[name] : undefined
    if (type === undefined || name.includes('/') || name.includes('\\')) {
      response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
      response.end('Not found')
      return
    }
    let body
    try {
      body = await readFile(join(baseDir, name))
    } catch {
      response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
      response.end('Not found')
      return
    }
    response.writeHead(200, {
      'content-type': type,
      'content-length': String(body.byteLength),
      'cache-control': cacheControl,
      'x-content-type-options': 'nosniff',
    })
    response.end(request.method === 'HEAD' ? undefined : body)
  }
}

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 */
export function apply(ctx) {
  // 设置页由浏览器半侧自己画，这里只是声明「不要自动生成页面」。
  ctx.inject(['settings'], (child) => {
    child.effect(() => child.settings.configure({ auto: false }, ctx.fiber), 'ink-paper: settings page policy')
  })

  // 字体路由。桌面端把 dsh-app://app 下除内置静态资源以外的路径全部带 Cookie
  // 转发给 Host；浏览器直接访问时同样需要通过会话认证（connection.requestRejection）。
  ctx.inject(['webServer', 'connection'], (child) => {
    child.effect(() => child.webServer.register({
      kind: 'prefix',
      path: FONT_ROUTE_PREFIX,
      handler: async (request, response) => {
        const rejection = child.connection.requestRejection(request)
        if (rejection !== undefined) {
          response.statusCode = rejection
          response.end()
          return
        }
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          response.writeHead(405, { allow: 'GET, HEAD' })
          response.end()
          return
        }
        const pathname = new URL(String(request.url), 'http://localhost').pathname
        const raw = pathname.slice(FONT_ROUTE_PREFIX.length).replace(/^\//, '')
        let name = raw
        try { name = decodeURIComponent(raw) } catch { /* 保留原值，下面按白名单拒绝 */ }
        const type = Object.hasOwn(FONTS, name) ? FONTS[name] : undefined
        if (type === undefined || name.includes('/') || name.includes('\\')) {
          response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
          response.end('Not found')
          return
        }
        let body
        try {
          body = await readFile(join(FONT_DIR, name))
        } catch {
          response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
          response.end('Not found')
          return
        }
        response.writeHead(200, {
          'content-type': type,
          'content-length': String(body.byteLength),
          // 文件名固定、内容随版本变化：让浏览器每次启动重新校验，命中则直接用。
          'cache-control': 'no-cache',
          'x-content-type-options': 'nosniff',
        })
        response.end(request.method === 'HEAD' ? undefined : body)
      },
    }), 'ink-paper: font route')
  })

  // 校验模块路由：把 lib/theme-schema.js 以 ES 模块交给浏览器动态 import。
  ctx.inject(['webServer', 'connection'], (child) => {
    child.effect(() => child.webServer.register({
      kind: 'prefix',
      path: MODULE_ROUTE_PREFIX,
      handler: async (request, response) => {
        const rejection = child.connection.requestRejection(request)
        if (rejection !== undefined) {
          response.statusCode = rejection
          response.end()
          return
        }
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          response.writeHead(405, { allow: 'GET, HEAD' })
          response.end()
          return
        }
        const pathname = new URL(String(request.url), 'http://localhost').pathname
        const raw = pathname.slice(MODULE_ROUTE_PREFIX.length).replace(/^\//, '')
        let name = raw
        try { name = decodeURIComponent(raw) } catch { /* 下面按白名单拒绝 */ }
        const type = Object.hasOwn(MODULES, name) ? MODULES[name] : undefined
        if (type === undefined || name.includes('/') || name.includes('\\')) {
          response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
          response.end('Not found')
          return
        }
        let body
        try {
          body = await readFile(join(PACKAGE_DIR, 'lib', name))
        } catch {
          response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
          response.end('Not found')
          return
        }
        response.writeHead(200, {
          'content-type': type,
          'content-length': String(body.byteLength),
          'cache-control': 'no-cache',
          'x-content-type-options': 'nosniff',
        })
        response.end(request.method === 'HEAD' ? undefined : body)
      },
    }), 'ink-paper: schema module route')
  })

  // 文档路由：主题设计规范与模板，供设置页直接链接下载。
  ctx.inject(['webServer', 'connection'], (child) => {
    child.effect(() => child.webServer.register({
      kind: 'prefix',
      path: DOC_ROUTE_PREFIX,
      handler: staticFileHandler(child.connection, DOC_ROUTE_PREFIX, join(PACKAGE_DIR, 'docs'), DOCS, 'no-cache'),
    }), 'ink-paper: docs route')
  })

  // 主题存储路由：GET 列出全部、POST 新建、PATCH 改名、DELETE 删除。
  //
  // 注意：profileContext 只在 `declare module` 里做了类型合并，
  // 它不在 ctx.inject 的服务清单里 —— 把它写进 inject 数组会让整个回调
  // 永不执行，路由不注册，浏览器请求得到 404。所以这里只 inject 真正的服务，
  // profileContext 用 ctx.get 取（它是 boot 时 hostCtx.provide 挂上的）。
  ctx.inject(['webServer', 'connection'], (child) => {
    const profileContext = ctx.get('profileContext')
    const profileDir = profileContext !== undefined && typeof profileContext.dir === 'string'
      ? profileContext.dir
      : join(process.env.DSH_HOME ?? join(process.env.HOME ?? '.', '.dsh'), 'profiles', process.env.DSH_PROFILE ?? 'desktop')
    const dir = join(profileDir, 'themes')

    /** 读一个主题文件；不存在返回 undefined。 */
    const readTheme = async (id) => {
      try {
        const raw = await readFile(join(dir, id + '.json'), 'utf8')
        return JSON.parse(raw)
      } catch {
        return undefined
      }
    }

    /** 列出目录下全部主题（按文件名排序，跳过坏文件）。 */
    const listThemes = async () => {
      let names
      try {
        names = await readdir(dir)
      } catch {
        return []
      }
      const out = []
      for (const name of names) {
        if (!name.endsWith('.json')) continue
        const id = name.slice(0, -'.json'.length)
        if (!ID_PATTERN.test(id)) continue
        const theme = await readTheme(id)
        if (theme === undefined) continue
        out.push(theme)
      }
      out.sort((a, b) => String(a.id).localeCompare(String(b.id)))
      return out
    }

    /** 写一个主题文件（先建目录）。 */
    const writeTheme = async (theme) => {
      await mkdir(dir, { recursive: true })
      await writeFile(join(dir, theme.id + '.json'), JSON.stringify(theme, null, 2), 'utf8')
    }

    child.effect(() => child.webServer.register({
      kind: 'prefix',
      path: THEME_ROUTE_PREFIX,
      handler: async (request, response) => {
        const rejection = child.connection.requestRejection(request)
        if (rejection !== undefined) {
          response.statusCode = rejection
          response.end()
          return
        }
        const pathname = new URL(String(request.url), 'http://localhost').pathname
        const rawId = pathname.slice(THEME_ROUTE_PREFIX.length).replace(/^\//, '')
        let id = rawId
        try { id = decodeURIComponent(rawId) } catch { /* 下面按格式拒绝 */ }

        try {
          // 列表
          if (id === '') {
            if (request.method !== 'GET') {
              response.writeHead(405, { allow: 'GET' })
              response.end()
              return
            }
            sendJson(response, 200, { themes: await listThemes() })
            return
          }

          if (!ID_PATTERN.test(id)) {
            sendJson(response, 400, { error: 'invalid-id', message: `主题 id 只允许小写字母、数字与连字符：${id}` })
            return
          }

          // 新建或整体替换
          if (request.method === 'POST') {
            const body = await readBody(request)
            let submission
            try {
              submission = JSON.parse(body)
            } catch {
              sendJson(response, 400, { error: 'bad-json', message: '请求体不是合法 JSON。' })
              return
            }
            if (submission === null || typeof submission !== 'object') {
              sendJson(response, 400, { error: 'bad-theme', message: '请求体必须是一个对象。' })
              return
            }
            const existing = await listThemes()
            const isUpdate = existing.some((t) => t.id === id)
            if (!isUpdate && existing.length >= MAX_THEMES) {
              sendJson(response, 409, { error: 'too-many', message: `最多保存 ${MAX_THEMES} 个主题，请先删除一些。` })
              return
            }
            const theme = {
              id,
              name: typeof submission.name === 'string' && submission.name.trim() !== ''
                ? submission.name.trim().slice(0, 80)
                : id,
              createdAt: isUpdate
                ? (existing.find((t) => t.id === id)?.createdAt ?? new Date().toISOString())
                : new Date().toISOString(),
              updatedAt: new Date().toISOString(),
              // 归一化后的 { light: { token: value }, dark: { … } }
              light: submission.light ?? {},
              dark: submission.dark ?? {},
              // 导入时那份原始 CSS（便于用户回头对照与再导出）
              source: typeof submission.source === 'string' ? submission.source : '',
            }
            await writeTheme(theme)
            sendJson(response, 200, { theme })
            return
          }

          // 改名
          if (request.method === 'PATCH') {
            const current = await readTheme(id)
            if (current === undefined) {
              sendJson(response, 404, { error: 'not-found', message: `没有这个主题：${id}` })
              return
            }
            const body = await readBody(request)
            let patch
            try { patch = JSON.parse(body) } catch {
              sendJson(response, 400, { error: 'bad-json', message: '请求体不是合法 JSON。' })
              return
            }
            if (patch !== null && typeof patch.name === 'string' && patch.name.trim() !== '') {
              current.name = patch.name.trim().slice(0, 80)
              current.updatedAt = new Date().toISOString()
              await writeTheme(current)
            }
            sendJson(response, 200, { theme: current })
            return
          }

          // 删除
          if (request.method === 'DELETE') {
            const current = await readTheme(id)
            if (current === undefined) {
              sendJson(response, 404, { error: 'not-found', message: `没有这个主题：${id}` })
              return
            }
            await rm(join(dir, id + '.json'), { force: true })
            sendJson(response, 200, { removed: id })
            return
          }

          // 单个读取
          if (request.method === 'GET') {
            const theme = await readTheme(id)
            if (theme === undefined) {
              sendJson(response, 404, { error: 'not-found', message: `没有这个主题：${id}` })
              return
            }
            sendJson(response, 200, { theme })
            return
          }

          response.writeHead(405, { allow: 'GET, POST, PATCH, DELETE' })
          response.end()
        } catch (error) {
          if (error instanceof Error && error.message === 'too large') {
            sendJson(response, 413, { error: 'too-large', message: `主题文件超过 ${Math.round(MAX_THEME_BYTES / 1024)} KB。` })
            return
          }
          sendJson(response, 500, { error: 'internal', message: String(error) })
        }
      },
    }), 'ink-paper: theme store route')
  })
}

export const name = 'ink-paper-theme'
