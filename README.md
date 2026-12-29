# lky-tech-wallpaper-switcher

DeepSeek Harness（DSH）桌面客户端的窗口背景插件。安装后，左侧栏「插件」下方会出现 **「桌面背景」** 入口，可以在客户端内添加本地图片或网络图片作为 DSH 窗口的背景，并随时切换、删除、恢复默认或开启自动轮换。

> 插件修改的是 **DeepSeek Harness 窗口内** 的背景；不会修改操作系统的桌面壁纸，也不会改动 DSH 源码或主题文件。

## 功能

- **壁纸来源**
  - 本地图片：支持 JPG / JPEG / PNG / WebP，可一次多选，也可直接拖拽到面板。
  - 网络图片：粘贴 `http://` 或 `https://` 地址即可，图片由客户端直接从网络加载，**不下载、不缓存**。
- **即时切换**：点击壁纸卡片立即生效，无需重启客户端。
- **壁纸管理**：添加、点击切换、删除单张、一键「恢复默认」。
- **自动轮换**：默认关闭；开启后可选 1 分钟、5 分钟、10 分钟、30 分钟、1 小时（默认 10 分钟）。少于 2 张壁纸时不会轮换。
- **持久化**：当前壁纸、壁纸列表、自动轮换开关和间隔保存在本机，重启后自动恢复并在打开客户端时立即应用。
- **出错不扩散**：网络图片加载失败时，该壁纸卡片显示「加载失败」占位，同时提示当前背景加载失败并恢复原生外观；其他壁纸仍可正常切换。
- **可读性**：窗口背景上叠加了半透明磨砂与明暗遮罩，侧栏、卡片、对话框在浅色/深色主题下都保持可读。
- **可卸载**：禁用或卸载插件后，壁纸层、注入样式和所有界面改动都会被移除，DSH 恢复原生外观。

## 安装

在终端中执行（使用 DSH 桌面客户端自带的 CLI）：

```sh
"/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh" plugin --profile desktop add /绝对路径/lky-tech-wallpaper-switcher
```

这条命令会：

1. 在 `~/.dsh/profiles/desktop/package.json` 中把本目录登记为本地链接依赖；
2. 把 `lky-tech-wallpaper-switcher` 追加到该 profile 的 `dsh.profile.bundles` 列表。

安装完成后，**完全退出并重新打开** DeepSeek Harness 桌面客户端。左侧栏「插件」下方出现「桌面背景」即表示安装成功。

> 如果移动了插件目录，请重新执行 `remove`（见下文）再 `add` 新路径。

### 卸载

```sh
"/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh" plugin --profile desktop remove lky-tech-wallpaper-switcher
```

重启客户端后即可恢复原生外观。壁纸数据仍保留在 `~/.dsh/wallpaper-switcher/`，确认不再需要后可手动删除该目录。

## 使用

打开左侧栏 **「桌面背景」**：

- **当前背景**：显示当前使用的壁纸名称与来源；点击「恢复默认」清除当前背景并关闭自动轮换，界面恢复原生外观。
- **自动轮换**：点击开关启用/停用；右侧选择轮换间隔。轮换只在客户端运行期间进行。
- **本地图片**：点击「选择本地图片」多选文件，或把图片拖入虚线区域。单张不超过 25 MB；不支持的格式、空文件会逐个提示，不影响同批次其他图片。导入成功后自动切换到本批最后一张成功导入的图片。
- **网络图片**：粘贴 `http://` 或 `https://` 开头的图片地址后点击「添加」。重复地址会提示「该网络图片已在列表中」。
- **我的壁纸**：点击卡片切换；卡片右上角（悬停或键盘聚焦时显示）的删除按钮可移除壁纸。删除当前壁纸会自动切到相邻的一张；删空后回到默认背景。选中自动轮换后，轮换到一张加载失败的壁纸时，会同样回到原生外观并给出提示，不会卡住其他操作。

## 数据位置

宿主端（Node 侧）默认保存到：

```
~/.dsh/wallpaper-switcher/
├── state.json   # 壁纸列表、当前选中、自动轮换开关与间隔
└── files/       # 导入的本地图片（随机 UUID 文件名）
```

如果设置了 `DSH_HOME` 环境变量，则保存到 `$DSH_HOME/wallpaper-switcher/`。状态文件采用原子写入；本地图片会校验实际文件头（JPEG / PNG / WebP），不信任扩展名。

## 限制

- 仅支持静态图片 **JPG / JPEG / PNG / WebP**；不支持 GIF、SVG、HEIC、视频。
- 网络图片由客户端直接请求，使用时需要可访问该地址；图源若限制外链或离线，会显示加载失败占位。
- 自动轮换计时在客户端页面内进行：退出客户端期间不会轮换计时，重新打开后会按所选间隔重新开始计时。
- 本地图片单张上限 **25 MB**。

## 实现说明

```
lky-tech-wallpaper-switcher/
├── package.json        # 声明 dsh.bundle 与 dsh.client（platform: web）
├── cordis.patch.yml    # bundle 层：插入 wallpaper-switcher 插件行
├── lib/
│   ├── index.js        # 宿主端：注册 /dsh-wallpaper 前缀路由、持久化、校验与文件服务
│   └── client.js       # 预构建的浏览器端脚本（window.__ModuleLoader__ 格式，仅依赖 react）
├── tests/
│   ├── host.test.mjs   # 宿主 API 与持久化测试
│   └── client.test.mjs # 客户端打包产物、槽位注册、完整交互流程测试
├── LICENSE
└── README.md
```

- **宿主端** `lib/index.js`：导出 `apply(ctx)`，通过 `inject = ['webServer']` 注册前缀路由 `/dsh-wallpaper`，并在 `ctx.effect` 中登记，插件卸载时自动注销。
- **浏览器端** `lib/client.js`：通过 `ctx.slots.inject('main', ...)` 注册主面板（`key: 'wallpaper'`），通过 `ctx.slots.inject('sidebar.panellist', ...)` 注册侧栏入口（`id: 'wallpaper'`、`order: 1`，位于「插件」之后）；背景层由 `ctx.effect` 管理，卸载时清理 DOM、样式和计时器。
- **路由**（均在 `/dsh-wallpaper` 前缀下）：
  - `GET /api/state`：读取状态
  - `POST /api/settings`：修改 `currentId`、`autoRotate`、`intervalMinutes`
  - `POST /api/local?name=...&select=...`：上传本地图片（请求体为图片二进制）
  - `POST /api/url`：添加网络图片 `{ "url": "https://..." }`
  - `DELETE /api/items/<id>`：删除壁纸
  - `GET|HEAD /files/<name>`：读取已导入的本地图片

## 打包与发布

`lib/` 为预构建产物，仓库不依赖源码构建；发布前先确认 `npm test` 通过，并同步修改 `package.json` 的 `version`。

### 方式一：打包成 tarball 离线分发（无需账号）

```sh
pnpm pack --pack-destination dist
# 或：npm run pack:tgz
# 生成 dist/lky-tech-wallpaper-switcher-<version>.tgz
```

收到文件的人执行：

```sh
"/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh" plugin --profile desktop add /绝对路径/lky-tech-wallpaper-switcher-1.0.0.tgz
```

tarball 只包含 `package.json`、`lib/`、`cordis.patch.yml`、`README.md`、`LICENSE`，安装时不需要构建授权，也不需要访问源码仓库。

### 方式二：发布到 npm

```sh
npm login
pnpm publish --access public
```

- `prepublishOnly` 会先自动运行测试。当前目录不是 Git 仓库或工作区有未提交改动时，pnpm 默认会拒绝发布，可先提交到 Git 仓库，或临时加上 `--no-git-checks`（如 `pnpm publish --access public --no-git-checks`）；发布前可用 `pnpm publish --dry-run --no-git-checks` 预演。
- 发布后用户可直接执行 `dsh plugin add lky-tech-wallpaper-switcher`；在桌面端「插件 → 添加插件」中也可以输入包名安装。
- 若名字已被占用，请改用带作用域的包名（如 `@your-name/lky-tech-wallpaper-switcher`）。注意：修改 `name` 后需同步修改 `cordis.patch.yml` 中的 `name`、用户安装命令，以及下文插件索引里的条目。
- 建议在 `package.json` 中补充 `repository`、`homepage` 字段，方便用户在 npm 页面查看源码。

### 方式三：通过 Git 仓库安装

把整个目录推送到 GitHub（确保 `lib/` 已被提交，不能写进 `.gitignore`），用户执行：

```sh
dsh plugin add github:<your-name>/lky-tech-wallpaper-switcher#<commit-sha>
```

由于包内没有 `prepare` 构建脚本，pnpm 不需要额外的 `allowBuilds` 授权；建议锁定到具体 commit，避免后续推送改变用户实际运行的代码。

### 方式四：上架到 DSH 插件索引（「发现」页）

DSH `0.4.0-rc.1` 目前没有官方插件索引。启用实验性组合包「自定义插件索引」后，插件页会出现「发现」标签页：用户添加一个返回 JSON 的索引地址（或 Git 仓库），即可浏览并安装其中列出的插件。因此「上架」= 先按方式二或方式三发布包，再把下面这份索引 JSON 托管到任意 HTTPS 地址（如 GitHub Pages、对象存储或你的服务器）：

```json
{
  "format": 1,
  "title": { "en": "My DSH Plugins", "zh": "我的 DSH 插件" },
  "plugins": [
    {
      "name": "lky-tech-wallpaper-switcher",
      "title": { "en": "Wallpaper Switcher", "zh": "桌面背景" },
      "description": {
        "en": "Set the DeepSeek Harness window background from local images or network URLs, with instant switching, wallpaper management, auto rotation and persistence; uninstalls cleanly back to the native look.",
        "zh": "将本地图片或网络图片设为 DeepSeek Harness 窗口背景：支持即时切换、壁纸管理、自动轮换与状态持久化，卸载后自动恢复原生外观。"
      },
      "author": "your-name",
      "homepage": "https://github.com/your-name/lky-tech-wallpaper-switcher",
      "repository": { "url": "https://github.com/your-name/lky-tech-wallpaper-switcher" },
      "metadata": { "keywords": ["wallpaper", "background", "desktop"] },
      "versions": [
        {
          "version": "1.0.0",
          "publishTimestamp": 1798391000,
          "source": { "type": "npm" }
        }
      ]
    }
  ]
}
```

索引格式要点（格式版本 1）：

- `title` 等本地化字段至少包含 `en`；`publishTimestamp` 是 Unix **秒**。
- `versions[].source`：`{ "type": "npm" }` 表示从 npm 安装 `name@version`；若只通过 Git 分发，则用 `{ "type": "git", "url": "https://github.com/<you>/lky-tech-wallpaper-switcher", "commit": "<40 位 commit SHA>" }`（可加 `"path"` 指向子目录，安装时会被固定到该 commit）。
- 每次发新版本：向 `versions` 追加新条目（不要再保留指向旧版本的重复项），并更新 `version` 与 `publishTimestamp`。
- `icon` 可选，支持 `data:` 内联 SVG/PNG/JPEG/WebP（≤ 32 KiB），或 HTTPS 绝对地址；`metadata.category`、`labels` 若使用，必须先在索引顶层 `metadata.categories`、`metadata.labels` 中声明。

## 开发与测试

需要 Node.js 20 及以上版本：

```sh
npm test
# 等价于：node --test tests/host.test.mjs tests/client.test.mjs
```

测试覆盖：

- 宿主：状态默认值、URL 校验/去重/持久化、本地图片签名与 25 MB 限制、文件读取与路径穿越防护、删除后文件清理与相邻选中、重启后状态恢复、损坏 `state.json` 清洗、`ctx.effect` 注销路由。
- 客户端：bundle 格式与槽位注册（主面板 + 侧栏入口）、添加 URL/本地图片、点击切换、自动轮换开关与间隔、轮换计时、加载失败占位与恢复、删除、恢复默认、宿主不可用重试、卸载清理。

测试使用 Node 内置 `node:test`，不依赖第三方包。客户端测试会在模拟 DOM 中加载 `lib/client.js`，并启动真实的本地 HTTP 宿主进行端到端交互。
