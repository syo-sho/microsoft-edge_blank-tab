# 自定义新标签页（Blank Tab）

> 一款 Microsoft Edge / Chromium 浏览器扩展（Manifest V3）。把常用网址快捷入口和自托管 [Blinko](https://github.com/blinkospace/blinko) 闪念笔记放在同一个新标签页里，本地优先、无服务器、无统计与广告。

- **当前版本**：v2.1.0
- **上架名 / manifest 名称**：自定义新标签页
- **发布包名称**：空白页与Blinko闪念
- **仓库**：`mm/microsoft-edge_blank-tab`

---

## 目录

- [这是什么](#这是什么)
- [主要功能](#主要功能)
- [安装](#安装)
- [使用方法](#使用方法)
- [连接 Blinko（可选）](#连接-blinko可选)
- [权限与隐私](#权限与隐私)
- [项目结构](#项目结构)
- [开发与测试](#开发与测试)
- [打包发布](#打包发布)
- [文档](#文档)

---

## 这是什么

安装后，浏览器「新标签页」会被替换为本扩展页面：居中布局，顶部是日期时钟信息栏，中间是常用网址快捷卡片，下方是「闪念」区。

- **快捷网址**完全本地、不依赖任何网络服务，开箱即用。
- **闪念区**是可选功能：连接你自己搭建并运行的 Blinko 服务后，即可在新标签页里查看、记录、归档、删除笔记与待办。本扩展不提供账号、云端存储或任何服务端能力。

> 扩展没有开发者服务器，不上传任何用户数据，不含统计、广告或遥测组件。

---

## 主要功能

- **替换新标签页**：通过 `chrome_url_overrides.newtab` 实现，不修改主页、默认搜索引擎或启动页，也不注入/修改你访问的网站。
- **常用网址快捷入口**：默认提供 Bilibili、GitHub、V2EX，支持添加、删除、拖拽排序；标题右侧一键锁定防误删误拖。
- **卡片图标**：默认使用按域名生成的莫兰迪色首字母（不发起请求）；可选切换为自动获取 Favicon（站点自身 `/favicon.ico` → DuckDuckGo → Google 多级回退，结果缓存）。
- **闪念区（可选）**：连接自建 Blinko，展示标题、正文、相对时间、标签、评论、图片与 Markdown 待办。
- **快捷记录**：点「＋ 记一条」输入内容回车即可发布，支持 `Ctrl+Enter` 提交。
- **卡片操作**：悬浮归档、删除；勾选待办同步回写 Blinko。
- **类型区分与筛选**：闪念⚡黄 / 笔记📘蓝 / 待办📁绿；支持按类型多选筛选（至少保留一项）、按标签筛选、只看置顶、手动刷新、5/30 分钟自动刷新。
- **三种主题**：跟随系统 / 浅色 / 深色；页面宽度、圆角、模糊度、闪念列数（2/3/4 列）均可调。
- **整理备份**：一键导出/导入 JSON，涵盖快捷网址、外观设置、Blinko 配置与筛选偏好（密码不写入备份）。
- **数据本地保存**：快捷网址、设置、令牌与图片缓存均存于浏览器本地（localStorage / IndexedDB）。

---

## 安装

### 从源码加载（开发者模式）

1. 克隆或下载本仓库到本地目录。
2. 打开 Edge，访问 `edge://extensions/`。
3. 打开右下角的「开发人员模式」开关。
4. 点击「加载解压缩的扩展」，选择本仓库根目录（含 `manifest.json` 的文件夹）。
5. 打开任意新标签页即可看到效果。

> Chrome 同理，使用 `chrome://extensions/` 加载。

### 从 Edge 应用商店安装

在 Microsoft Edge Add-ons 搜索「自定义新标签页」（以实际上架信息为准）。

---

## 使用方法

1. 打开任意新标签页，看到快捷卡片、日期时钟与「闪念」区域。
2. 点「＋」添加快捷网址（自动补全协议）；悬停卡片点 × 删除，拖拽左上角手柄排序。
3. 点右上角 ⚙️ 进入设置，分四个标签页：**外观与布局 / 快捷入口 / Blinko / 系统**（「系统」内为导出/导入备份）。
4. 快捷方式的增删与排序统一在主页完成，设置面板不再重复列出。

---

## 连接 Blinko（可选）

在设置的「Blinko」标签页填写：

- **服务地址**：你自建的 Blinko 站点地址。
- **API Token（推荐）**，或填写账号密码（仅用于换取访问令牌，密码不写入磁盘，随后从内存丢弃）。
- 点「测试连接」验证，再保存。若弹出主机权限请求，选择「允许」；拒绝后闪念功能不可用，但快捷网址不受影响。

配置后即可在新标签页读取闪念，并进行发布 / 归档 / 删除 / 勾选待办等写操作（写操作仅在主动点击时发生，不在后台自动执行）。

> **前提**：目标 Blinko 服务需允许来自本扩展的跨域请求（CORS）。连接失败时页面会提示检查配置或 CORS 设置。

---

## 权限与隐私

- **扩展 API 权限**：不申请任何特权 API（不使用 storage、tabs、cookies、webRequest 等），仅用标准 Web API（localStorage、IndexedDB、fetch）完成功能。
- **可选主机权限** `optional_host_permissions: ["<all_urls>"]`：安装时不自动授予。仅在用户保存 Blinko 配置时，针对用户填写的那一个 origin 通过 `chrome.permissions.request` 请求授权；用户可拒绝。
- **外发请求**：仅发生在 ①获取公开 favicon（只发送域名）②读写用户本人填写的 Blinko 服务。不向第三方分析、广告或遥测服务发送任何数据。
- **密码不落盘**：本地仅保存令牌与用户名。

详见 [docs/privacy-policy.md](docs/privacy-policy.md)。

---

## 项目结构

```
blank-tab/
├── manifest.json          # MV3 清单（扩展名称、版本、newtab 覆写、图标）
├── index.html             # 新标签页页面结构 + 内联样式
├── script.js              # 核心逻辑：快捷网址、Blinko 读写、筛选、设置、备份
├── manifest.fixed.json    # 评审补丁版清单（与 manifest.json 对照保留）
├── script.fixed.js        # 评审补丁版脚本（尚未合并入主 script.js）
├── package.json           # 仅开发期测试/工具依赖，不随发布包打包
├── icons/                 # 16 / 48 / 128 图标
├── tools/
│   ├── pack.js            # 白名单打包 + 反向解压校验（纯 Node，无第三方依赖）
│   ├── generate-icons.js  # 生成图标
│   └── gen-promo-tiles.js # 生成 Edge 商店促销磁贴
├── tests/                 # Node 原生测试（--test）+ Playwright 真实浏览器实测
├── docs/
│   ├── edge-store-listing-zh.md  # Edge 商店上架文档
│   ├── privacy-policy.md         # 隐私政策
│   ├── blinko-api-reference.md   # Blinko 接口参考
│   └── legacy/                   # v1.3 历史版本清单与脚本
├── artifacts/             # 商店截图、促销磁贴、自动化结果（不进入发布包）
└── dist/                  # 打包产出的 .zip 发布包
```

**发布包只包含运行时文件**：`manifest.json`、`index.html`、`script.js`、`icons/icon{16,48,128}.png`。`tools/`、`tests/`、`docs/`、`artifacts/`、`package.json` 等均被排除。

---

## 开发与测试

```bash
# 安装开发依赖（jsdom + playwright-core）
npm install

# 运行单元测试（Node 原生 test runner，无需浏览器）
npm test

# 单项
npm run test:logic      # 核心逻辑
npm run test:features   # 特性
npm run test:type-filter
npm run test:favicon

# 真实浏览器实测（Playwright + 系统 Edge，加载未打包扩展）
npm run test:browser
```

- `tests/` 下的 `*.test.js` 用 `node --test` 运行；`live-*.js` / `diagnose-*.js` 为连真实 Blinko 容器的端到端脚本。
- 验证功能时建议用真实 Blinko 服务或真实网站实测，而非仅静态检查。

---

## 打包发布

```bash
node tools/pack.js
```

该脚本按白名单生成 `dist/空白页与Blinko闪念-v<版本>.zip`，随后**反向解压校验**条目是否恰好等于白名单、是否混入敏感/无关文件，并写入 `artifacts/pack-report.json`。校验不通过会以非零码退出。

版本号需在 `manifest.json` 的 `version` 字段更新后再打包。

---

## 文档

- [Edge 商店上架文档](docs/edge-store-listing-zh.md)
- [隐私政策](docs/privacy-policy.md)
- [Blinko 接口参考](docs/blinko-api-reference.md)
- [商店截图素材说明](artifacts/screenshots/README.md)

---

## 许可

本仓库当前未附带 LICENSE 文件。如需公开发布或开源，请先在根目录添加合适的许可证。
