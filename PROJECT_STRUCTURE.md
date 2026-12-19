# IdeaHub 项目架构文档

> 最后核对: 2026-12-18
> 核对基线: `main` / `eb958a0d1a8d8add5b2cbaa6c39bc355947e6526`

> 部署笔记（ECS / Cloudflare / CI）请参见：`server/DEPLOYMENT_NOTES.md` — 包含 ECS IP、证书路径、部署脚本与 GitHub Actions secrets 名称索引（不包含明文 secret）。
> 
> ---
> 
> ## 🤖 AI开发者必读
> 
> **在对本项目进行任何修改之前，你必须：**
> 
> 1. **📖 首先阅读 `.ai-instructions.md`** - AI开发工作流程和规则清单
> 2. **📚 然后阅读本文档相关章节** - 了解文件关系和现有实现
> 3. **✅ 遵循所有必备功能规范** - 国际化、错误处理、UI样式等
> 4. **🔄 修改后同步更新本文档** - 更新对应章节和更新记录表
> 
> > 💡 **快速链接**: [查看AI工作流程图](.ai-instructions.md#⚙️-ai工作流程) | [新页面必备清单](.ai-instructions.md#✅-新建页面必备功能清单)
> 
> ---

## 📋 目录

1. [项目概述](#项目概述)
2. [OpenClaw 团队快速上手](#openclaw-团队快速上手)
3. [项目结构树](#项目结构树)
4. [核心文件详解](#核心文件详解)
5. [账号安全联调 Checklist](#账号安全联调-checklist)
6. [更新记录](#更新记录)

---

## AI 启动默认读取范围（研发最小集）

为降低上下文占用，默认只读取 `PROJECT_STRUCTURE.md` 的以下研发相关章节：

- `项目结构树`
- `核心文件详解`
- `更新记录`（仅最近与当前任务相关条目）

默认跳过以下与具体研发改动无直接关系的段落（除非任务明确要求）：

- `OpenClaw 团队快速上手`
- `⚠️ AI开发提示`
- `所有页面必备功能`
- `开发指南`
- `功能完整性自查` 等通用流程性重复说明

执行建议：进入 `PROJECT_STRUCTURE.md` 时优先按标题锚点跳转到目标章节，不顺序通读整篇文档。

---

## OpenClaw 团队快速上手

本节用于让新同学在本项目中快速跑通 OpenClaw。按顺序执行即可。

### 1) 安装 OpenClaw（首次）

```bash
npm install -g openclaw@latest
openclaw --version
```

### 2) 初始化并安装后台服务（首次）

```bash
openclaw onboard --install-daemon
```

### 2.5) 使用 sandbox 前先安装 Docker（推荐）

本项目如果启用 `agents.defaults.sandbox.mode=all`，要求本机有可用 Docker。

- 下载入口：https://www.docker.com/products/docker-desktop/
- Windows x64（Intel/AMD）统一安装：**Docker Desktop 最新稳定版 - Windows - AMD64**
- 安装向导中建议勾选/启用 **Use WSL 2 based engine（WSL2 backend）**
- 安装完成后验证：

```bash
docker --version
```

- 若安装后提示 WSL 未启用，可在管理员 PowerShell 执行：

```powershell
wsl --install
shutdown /r /t 0
```

### 3) 克隆仓库并准备项目记忆文件

仓库中以下文件/目录是本项目 OpenClaw 工作流的关键上下文，请确保存在：

- `AGENTS.md`
- `BOOT.md`
- `CLAUDE.md`
- `HEARTBEAT.md`
- `MEMORY.md`
- `memory.md`
- `memory/`（含 `memory/YYYY-MM-DD.md`）

如果你是从同组成员处同步，请把以上文件与目录一并复制到仓库根目录。

### 4) 绑定本地工作区并启用项目 hook（推荐）

```bash
openclaw config set agents.defaults.workspace "C:\\Users\\<你的用户名>\\ideahub"

openclaw hooks enable boot-md
openclaw hooks enable bootstrap-extra-files
openclaw hooks enable session-memory
openclaw hooks enable command-logger

openclaw config set hooks.internal.enabled true
openclaw config set hooks.internal.entries.bootstrap-extra-files.paths '["MEMORY.md","memory.md"]' --strict-json
openclaw config set hooks.internal.entries.session-memory.messages 4
```

### 5) 同步当前项目的安全策略（推荐）

```bash
openclaw config set tools.allow '["read","write","edit","exec","process","web_search","web_fetch","memory_search","memory_get","sessions_list","sessions_history","sessions_send","sessions_spawn","sessions_yield","subagents","session_status"]' --strict-json
openclaw config set tools.deny '["gateway.*","nodes.*","browser.*"]' --strict-json
openclaw config set tools.fs.workspaceOnly true

# 需要 Docker 的团队成员：
openclaw config set agents.defaults.sandbox.mode all

# 没有 Docker 的团队成员（Windows 常见）：
openclaw config set agents.defaults.sandbox.mode off

openclaw config set gateway.nodes.denyCommands '["camera.snap","camera.clip","screen.record","contacts.add","calendar.add","reminders.add","sms.send","file.delete","file.move","process.kill","network.request","system.shutdown"]' --strict-json
```

> 注意：如果出现 `Sandbox mode requires Docker`，说明本机没有可用 Docker，请改用 `agents.defaults.sandbox.mode=off`。

### 6) 验证配置并启动

```bash
openclaw config validate
openclaw gateway restart
openclaw gateway status
openclaw dashboard ##openclaw tui
```

### 7) 日常使用建议（团队统一）

- 开新任务前先确认已读取 `AGENTS.md`、`CLAUDE.md`、`MEMORY.md`、`memory.md`。
- 完成非平凡任务后更新 `memory/YYYY-MM-DD.md`。
- 若修改了结构/路由/API/规则，同步更新本文档的对应章节和更新记录。

### 8) Dashboard 稳定编辑模式（避免 EPERM/批量改写冲突）

在 dashboard 中执行代码修改时，团队统一使用以下串行策略：

- 一次只改一个文件，不并发批量修改同一目录。
- 同一文件一次只下达一个编辑指令，等待成功后再发下一条。
- 每条编辑指令提供唯一上下文（函数名 + 前后几行），避免纯关键词替换。
- 涉及大改动时，临时关闭 VS Code 自动保存和保存时格式化，完成后恢复。
- 每完成 1-2 个文件，先读回文件确认结果，再继续下一个文件。

推荐在仓库级 `.vscode/settings.json` 临时切换：

```json
{
  "files.autoSave": "off",
  "editor.formatOnSave": false
}
```

改动完成后恢复为团队默认设置。

---

## 项目概述

**IdeaHub** 是一个全栈创意管理平台，支持用户发布、管理和分享创意，包含AI评审、社交互动、排行榜、管理后台等功能。

### 技术栈
- **前端**: React 18 + TypeScript + Vite + Tailwind CSS
- **路由**: React Router v6
- **国际化**: i18next + react-i18next（中英双语）
- **后端**: Node.js + Express + MongoDB + Mongoose + Cloudinary
- **认证**: Passport.js (Local + OAuth)
- **后台任务**: 基于 MongoDB `AiJob` + 轮询 worker 的异步处理
- **网页抓取**: axios + cheerio

### 核心特性
✅ 完整认证系统（邮箱/OAuth/显式第三方账号绑定与解绑/设密码与改密码/JWT 轮换/退出所有设备安全兜底）  
✅ 创意CRUD + AI智能评审  
✅ 社交互动（点赞/评论/收藏）  
✅ 标签排行榜系统  
✅ 通知系统  
✅ 管理后台  
✅ **完整国际化（持续更新）**  
✅ 公司兴趣表达功能  
✅ **外部来源导入功能（12个预设平台）**
✅ **Creative Workshop 模板市场、布局编辑与热力图**
✅ **全站模板编辑（节点改样式/拖拽位移/页面背景/组件挂件）**

---

## 项目结构树

```
ideahub/
│
├── AGENTS.md                        # OpenClaw 工作区总规则与记忆流程
├── BOOT.md                          # OpenClaw 启动强制引导文件
├── CLAUDE.md                        # OpenClaw/Claude 入口说明（桥接到 server 文档规范）
├── MAINTENANCE.md                   # OpenClaw 长时自维护模式单一来源规则
├── start-openclaw-maintenance.cmd   # OpenClaw Windows 一键自维护启动脚本
├── continue-latest-maintenance.cmd  # OpenClaw Windows 继续最近维护会话脚本
├── open-latest-maintenance-log.cmd  # OpenClaw Windows 最近一次维护日志快速打开脚本
├── show-latest-maintenance-summary.cmd # OpenClaw Windows 最近一次维护结果摘要查看脚本
├── check-latest-maintenance-status.cmd # OpenClaw Windows 最近维护状态查看脚本
├── HEARTBEAT.md                     # 心跳维护清单（任务记忆/文档一致性）
├── MEMORY.md                        # OpenClaw 长期项目记忆
├── SOUL.md                          # OpenClaw 角色与行为边界
├── USER.md                          # 用户偏好与长期协作信息
├── memory/                          # OpenClaw 每日任务日志
├── memory.md                        # OpenClaw 项目知识库（框架/约定/坑点）
├── client/                           # 前端应用
│   ├── .env.example                 # 前端环境变量示例（本地开发默认指向 localhost:4000，生产需显式覆盖）
│   ├── .github/workflows/deploy.yml # 前端仓库独立发布工作流
│   ├── src/
│   │   ├── main.tsx                  # 应用入口 + i18n初始化
│   │   ├── App.tsx                   # 根组件 + 路由配置
│   │   ├── index.css                 # 全局样式
│   │   │
│   │   ├── api.ts                    # HTTP请求封装
│   │   ├── auth.ts                   # 认证API
│   │   ├── authContext.tsx           # 认证上下文
│   │   ├── config.ts                 # 环境配置（开发环境默认走同源 /api，由 Vite 代理到本地 :4000）
│   │   ├── errorToast.ts            # 错误提示
│   │   │
│   │   ├── components/               # 通用组件（16个）
│   │   │   ├── AdminRoute.tsx        # 管理员路由守卫
│   │   │   ├── CharCount.tsx         # 字数统计与限制提示
│   │   │   ├── LanguageSwitcher.tsx  # 语言切换器
│   │   │   ├── MentionTextarea.tsx   # @提及输入框
│   │   │   ├── Navbar.tsx            # 导航栏
│   │   │   ├── NotificationsDropdown.tsx # 通知下拉面板
│   │   │   ├── OAuthButtons.tsx      # OAuth按钮
│   │   │   ├── ProtectedRoute.tsx    # 路由守卫
│   │   │   ├── SettingsComponentsPanel.tsx # 组件设置复用面板
│   │   │   ├── SiteLive2D.tsx        # 全站 Live2D 看板娘挂载器
│   │   │   ├── SiteLive2D.css        # 看板娘右下角与移动端覆盖样式
│   │   │   ├── CompanionStage.tsx    # 首页看板娘舞台（Live2D 画布，压在内容卡片之下）
│   │   │   ├── CompanionChat.tsx     # 首页看板娘对话框（SSE 流式对话 → 逐句 TTS → 表情/动作/口型）
│   │   │   ├── SceneBackgroundPicker.tsx # 首页场景背景选择弹窗
│   │   │   ├── TagRankAccessGate.tsx # Tag Rank 组件访问门禁
│   │   │   ├── SiteGlobalAiAssistant.tsx # 全站编辑 AI 助手面板
│   │   │   ├── SiteTemplateEditOverlay.tsx # 全站编辑覆盖层
│   │   │   ├── UserHoverCard.tsx     # 用户卡片
│   │   │   ├── WorkshopLayoutCanvas.tsx # 工坊布局画布
│   │   │   └── WorkshopSiteEditorAccessGate.tsx # 工坊站点模板编辑门禁
│   │   │
│   │   ├── public/                   # 原样静态资源
│   │   │   ├── vite.svg
│   │   │   └── live2d-widget/        # 自托管 Live2D dist 资源（waifu.css / waifu-tips.js / chunk / live2d.min.js）
│   │   │
│   │   ├── pages/                    # 页面组件（32个）
│   │   │   ├── HomePage.tsx
│   │   │   ├── LoginPage.tsx
│   │   │   ├── RegisterPage.tsx
│   │   │   ├── ResetPasswordPage.tsx
│   │   │   ├── OAuthCallbackPage.tsx
│   │   │   ├── PhoneLoginPage.tsx
│   │   │   ├── NewIdeaTypePage.tsx
│   │   │   ├── NewIdeaPage.tsx
│   │   │   ├── EditIdeaPage.tsx
│   │   │   ├── IdeaDetailPage.tsx
│   │   │   ├── MePage.tsx
│   │   │   ├── UserProfilePage.tsx
│   │   │   ├── CompanyPage.tsx
│   │   │   ├── LeaderboardDetailPage.tsx
│   │   │   ├── TagRankPage.tsx
│   │   │   ├── TagMapPage.tsx
│   │   │   ├── NotificationsPage.tsx
│   │   │   ├── MessagesPage.tsx
│   │   │   ├── MessageRequestsPage.tsx
│   │   │   ├── BlacklistPage.tsx
│   │   │   ├── SettingsPage.tsx      # 统一设置页
│   │   │   ├── ComponentsPage.tsx    # 组件中心
│   │   │   ├── Live2DSettingsPage.tsx # Live2D 组件设置页
│   │   │   ├── TagRankSettingsPage.tsx # Tag Rank 组件设置页
│   │   │   ├── AdminUsersPage.tsx
│   │   │   ├── FeedbackAdminPage.tsx
│   │   │   ├── DocsAdminPage.tsx
│   │   │   ├── AdminScraperPage.tsx
│   │   │   ├── WorkshopEditorPage.tsx
│   │   │   ├── WorkshopPage.tsx
│   │   │   ├── WorkshopTagMapPage.tsx
│   │   │   └── WorkshopTemplateDetailPage.tsx
│   │   │
│   │   ├── locales/                  # 国际化资源
│   │   │   ├── en.json               # 英文翻译（持续更新）
│   │   │   └── zh.json               # 中文翻译（持续更新）
│   │   │
│   │   └── utils/                    # 工具函数
│   │       ├── humanizeError.ts      # 错误国际化
│   │       ├── safeNext.ts           # URL安全处理
│   │       ├── localIdeas.ts         # 本地存储
│   │       ├── platformConfig.ts     # 外部平台配置
│   │       ├── siteDraft.ts          # 全站模板草稿类型与安全归一化
│   │       ├── workshopLayout.ts     # 工坊默认布局与克隆工具
│   │       ├── workshopTheme.ts      # 工坊主题与 siteDraft 渲染应用
│   │       └── workshopVersion.ts    # 工坊版本兼容工具
│   │
│   ├── package.json                  # 依赖管理
│   ├── vite.config.ts               # Vite配置（开发环境将 /api 代理到 VITE_API_BASE 或 localhost:4000）
│   └── tailwind.config.js           # Tailwind配置
│
└── server/                           # 后端应用与文档中心
  ├── .env.example                  # 服务端环境变量示例（阿里云香港 / API 子域）
  ├── .ai-instructions.md           # AI开发指南（权威版本）
  ├── .ai-file-header-templates.md  # 文件头模板（权威版本）
  ├── ALIYUN_HK_DEPLOYMENT_RUNBOOK.md # 阿里云香港双仓库部署手册
  ├── ACCOUNT_SECURITY_CHECKLIST.md  # 账号安全联调清单（改密轮换 token / 退出所有设备）
  ├── AI-WORKFLOW-SYSTEM.md         # AI工作流总说明
  ├── PROJECT_STRUCTURE.md          # 本文档
  ├── README.md                     # 服务端/文档入口说明
  ├── deploy.sh                     # 服务端仓库独立部署脚本
    ├── src/
    │   ├── index.js                  # 服务器入口
    │   ├── app.js                    # Express配置
    │   │
    │   ├── config/                   # 配置
    │   │   ├── db.js                 # MongoDB连接
    │   │   ├── passport.js           # 认证策略
    │   │   ├── cloudinary.js         # Cloudinary配置与启动校验
    │   │   ├── workshopLayout.js     # 默认工坊布局配置
    │   │   └── workshopVersion.js    # 工坊模板版本常量
    │   │
    │   ├── models/                   # 数据模型（25个）
    │   │   ├── User.js
    │   │   ├── Idea.js
    │   │   ├── IdeaRecommendationFeedback.js
    │   │   ├── Comment.js
    │   │   ├── Like.js
    │   │   ├── Bookmark.js
    │   │   ├── Notification.js
    │   │   ├── Interest.js
    │   │   ├── OtpToken.js
    │   │   ├── AiJob.js
    │   │   ├── ScraperJob.js
    │   │   ├── WorkshopTemplate.js
    │   │   ├── WorkshopTemplateBookmark.js
    │   │   ├── WorkshopTemplateComment.js
    │   │   └── WorkshopTemplateLike.js
    │   │
    │   ├── controllers/              # 控制器（16个）
    │   ├── routes/                   # 路由（17个）
    │   ├── middleware/               # 中间件（5个）
    │   ├── schemas/                  # 验证模式（2个）
    │   ├── services/                 # 业务服务（5个）
    │   ├── workers/                  # 后台任务（2个）
    │   └── utils/                    # 工具（6个）
    │
    ├── scripts/                      # 文档/维护脚本
    │   ├── add-file-headers.js
    │   ├── cleanupEmptyLeaderboards.js
    │   ├── copyProjectDocs.js
    │   ├── migrateCommentParentId.js
    │   ├── seedAdmin.js
    │   └── validate-project.js
    │
    └── package.json                  # 依赖管理
```

---

## 核心文件详解

### 🧠 0. OpenClaw 工作区记忆层

#### `AGENTS.md`
**功能**: OpenClaw 工作区总规则与自动启动流程  
**职责**:
- 规定每次会话启动时要先读取身份、用户与记忆文件
- 要求每个新任务自动读取 `CLAUDE.md` 和仓库文档，而不是等待用户粘贴开工模板
- 规定非平凡任务完成后写入每日记忆文件

---

#### `CLAUDE.md`
**功能**: IdeaHub 仓库级 OpenClaw 入口  
**职责**:
- 桥接到 `server/.ai-instructions.md`、`server/PROJECT_STRUCTURE.md` 和 `server/AI-WORKFLOW-SYSTEM.md`
- 规定自动任务开始流程、文档同步规则和长期记忆规则
- 让仓库任务具备“AI 员工”式的持续上下文

---

#### `BOOT.md`
**功能**: OpenClaw 启动强制引导文件  
**职责**:
- 配合 `boot-md` hook 在 gateway 启动时注入默认工作契约
- 强制 agent 先确认 workspace、读取记忆与仓库规则文件
- 规定每个任务默认先做影响范围分析，再进入改动执行

---

#### `MAINTENANCE.md`
**功能**: OpenClaw 长时自维护模式单一来源规则  
**职责**:
- 定义全仓巡检/修复时的执行优先级、批次策略与停止条件
- 约束长时 unattended 维护时的 token 控制、验证粒度与编辑纪律
- 作为 `AGENTS.md` 与 `CLAUDE.md` 在“Autonomous Maintenance Mode”下的唯一规则源

---

#### `MEMORY.md`
**功能**: OpenClaw 长期项目记忆
**职责**: 

---

## 部署与运维状态（2026-04-07）

以下摘要已在 2026-04-10 进入“阿里云香港直连上线”阶段。旧的北京 ECS / Cloudflare 525 排障记录保留供历史参考，但当前有效运行状态以阿里云香港为准。

简短记录当前线上部署与运维相关的关键信息与进展，供日常维护与对外支持使用。

- **ECS / 服务**:
  - 当前主机公网 IP: 8.217.8.225
  - 地域: 中国香港
  
**部署/验收（2026-04-10）**

- 前端部署位置: `/var/www/ideahub-client-dist`，由 `nginx` 提供静态服务。
- 后端仓库位置: `/var/www/ideahub-server`
- TLS 证书: Let's Encrypt（`ideahubs.org` / `www.ideahubs.org` / `api.ideahubs.org`）
- 快速验收命令（在本地或服务器上运行）:
  - `curl -I https://ideahubs.org`
  - `curl -I --resolve ideahubs.org:443:8.217.8.225 https://ideahubs.org`
    （2026-08-20 起 443 仅对 Cloudflare 网段开放，此命令在公网跑会超时 —— 上机对
    127.0.0.1 做等价验证，见 DEPLOYMENT_NOTES.md 同日第二条）
  - `curl -I https://api.ideahubs.org/api/health`

  - 部署用户: `deploy`
  - 服务端部署脚本: `/var/www/ideahub-server/deploy.sh`
  - 后端（pm2）: 进程名 `ideahub-server`，监听 `127.0.0.1:4000`
  - 前端构建输出: `/var/www/ideahub-client-dist`
  - 前端发布方式: `client` 仓库 GitHub Actions 构建并 rsync 到服务器

- **nginx / TLS / Cloudflare**:
  - nginx 配置位置: `/etc/nginx/sites-available/ideahub`
  - Let's Encrypt 证书: `/etc/letsencrypt/live/ideahubs.org/fullchain.pem`
  - 私钥: `/etc/letsencrypt/live/ideahubs.org/privkey.pem`
  - 当前状态: `https://ideahubs.org` 与 `https://api.ideahubs.org/api/health` 已公网返回 `200`
  - Cloudflare 策略: 当前以直连源站验收为主；`api.ideahubs.org` 建议暂时保持 DNS only，后续再评估是否启用代理

- **SSH / Deploy keys / Actions secrets**:
  - 生产用主私钥指纹（deploy 私钥 `/home/deploy/.ssh/id_ed25519`）: `SHA256:lcOMYf69NFJs1+CbaEiZh4NNbo3efdQXRz96eAm32rc`。
  - 从私钥派生的公钥已写到 `/tmp/pub_from_priv.pub`（内容可直接用于 GitHub Deploy key）。
  - `/home/deploy/.ssh/authorized_keys` 已备份为 `/home/deploy/.ssh/authorized_keys.bak` 并去重；当前只含两把公钥条目。
  - 因 GitHub 不允许同一 deploy key 同时作为两个仓库的 deploy key 使用，已为 `ideahub-client` 生成一把新的 keypair: `/home/deploy/.ssh/id_ed25519_client`（私钥）和 `/home/deploy/.ssh/id_ed25519_client.pub`（公钥），并将公钥追加到 `authorized_keys`。建议把新公钥作为 `ideahub-client` 的 Deploy key（只读），并把对应私钥上传为该仓库 Actions secret（示例名 `DEPLOY_SSH_KEY` 或 `DEPLOY_SSH_KEY_CLIENT`）。
  - GitHub Actions 的 secret 值不可被读取；确保 CI 能 SSH 的办法是把 `/home/deploy/.ssh/id_ed25519` 的私钥内容作为 `DEPLOY_SSH_KEY` secret 上传到需要的仓库（`ideahub-server`），并把 `/home/deploy/.ssh/id_ed25519_client` 的私钥上传到 `ideahub-client` 的 secret（若你选择分离密钥）。

- **CI / 工作流**:
  - `server` 仓库通过 SSH 执行 `/var/www/ideahub-server/deploy.sh` 发布后端
  - `client` 仓库通过 GitHub Actions 构建并同步到 `/var/www/ideahub-client-dist` 发布前端

- **日志与证据归档位置（服务器）**:
  - nginx 日志: `/var/log/nginx/error.log`
  - pm2 日志: `/home/deploy/.pm2/logs/ideahub-server-*.log`
  - curl / 健康检查命令可直接用于线上验收

- **下一步建议（优先级）**:
  1. 验证浏览器侧登录、图片上传、AI 调用与管理后台功能。  
  2. 更新 Google / GitHub OAuth 回调地址到 `https://api.ideahubs.org/api/auth/oauth/.../callback`。  
  3. 中长期：根据大陆访问质量评估是否迁移媒体到 OSS、数据库到阿里云 MongoDB，并引入 OpenAI / 豆包等多 AI provider。 

> 记录人: 运维/开发联调会话（自动摘要）

**历史说明**：旧北京 ECS / Cloudflare Origin CA 证书路径仅保留作 525 排障背景资料，当前正式生产 TLS 以 Let's Encrypt 为准：

- `/etc/letsencrypt/live/ideahubs.org/fullchain.pem`
- `/etc/letsencrypt/live/ideahubs.org/privkey.pem`

- 记录稳定的用户偏好、仓库规则和项目框架事实
- 为后续任务提供跨会话延续能力
- 承接从每日记忆文件提炼出的长期知识

---

#### `memory.md`
**功能**: OpenClaw 项目知识库  
**职责**:
- 记录 IdeaHub 的框架结构、接口约定、工作流不变量和常见坑点
- 与 `MEMORY.md` 分层：前者偏项目知识，后者偏长期协作事实
- 配合 `bootstrap-extra-files` hook 在 agent bootstrap 时自动注入

---

#### `memory/YYYY-MM-DD.md`
**功能**: OpenClaw 每日任务日志  
**职责**:
- 记录当天完成的任务、重要决策和后续事项
- 作为短期工作记忆，为新会话提供最近上下文
- 定期沉淀到 `MEMORY.md`

### 🎯 1. 应用入口和配置

#### `client/src/main.tsx`
**功能**: React应用入口，i18n初始化配置  
**组件**: ReactDOM.createRoot, i18next配置  
**关联文件**:
- `App.tsx` - 渲染根组件
- `locales/*.json` - 加载翻译资源
- `index.css` - 导入全局样式

**关键逻辑**:
```typescript
// i18n初始化
i18n.use(initReactI18next).init({
  resources: { en, zh },
  lng: localStorage.getItem('language') || 'zh'
});
```

---

#### `client/src/App.tsx`
**功能**: 根组件，路由配置  
**组件**: BrowserRouter, Routes, Route, AuthContext Provider  
**关联文件**:
- `authContext.tsx` - 提供认证上下文
- `pages/*.tsx` - 所有页面组件
- `components/ProtectedRoute.tsx` - 路由守卫

**路由表** (关键路由):
```
/ → HomePage
/login → LoginPage
/register → RegisterPage
/reset → ResetPasswordPage
/oauth/callback → OAuthCallbackPage
/login/phone → PhoneLoginPage
/ideas/new → NewIdeaTypePage
/ideas/new/:mode → NewIdeaPage (business/feedback/external/daily)
/ideas/:id → IdeaDetailPage
/ideas/:id/edit → EditIdeaPage
/me → MeRedirect
/users/:id → UserProfilePage
/company → CompanyPage
/leaderboard/:id → LeaderboardDetailPage
/tag-rank → TagRankPage
/tag-map → TagMapPage
/notifications → NotificationsPage
/messages → MessagesPage
/message-requests → MessageRequestsPage
/blacklist → BlacklistPage
/settings → SettingsPage
/components → ComponentsPage
/components/live2d → Live2DSettingsPage
/live2d/market → Live2dMarketPage（Live2D 模型市场广场：全部/已收藏/我的、最新/最热、搜索；官方内置条目在最前）
/live2d/market/new → Live2dModelEditorPage（上传：模型 zip → 推荐人格 → 推荐音频三步；ProtectedRoute）
/live2d/market/:id → Live2dModelDetailPage（详情：模型包 / 推荐人格 / 推荐音色；使用 / 收藏 / 点赞 / 作者编辑删除）
/live2d/market/:id/edit → Live2dModelEditorPage（作者改元数据 / 换绑人格 / 改推荐嗓子）
/components/tag-rank → TagRankSettingsPage
/admin/users → AdminUsersPage
/feedback → FeedbackAdminPage
/admin/docs → DocsAdminPage
/admin/scraper → AdminScraperPage
/workshop → WorkshopPage
/workshop/new → WorkshopEditorPage（需先通过 WorkshopSiteEditorAccessGate；支持 ?fromSiteEdit=1 发布信息模式）
/workshop/tag-map → WorkshopTagMapPage
/workshop/templates/:id → WorkshopTemplateDetailPage
/workshop/templates/:id/edit → WorkshopEditorPage（需先通过 WorkshopSiteEditorAccessGate）
```

---

### 🔐 2. 认证和状态管理

#### `client/src/authContext.tsx`
**功能**: 全局认证状态管理  
**组件**: Context, Provider, custom hook (useAuth)  
**关联文件**:
- `auth.ts` - 认证API调用
- `api.ts` - HTTP请求封装
- `App.tsx` - Context Provider包裹
- 所有页面 - 通过useAuth()获取用户状态

**导出API**:
```typescript
{
  user: User | null,
  loading: boolean,
  login: (email, password) => Promise<void>,
  loginWithToken: (token) => Promise<void>,
  logout: () => void,
  refreshUser: () => Promise<void>
}
```

---

#### `client/src/api.ts`
**功能**: 统一HTTP请求封装  
**关联文件**:
- `config.ts` - API_BASE_URL配置
- `authContext.tsx` - 自动携带JWT token
- 所有页面/组件 - 通过apiFetch()调用API

**核心函数**:
```typescript
apiFetch<T>(url: string, options?: RequestInit): Promise<T>
// 自动添加Authorization header
// 统一错误处理

apiUploadImage(file: File, scope?: "idea" | "comment" | "leaderboard")
// multipart/form-data 上传内容图片
// 服务端统一大小与格式校验
```

---

#### `client/src/auth.ts`
**功能**: 认证相关API封装  
**关联文件**:
- `api.ts` - 使用apiFetch发送请求
- `authContext.tsx` - 被Context调用

**API列表**:
- `loginApi(email, password)` - 登录
- `fetchCurrentUser()` - 获取当前用户信息

---

### 🧩 3. 通用组件（被多个页面复用）

#### `client/src/components/Navbar.tsx`
**功能**: 全局导航栏，语言切换，通知提示  
**使用页面**: 所有页面（通过App.tsx统一引入）  
**关联文件**:
- `authContext.tsx` - 获取用户状态
- `api.ts` - 获取未读通知数
- `locales/*.json` - nav模块翻译

**功能模块**:
- 导航链接（Home, Tag Rank, Notifications, Company, Admin, Feedback）
- 语言切换器（中文/English）
- 未读通知徽章
- 登录/注册/登出按钮
- 移动端响应式菜单

**国际化**: ✅ 完整支持（nav模块 9个键）

---

#### `client/src/components/OAuthButtons.tsx`
**功能**: OAuth登录按钮（Google/GitHub）  
**使用页面**: `LoginPage.tsx`, `RegisterPage.tsx`  
**关联文件**:
- `config.ts` - API_BASE_URL配置
- `api.ts` - 读取 `/api/auth/capabilities` 后按可用 provider 动态渲染

**功能**:
- 重定向到后端OAuth端点
- 传递next参数（用于回调后跳转）
- 支持按后端能力配置仅显示可用 provider（google/github 子集）

**国际化**: ✅ 完整支持（auth模块）

---

#### `client/src/components/ProtectedRoute.tsx`
**功能**: 路由守卫，保护需要登录的页面  
**使用页面**: `App.tsx`路由配置中使用  
**关联文件**:
- `authContext.tsx` - 获取用户状态
- `locales/*.json` - auth.unauthorized翻译

**逻辑**:
```typescript
if (!user) return <div>请先登录</div>;
if (loading) return <div>Loading...</div>;
return <>{children}</>;
```

---

#### `client/src/components/UserHoverCard.tsx`
**功能**: 用户悬浮卡片，显示用户预览信息  
**使用页面**: `IdeaDetailPage.tsx`, `NotificationsPage.tsx`, `HomePage.tsx`  
**关联文件**:
- `api.ts` - 获取用户信息、关注操作、点赞点踩、黑名单操作
- `locales/*.json` - profile模块翻译

**显示内容**:
- 用户头像和基本信息（用户名、简介）
- 粉丝/关注数
- 信誉徽章（热门用户/恶意用户）
- 点赞/点踩数量
- 关注/取消关注按钮
- 私信按钮（支持黑名单状态检测）
- 黑名单切换按钮
- 点赞/点踩按钮

**技术实现**:
- **React Portal 渲染**: 使用 `createPortal` 将悬浮卡片渲染到 `document.body`，避免被父容器遮挡
- **智能定位**: 基于触发元素位置动态计算坐标，支持边界检测防止超出视口
- **高 z-index**: z-[99999] 确保始终在最上层显示
- **延迟加载**: 鼠标悬停 500ms 后才加载用户数据，减少不必要的请求

**国际化**: ✅ 完整支持（profile模块）

---

#### `client/src/components/NotificationsDropdown.tsx`
**功能**: 通知下拉菜单，显示各类通知的计数和菜单项  
**使用页面**: `Navbar.tsx`（导航栏中集成）  
**关联文件**:
- `api.ts` - 获取未读通知按类型统计
- `authContext.tsx` - 用户认证状态
- `React Router` - 菜单项导航

**菜单项** (7个):
1. My Messages → /message-requests
2. System Messages → /notifications?tab=system
3. @Mentions → /notifications?tab=mentions
4. **⭐ Likes/Downvotes Overview → /notifications?tab=reactions** [新增]
5. Likes Received → /notifications?tab=likes
6. Downvotes Received → /notifications?tab=dislikes
7. **⭐ Replies → /notifications?tab=replies**

**功能**:
- **动态计数显示**
  - 按类型统计未读通知数
  - System：顶级评论 + 收藏 + 公司兴趣（不包含回复）
  - Replies：只统计回复评论通知（parentCommentId存在）
  - @Mentions、Likes/Dislikes：按通知类型统计
- **点击导航** - 点击菜单项跳转到对应类别的通知页面
- **加载态提示** - 获取计数时显示加载状态

**关键逻辑** [新增]:
- 通过 `payload?.parentCommentId` 字段区分System和Replies
- System过滤条件：`(n.type === "COMMENT" && !n.payload?.parentCommentId)`
- Replies过滤条件：`(n.type === "COMMENT" && n.payload?.parentCommentId)`

**国际化**: ✅ 完整支持（nav和notifications模块）

---

#### `client/src/components/SettingsComponentsPanel.tsx`
**功能**: 可复用的组件设置面板  
**使用页面**: `ComponentsPage.tsx`, `WorkshopPage.tsx`  
**关联文件**:
- `api.ts` - 获取/更新用户组件开关
- `Live2DSettingsPage.tsx` - Live2D 专属设置入口
- `TagRankSettingsPage.tsx` - Tag Rank 专属设置入口
- `WorkshopPage.tsx` - 将组件设置区嵌入创意工坊顶部

**功能**:
- 列出当前用户可控制的站点组件
- 支持直接启用/停用组件并广播 `ideahub:components-updated`
- 为带子设置的组件提供“打开设置”入口
- 当前已接入组件为 `live2d`、`tagRank`、`siteTemplateEditor`

**国际化**: ✅ 完整支持（components 模块）

---

#### `client/src/components/WorkshopSiteEditorAccessGate.tsx`
**功能**: 工坊站点模板编辑门禁  
**使用页面**: `App.tsx` 中的 `/workshop/new`、`/workshop/templates/:id/edit`  
**关联文件**:
- `api.ts` - 读取 `siteTemplateEditor` 组件状态
- `WorkshopPage.tsx` - 用户被引导回创意工坊顶部组件设置区
- `SiteTemplateEditOverlay.tsx` - 共享同一站点模板编辑组件权限模型

**功能**:
- 在进入模板新建/编辑页前检查 `siteTemplateEditor.enabled`
- 未启用时展示统一访问限制提示
- 提供直达 `/workshop#workshop-component-settings` 的启用入口

**国际化**: ✅ 完整支持（components 模块）

---

### 📄 4. 页面组件（按功能分组）

#### 认证页面组（5个）

##### `LoginPage.tsx`
**功能**: 用户登录  
**关联文件**:
- `authContext.tsx` - 调用login()
- `OAuthButtons.tsx` - OAuth登录
- `api.ts` - 获取 `/api/auth/capabilities`
- `locales/*.json` - auth模块

**表单字段**: 邮箱/用户名、密码  
**功能**: 本地登录、按地区能力动态显示OAuth登录、跳转注册/重置密码  
**国际化**: ✅ 完整支持

---

##### `RegisterPage.tsx`
**功能**: 用户注册（邮箱验证码）  
**关联文件**:
- `api.ts` - 发送验证码、注册
- `authContext.tsx` - 注册后自动登录
- `OAuthButtons.tsx` - OAuth注册

**注册流程**:
1. 输入邮箱、用户名、密码、角色
2. 发送验证码
3. 输入验证码
4. 创建账户并自动登录

**补充**:
- 页面会读取 `/api/auth/capabilities`，按地区能力动态显示/隐藏 OAuth 入口
- 保留前端兜底开关（环境变量与 query 参数）

**国际化**: ✅ 完整支持

---

##### `ResetPasswordPage.tsx`
**功能**: 密码重置（邮箱验证码）  
**关联文件**:
- `api.ts` - 发送重置码、验证并重置密码
- `authContext.tsx` - 重置后自动登录

**重置流程**:
1. 输入邮箱
2. 发送重置码
3. 输入验证码和新密码
4. 重置成功并自动登录

**国际化**: ✅ 完整支持

---

##### `OAuthCallbackPage.tsx`
**功能**: OAuth回调处理  
**关联文件**:
- `authContext.tsx` - 使用token登录

**逻辑**:
- 从URL获取token
- 调用loginWithToken()
- 兼容“第三方账号绑定成功”回调并显示绑定成功提示
- 跳转到next参数指定页面

**国际化**: ✅ 完整支持

---

##### `MePage.tsx`
**补充功能**: 第三方账号绑定/解绑入口  
**关联文件**:
- `api.ts` - 读取当前 OAuth 绑定状态并发起绑定/解绑流程
- `OAuthCallbackPage.tsx` - 绑定完成后回跳并提示成功

**功能补充**:
- 显示 Google / GitHub 当前是否已绑定
- 已登录用户可显式发起“绑定 Google / GitHub”流程
- 已绑定的第三方账号支持显式解绑
- 对仅有第三方登录的账号，支持在个人中心先设置密码
- 当某个第三方账号是当前最后一种登录方式时，前后端都会阻止解绑
- 设置密码后，最后一个第三方登录方式才会允许解绑
- 已启用密码登录的账号，可在个人中心通过当前密码修改密码
- 设密码或改密码后，当前会话 JWT 会立刻轮换，旧 token 自动失效
- 个人中心提供“退出所有设备”显式入口，可使所有现有会话立即失效
- 不再依赖按邮箱自动并号来完成账号合并

---

##### `PhoneLoginPage.tsx`
**功能**: 手机登录占位页（未实现）  
**状态**: 🔲 待开发  
**国际化**: ✅ 完整支持

---

#### 创意管理页面组（4个）

##### `HomePage.tsx`
**功能**: 创意列表首页  
**关联文件**:
- `api.ts` - 获取创意列表
- `authContext.tsx` - 获取用户状态
- `utils/platformConfig.ts` - 平台图标获取

**显示内容**:
- 创意卡片列表
- 标题、摘要、作者
- **⭐ 外部来源标签** [v3.3新增]: 
  - 紫色标签显示平台图标 + 平台名
  - 替代普通作者显示（如有externalSource）
- 点赞、评论、收藏数
- 标签、可见性
- AI摘要（如有）

**功能**:
- 浏览所有公开创意
- **默认推荐流** [v4.1新增]: 默认排序从“最新”调整为“推荐”，基于用户最近搜索过的 tags（localStorage 中的 recentSearchTags）进行个性化推荐
- **冷启动兜底** [v4.2新增]: 当用户没有搜索记录时，推荐流优先展示“近期高互动” idea，避免新用户首页质量不稳定
- **已看过降权** [v4.3新增]: 推荐流会读取 `IdeaView` 浏览记录，对近期已看过的 idea 自动降权，减少首页重复曝光
- **推荐反馈机制** [v4.3新增]: 登录用户可在推荐卡片上直接反馈“不感兴趣 / 已推荐过”，当前卡片立即移除，后端写入偏好用于后续降权或过滤
- **推荐反馈可撤销** [v4.4新增]: 反馈提交后会弹出可撤销提示，用户可在短时间内一键撤销误点并恢复卡片展示
- 支持三种排序：推荐 / 最新 / 热门
- **多 tag 搜索增强** [v4.1新增]: 搜索多个 tag 时不再要求 `$all` 完全匹配，只要 idea 与任一 tag 相关即可进入结果集
- 搜索结果按“tag 相关性 + 文本相关性 + idea 热度 + 新鲜度”综合排序
- 搜索框显示显式的多 tag 相关搜索提示，命中的 tag 在结果卡片中高亮显示
- 点击跳转详情页
- 显示AI评审状态

**国际化**: ✅ 完整支持（idea模块）

---

##### `NewIdeaTypePage.tsx`
**功能**: 新建创意类型选择页（分流入口）  
**关联文件**:
- `App.tsx` - 路由入口（`/ideas/new`）
- `NewIdeaPage.tsx` - 按模式跳转到具体表单

**显示内容**:
- 4个创建类型卡片：
  - 商业想法（business）
  - 反馈bug/网站建议（feedback）
  - 引用其它网站（external）
  - 日常想法（daily）

**功能**:
- 用户先选模式再进入创建表单
- 降低单页复杂度，避免冲突勾选

**国际化**: ✅ 完整支持（idea模块）

---

##### `NewIdeaPage.tsx`
**功能**: 按模式创建新创意（v3.5重构）  
**关联文件**:
- `api.ts` - 提交创意与图片上传（`apiUploadImage`）
- `utils/localIdeas.ts` - 本地私密创意存储
- `utils/platformConfig.ts` - 外部平台配置
- `App.tsx` - 模式路由（`/ideas/new/:mode`）
- `NewIdeaTypePage.tsx` - 模式入口页

**模式与字段控制**:
- business（商业想法）:
  - 保留Request AI review
  - 不显示Monetizable / Submit As Feedback / 外链来源开关
- feedback（反馈bug/网站建议）:
  - 隐藏勾选项
  - 隐藏tags输入框
  - 自动固定标签：`反馈bug/网站建议`
- external（引用其它网站）:
  - 显示外链来源信息表单（平台、链接、原作者、自动抓取）
  - 选择“其他/Other”时显示“具体平台名称”输入框（必填）
  - 提交时具体平台名称会写入`externalSource.platform`并自动加入tags（不会使用“其他”标签）
- daily（日常想法）:
  - 轻量普通表单，无额外模式勾选

**功能**:
- 创建服务器创意（公开/未列出）
- 创建本地创意（私密）
- 支持本地图片上传（idea场景），单图大小限制5MB，最多8张
- 上传后支持预览和单张移除，提交时写入`imageUrls`
- **⭐ business/daily/feedback 内容优先AI草稿** [新增]: 用户先输入内容，再一键由AI生成并回填标题/摘要/标签，后续可手动微调（feedback 提交时会与固定反馈标签合并）
- business模式可请求AI评审
- external模式支持URL自动检测和内容自动抓取
- 新建页移除手动 `licenseType` 输入框，提交时默认写入 `default`
- 顶部新增“当前模式徽章 + 一键切换模式”条
- 平台“其他/Other”选项支持中英文显示切换

**国际化**: ✅ 完整支持

---

##### `EditIdeaPage.tsx`
**功能**: 编辑现有创意  
**关联文件**:
- `api.ts` - 获取和更新创意
- `authContext.tsx` - 权限验证（作者或管理员）
- `utils/platformConfig.ts` - 外部平台配置

**功能**:
- 加载现有创意数据（包括externalSource）
- 更新创意信息
- **⭐ 编辑外部来源信息** [v3.3新增]: 保留外部来源表单（与NewIdeaPage相同）
- **⭐ 商业想法编辑页与新建页对齐** [v4.30]: business 模式隐藏 `licenseType`、`isMonetizable`、外部来源开关，避免出现与模式不一致的多余字段
- 权限检查
- 请求AI重新评审

**国际化**: ✅ 完整支持

---

##### `IdeaDetailPage.tsx`
**功能**: 创意详情页，最复杂的页面，包含完整评论嵌套回复系统和多处图片上传  
**关联文件**:
- `api.ts` - 获取创意、点赞、收藏、评论、回复、兴趣表达、图片上传
- `authContext.tsx` - 用户状态
- `UserHoverCard.tsx` - 作者信息卡片
- `utils/localIdeas.ts` - 本地创意操作
- `utils/platformConfig.ts` - 平台图标获取

**显示内容**:
- 创意完整信息
- **⭐ 外部来源信息** [v3.3新增]:
  - 如果有externalSource: {平台图标} {平台名} · [查看原帖](链接) · 原作者: {名称}
  - 如果没有: by {用户名} · 时间
- **⭐ 外部来源链接卡片** [v3.7调整]:
  - 仅当创意包含外部链接（externalSource.url）时显示
  - 显示来源说明与“Open Website”按钮
  - 点击后在新标签页打开原网站
- AI评审结果（可行性、盈利潜力）
- 互动统计（浏览、点赞、评论、收藏）
- 创意图片展示（`idea.imageUrls`）
- **⭐ 评论列表（包含嵌套回复）** [v3.1增强]:
  - 顶级评论显示
  - 回复计数和展开按钮
  - 展开的回复列表（按创建时间排序）
  - 缩进样式及视觉区分
- 作者信息

**功能**:
- 点赞/取消点赞
- 收藏/取消收藏
- 发表评论（成为回复时自动展开回复列表）
- **⭐ 评论/回复图片上传** [v3.6新增]:
  - 评论和回复支持本地图片上传，单图大小限制5MB，最多8张
  - 上传后可预览和移除，提交后在评论区渲染图片
- **⭐ 评论回复系统** [v3.1新增]:
  - 在任何评论上点击"💬 回复"
  - 输入回复内容（缩进显示，视觉区分）
  - 提交回复后自动加载并展开回复列表
  - 支持展开/收起回复（显示回复计数）
  - 刷新后回复保持正确的嵌套结构
  - 系统自动发送"被回复者"通知
- 删除评论/回复（作者或管理员）
- 公司表达兴趣
- 编辑/删除创意（作者或管理员）
- 本地创意操作（移动到服务器、删除）

**国际化**: ✅ 完整支持（idea, comment, aiReview模块）

---

#### 用户相关页面组（3个）

##### `MePage.tsx`
**功能**: 个人中心  
**关联文件**:
- `api.ts` - 获取我的创意、点赞、收藏、收到的兴趣
- `utils/localIdeas.ts` - 加载本地创意

**显示内容**:
- 我的创意（服务器+本地）
- 我的点赞
- 我的收藏（创意+排行榜）
- 收到的公司兴趣
- 公开创意配额提示

**功能**:
- 查看所有个人数据
- 跳转到创意详情
- Scroll到指定部分（管理创意）

**国际化**: ✅ 完整支持（me模块 24个键）

---

##### `UserProfilePage.tsx`
**功能**: 用户公开主页（含搜索和共同关注功能）  
**关联文件**:
- `api.ts` - 获取用户信息、创意、关注/粉丝、搜索用户
- `authContext.tsx` - 判断是否自己

**显示内容**:
- **⭐ 全局用户搜索栏** [新增]
  - 页面顶部搜索栏
  - 支持按用户名搜索所有用户
  - 下拉显示搜索结果（头像、昵称、用户名）
  - 点击结果跳转到用户主页
  - 实时搜索，加载状态提示
- 用户头像、用户名、简介
- 关注/粉丝数
- 用户的公开创意列表
- 关注/粉丝列表（标签页，含搜索栏）

**功能**:
- 关注/取消关注
- **⭐ 全局用户搜索** [新增]
  - 在页面顶部提供全局搜索功能
  - 搜索全平台用户（非限于当前关注列表）
  - 支持快速访问任意用户主页
- **⭐ 关注列表搜索** [已有]
  - 在自己和他人的关注/粉丝列表中添加搜索栏
  - 支持按用户名和昵称搜索
  - 搜索时快速过滤结果
- **⭐ 共同关注标注** [已有]
  - 查看他人关注/粉丝时，标注"共同关注"
  - 共同关注显示在列表前列
  - 仅在查看他人列表时显示
- 编辑个人资料（自己）
- 自己的资料页不再单独显示 Creative Workshop 快捷按钮，统一从 `/settings` 或 `/workshop` 进入组件设置与工坊功能
- **⭐ 账号注销** [新增]
  - 仅在自己的资料页面显示"Delete Account"按钮
  - 点击后显示确认对话框，警示操作不可撤销
  - 确认删除后：清除token并重定向到登录页
  - 账号和所有相关数据被永久删除

**国际化**: ✅ 完整支持（profile模块 43个键 - v3.0: 39键 → v3.2: 43键）

---

##### `CompanyPage.tsx`
**功能**: 公司账户页面  
**关联文件**:
- `api.ts` - 获取已表达兴趣的创意
- `authContext.tsx` - 角色验证（company）

**权限**: 仅公司账户可访问  
**显示内容**: 已表达兴趣的创意列表  
**国际化**: ✅ 完整支持（company模块 4个键）

---

#### 排行榜和通知页面组（4个）

##### `TagRankPage.tsx`
**功能**: 标签排行榜发现页  
**关联文件**:
- `api.ts` - 搜索标签、获取排行榜
- `TagRankAccessGate.tsx` - 进入页面前校验用户是否已启用 Tag Rank 组件

**功能**:
- 搜索标签
- 显示标签建议
- 创建新排行榜
- 浏览现有排行榜（热门/最新）
- 若组件未启用，则显示启用提示并引导到组件设置页

**国际化**: ✅ 完整支持（tagRank模块 15个键）

---

##### `TagMapPage.tsx`
**功能**: 标签地图可视化页面（聚类 + 散点 + 下钻）  
**关联文件**:
- `api.ts` - 获取 ideas 数据并驱动地图渲染
- `App.tsx` - 路由入口（`/tag-map`）

**功能**:
- 按时间窗口（7/30/90/180/365 天）过滤创意
- 顶层按标签聚类展示，支持点击 cluster 下钻
- 面包屑回退查看上层聚类
- 点击 idea 小点跳转详情页
- 桌面端：鼠标 hover 小点弹出 tooltip（显示标题 + tags）
- 移动端：长按小点弹出 tooltip，抑制长按后的误触跳转

**国际化**: ✅ 完整支持（tagMap模块）

---

##### `LeaderboardDetailPage.tsx`
**功能**: 排行榜详情页  
**关联文件**:
- `api.ts` - 获取排行榜、提名创意、投票、删除提名、图片上传
- `authContext.tsx` - 用户状态
- `TagRankAccessGate.tsx` - 统一拦截未启用 Tag Rank 组件的访问

**功能**:
- 显示排行榜信息
- 提名新创意
- 提名时支持本地图片上传（leaderboard场景），单图大小限制5MB，最多8张
- 提名列表渲染图片（`imageUrls`）
- 创意排序（最新/多数投票/点赞/收藏）
- 删除提名（自己的或管理员）
- 收藏排行榜
- 若组件未启用，则不允许从 Profile / 收藏 / 直链进入详情页

**国际化**: ✅ 完整支持（leaderboard模块 21个键）

---

##### `NotificationsPage.tsx`
**功能**: 统一通知中心（包含系统/回复/提及/点赞/私信/请求各类通知）  
**关联文件**:
- `api.ts` - 获取通知、标记已读、私信对话、请求、删除对话
- `UserHoverCard.tsx` - 显示相关用户
- `BlacklistPage.tsx` - 黑名单管理链接

**通知类型** (共6类):
- 系统通知（收藏、公司兴趣、顶级评论）
- **⭐ 回复通知** [新增] - 有人回复你的评论
- @提及通知
- 点赞通知
- 私信
- 私信请求

**功能**:
- **All选项卡**: 显示所有通知
  - 标记单个/全部已读
  - 跳转到相关创意或对话
- **System选项卡**: 系统事件通知
  - 收藏、公司兴趣、顶级评论
  - 排除回复评论（单独在Replies选项卡）
- **@Mentions选项卡**: @提及通知
- **⭐ Replies选项卡** [新增]: 评论回复通知
  - 显示有人回复你的评论的通知
  - 标记已读后语气提示消失
  - 点击跳转到对应创意的回复位置
- **⭐ Likes/Downvotes Overview选项卡** [新增]: 赞/踩总览
  - 同时展示点赞与点踩通知，便于快速总览互动反馈
- **Likes选项卡**: 点赞通知
- **Dislikes选项卡**: 点踩通知
- **Messages选项卡**: 私信对话列表
  - 显示对话列表（最新消息优先）
  - 删除对话（带可选黑名单操作）
  - 模态框确认：删除&黑名单、删除&取消黑名单、打开对话、取消
  - 成功toast通知
- **Requests选项卡**: 待处理私信请求
  - 待处理/已处理分类
  - 初始消息隐藏直到接受

**国际化**: ✅ 完整支持（notifications + messages模块）

---

#### 私信系统页面组（2个）

##### `MessagesPage.tsx`
**功能**: 私信对话列表和聊天界面  
**关联文件**:
- `api.ts` - 获取对话、消息、发送消息
- `UserHoverCard.tsx` - 用户信息卡片

**功能**:
- 左侧栏显示对话列表（最新消息优先）
- 主区域显示选中对话的消息
- 实时消息加载（5秒刷新）
- 发送消息功能
- 用户头像、昵称显示
- 消息时间戳
- 自动滚动到最新消息

**国际化**: ✅ 完整支持（messages模块 34个键）

**实现**:
- 双面板布局（Sidebar + Chat）
- 消息按发送者颜色区分
- 支持未读消息计数

---

##### `MessageRequestsPage.tsx`
**功能**: 私信请求管理页面（已关联到 NotificationsPage 的 Requests 选项卡）  
**关联文件**:
- `api.ts` - 获取/查看/接受/拒绝请求
- `UserHoverCard.tsx` - 用户信息卡片

**功能**:
- 分类显示（待处理/已处理）
- 查看按钮（显示隐藏的初始消息）
- 接受/拒绝按钮
- 请求时间显示
- 用户信息显示（头像、昵称、@用户名）
- 消息内容预览
- 自动刷新（5秒）

**国际化**: ✅ 完整支持（messages模块）

**实现**:
- 初始消息在接受前为隐藏状态
- 状态徽章（待处理/已接受/已拒绝）
- 已处理请求折叠显示

---

##### `BlacklistPage.tsx` ⭐ **新增**
**功能**: 黑名单管理专用页面  
**关联文件**:
- `api.ts` - 获取/解除黑名单
- `UserHoverCard.tsx` - 用户卡片

**功能**:
- 列表显示所有被黑名单的用户
- 每个用户卡片包含：头像、昵称、@用户名、黑名单时间
- 解除黑名单按钮（带加载状态）
- 空状态提示（无黑名单用户）
- 自动刷新功能
- 操作后实时更新列表

**国际化**: ✅ 完整支持（messages模块 3个新键）
  - `blacklistManage` - 黑名单管理
  - `blacklistEmpty` - 您的黑名单为空
  - `unblockedUser` - 已将用户从黑名单移除

**入口点**:
- Navbar 用户悬浮卡片菜单（自己资料时显示）
- UserProfilePage 自己资料的黑名单管理链接
- NotificationsPage 模态框中的黑名单入口

---

##### `SettingsPage.tsx` ⭐ **新增**
**功能**: 用户统一设置页面  
**关联文件**:
- `LanguageSwitcher.tsx` - 语言切换入口
- `WorkshopPage.tsx` - 作为组件设置主入口页
- `BlacklistPage.tsx` - 黑名单管理页入口
- `api.ts` - 账号删除接口

**功能**:
- 集中提供语言设置
- 提供跳转到创意工坊和黑名单管理页的入口
- 提供删除账号等危险操作入口
- 不再直接承载组件开关面板，组件管理主入口已调整为 `/workshop`

**国际化**: ✅ 完整支持（settings、common、profile 模块）

---

##### `ComponentsPage.tsx` ⭐ **新增**
**功能**: 用户级组件中心页面  
**关联文件**:
- `SettingsComponentsPanel.tsx` - 复用组件管理面板
- `Live2DSettingsPage.tsx` - 进入 Live2D 专属设置页
- `TagRankSettingsPage.tsx` - 进入 Tag Rank 专属设置页
- `WorkshopPage.tsx` - 当前面向用户的主组件设置页

**功能**:
- 复用 `SettingsComponentsPanel` 展示组件管理内容
- 保留 `/components` 独立路由，作为组件中心包装页
- 当前对用户的主要组件设置入口已经迁移到 `/workshop` 顶部

**国际化**: ✅ 完整支持（components 模块）

---

##### `Live2DSettingsPage.tsx` ⭐ **新增**
**功能**: Live2D 组件专属设置页  
**关联文件**:
- `api.ts` - 读取/保存 Live2D 设置，上传本地模型 zip 包
- `client/public/live2d-widget/` - 自托管 widget 静态资源
- `SiteLive2D.tsx` - 运行时读取并应用用户配置
- `WorkshopPage.tsx` - 返回到创意工坊顶部组件设置区

**功能**:
- 控制 Live2D 全站是否启用
- 在“远程模型 URL”和“我上传的模型包”之间切换
- 支持填写外部可访问的模型 JSON URL
- 支持上传本地 Live2D zip 包，并自动解析其中的 `.model3.json` 或 `index.json`
- 保存后通过前端事件通知全站挂载器刷新配置
- 返回/取消操作统一回到 `/workshop#workshop-component-settings`

**国际化**: ✅ 完整支持（components 模块）

---

##### `TagRankSettingsPage.tsx` ⭐ **新增**
**功能**: Tag Rank 组件专属设置页  
**关联文件**:
- `api.ts` - 读取/保存 Tag Rank 组件开关
- `HomePage.tsx` - 根据组件状态决定是否显示 Tag Rank 搜索模式切换按钮
- `TagRankPage.tsx` - 接收首页带参跳转并自动执行 Tag Rank 搜索
- `TagRankAccessGate.tsx` - 未启用组件时作为统一跳转目标页入口
- `WorkshopPage.tsx` - 返回到创意工坊顶部组件设置区

**功能**:
- 控制首页是否显示 Tag Rank 搜索模式开关
- 通过组件总线事件通知首页刷新组件状态
- 让用户可以把首页搜索栏临时切换成 Tag Rank 搜索栏
- 返回/取消操作统一回到 `/workshop#workshop-component-settings`

**实现备注**:
- Tag Rank 搜索页和排行榜详情页都必须先通过组件开关校验，避免用户绕过首页入口直接访问

---

##### `TagRankAccessGate.tsx` ⭐ **新增**
**功能**: Tag Rank 页面访问门禁  
**关联文件**:
- `api.ts` - 读取当前用户组件状态
- `TagRankPage.tsx` - 受门禁保护的搜索页
- `LeaderboardDetailPage.tsx` - 受门禁保护的排行榜详情页
- `TagRankSettingsPage.tsx` - 用户点击提示后前往启用组件

**功能**:
- 在渲染 Tag Rank 页面主体前检查 `tagRank.enabled`
- 用户未启用组件时展示统一提示文案
- 提供直达组件设置页的按钮，方便立刻启用 Tag Rank 组件

**国际化**: ✅ 完整支持（components 模块）

---

#### 管理后台页面组（2个）

##### `AdminUsersPage.tsx`
**功能**: 内容管理后台  
**关联文件**:
- `api.ts` - 获取/删除用户、创意、排行榜
- `authContext.tsx` - 管理员权限验证

**权限**: 仅管理员可访问  
**标签页**: 用户、创意、排行榜  
**功能**:
- 搜索（用户名/邮箱/标题/标签）
- 删除（确认对话框）
- 分页

**国际化**: ✅ 完整支持（admin模块）

---

##### `FeedbackAdminPage.tsx`
**功能**: 反馈管理后台  
**关联文件**:
- `api.ts` - 获取反馈、更新状态

**权限**: 仅管理员可访问  
**功能**:
- 按类型筛选（Bug/建议）
- 按状态筛选（待处理/审核中/已采纳/已解决/已拒绝）
- 更新反馈状态
- 查看AI摘要
- 分页

**国际化**: ✅ 完整支持（admin模块）

---

### 🌍 5. 国际化资源

#### `client/src/locales/en.json`
**功能**: 英文翻译资源  
**使用**: 所有页面和组件  
**模块数**: 13个  
**翻译键**: 540个（v3.6）

**模块结构**:
```json
{
  "common": {...},        // 16键 - 通用词汇
  "nav": {...},           // 9键 - 导航
  "auth": {...},          // 76键 - 认证
  "idea": {...},          // 创意（含外链来源与图片上传相关文案）
  "comment": {...},       // 评论
  "aiReview": {...},      // 5键 - AI评审
  "admin": {...},         // 50键 - 管理
  "leaderboard": {...},   // 21键 - 排行榜
  "tagRank": {...},       // 15键 - 标签排行
  "notifications": {...}, // 19键 - 通知
  "profile": {...},       // 43键 - 用户资料
  "me": {...},            // 24键 - 个人中心
  "messages": {...},      // 34键 - 私信系统
  "company": {...}        // 4键 - 公司
}
```

**v3.1新增键** (2个):
- `comment.reply` - 回复按钮文本
- `comment.replyPlaceholder` - 回复输入框占位符
- `notifications.tabReplies` - "Replies"标签页
- `notifications.reply` - 回复通知文本

**v3.2新增键** (4个):
- `profile.deleteAccount` - 删除账号按钮文本
- `profile.deleteAccountConfirm` - 确认删除对话框标题
- `profile.deleteAccountWarning` - 删除警示文本
- `profile.deleteAccountButton` - 删除确认按钮文本
- `profile.accountDeleted` - 删除成功提示

**v3.3新增键** (10个):
- `idea.fromExternalSource` - "From External Source"复选框
- `idea.selectPlatform` - "Select Platform"下拉框
- `idea.platformUrl` - "External URL"输入框
- `idea.platformDetected` - "Detected: {name}"检测提示
- `idea.autoFetch` - "Auto Fetch"按钮
- `idea.autoFetchSuccess` - "Content fetched"成功提示
- `idea.autoFetchFailed` - "Failed to fetch"失败提示
- `idea.originalAuthor` - "Original Author"输入框
- `idea.viewOriginal` - "View Original"链接
- `idea.externalAuthor` - "Author:"标签

---

#### `client/src/locales/zh.json`
**功能**: 中文翻译资源  
**结构**: 与en.json完全对应  
**翻译键**: 540个（v3.6）

---

### 🛠️ 6. 工具函数

#### `client/src/utils/humanizeError.ts`
**功能**: 错误信息国际化和人性化  
**使用**: 所有页面的错误处理  
**关联文件**:
- `locales/*.json` - 错误码映射

**错误码处理**:
- `INVALID_CREDENTIALS` → "用户名或密码错误"
- `OTP_RESEND_COOLDOWN` → "请等待 X 秒后再重新发送"
- `UNAUTHORIZED` → "请先登录"
- `FORBIDDEN` → "您没有权限执行此操作"

---

#### `client/src/utils/safeNext.ts`
**功能**: 安全的URL重定向处理  
**使用**: 登录、注册、OAuth回调页面  
**逻辑**: 防止开放重定向漏洞，只允许相对路径

---

#### `client/src/utils/localIdeas.ts`
**功能**: 本地创意存储（IndexedDB）  
**使用**: `NewIdeaPage.tsx`, `IdeaDetailPage.tsx`, `MePage.tsx`  
**API**:
- `saveLocalIdea(idea)` - 保存本地创意
- `listLocalIdeas()` - 列出所有本地创意
- `deleteLocalIdea(id)` - 删除本地创意

---

#### `client/src/utils/platformConfig.ts`
**功能**: 外部平台配置和图标管理  
**使用**: `NewIdeaPage.tsx`, `EditIdeaPage.tsx`, `IdeaDetailPage.tsx`, `HomePage.tsx`  
**平台数**: 12个预设平台

**预设平台**:
```typescript
[
  { name: "Tieba", icon: "🏮", urlPattern: "tieba.baidu.com" },
  { name: "Zhihu", icon: "📘", urlPattern: "zhihu.com" },
  { name: "Xiaohongshu", icon: "📕", urlPattern: "xiaohongshu.com" },
  { name: "Weibo", icon: "🐦", urlPattern: "weibo.com" },
  { name: "Facebook", icon: "👥", urlPattern: "facebook.com" },
  { name: "Twitter", icon: "🐤", urlPattern: "twitter.com|x.com" },
  { name: "Reddit", icon: "🤖", urlPattern: "reddit.com" },
  { name: "Instagram", icon: "📷", urlPattern: "instagram.com" },
  { name: "YouTube", icon: "📹", urlPattern: "youtube.com" },
  { name: "TikTok", icon: "🎵", urlPattern: "tiktok.com|douyin.com" },
  { name: "LinkedIn", icon: "💼", urlPattern: "linkedin.com" },
  { name: "Other", icon: "🌐", urlPattern: "" }
]
```

**API**:
- `detectPlatformFromUrl(url)` - URL自动检测平台（正则匹配）
- `getPlatformIcon(platformName)` - 获取平台emoji图标
- `getPlatformByName(name)` - 按名称获取平台配置

**应用场景**:
1. NewIdeaPage/EditIdeaPage: 平台下拉选择器数据源
2. URL输入时自动检测平台并更新选择器
3. 详情页/列表页显示平台图标

---

### 🔧 7. 后端核心文件

#### `server/src/app.js`
**功能**: Express应用配置  
**中间件链**:
```
CORS → Body Parser → Session → Passport → 路由 → 错误处理
```

---

#### `server/src/models/`
**19个数据模型**（核心如下）:
- `User.js` - 用户（邮箱、用户名、角色、密码哈希）
- `Idea.js` - 创意（标题、内容、可见性、标签、AI评审、外部来源、链接备注、imageUrls）
- `Comment.js` - 评论（支持回复、imageUrls）
- `Like.js` - 点赞
- `Bookmark.js` - 收藏
- `Notification.js` - 通知（type 枚举含客服工单两类：SUPPORT_TICKET 给管理员、SUPPORT_REPLY 给用户；老师人格四类 TUTOR_RATING / TUTOR_COMMENT / TUTOR_REVIEW_DUE / TUTOR_DOC_UPDATED，deeplink 在 payload 里、写入只在 `tutorNotify.service`）
- `SupportFeedback.js` - AI 客服回答的 👍/👎，连问题与回答原文一起存（差评是改知识库的线索），管理员 `GET /api/admin/support/feedback` 看
- `SupportTicket.js` - 客服工单：用户在 App「AI 客服」点「转人工」时的对话快照 + AI 归纳的标题/摘要/分类 + 人工与用户的后续往来；私有对象（只有本人与管理员可见），状态机 open → in_progress → resolved/closed 只允许管理员推进
- `SafetyReferralStat.js` - 危机转介的**匿名**计数（day + scene + trigger + region → count）。加州 SB 243 §22603 从 2027-07-01 起要报「发出转介多少次」，且报告不得含用户标识 —— 所以这张表里永远不能出现 user / thread / ip / 原文，有测试盯着字段集合
- `TakedownRequest.js` - **NCII 移除请求**（TAKE IT DOWN Act §3）：免登录提交，`dueAt = receivedAt + 48h` 由 pre hook 推导（不接受调用方传值），`removed[]` 记下实际移除了哪些（含已知相同副本）。**不随删号级联清掉、不设 TTL**：它是我们「在 48 小时内处理过」的唯一证据
- `ChatThread.js` - 数字人对话的一个会话（scene = companion 首页陪聊 | support App 客服，两边互不可见）：标题、原子序号 `seq`、`lastActiveAt`（保留期从这里算：陪聊 180 天、客服 30 天，惰性清扫）、滚动摘要 `summary`（≤600 字；`coversUntilSeq` = 摘要覆盖到哪条，是提纯的提交点）、上下文计量 `stats`（上一轮接口 usage，没给就用校准估算 / 估算校准系数 calibK / 连续提纯失败次数 / 提纯租约 `compacting` + `compactingAt`，5 分钟过期）
- `ChatMessage.js` - 会话里的一条消息：`displayText`（给人看，剥掉演出标签）与 `modelText`（模型原文，带标签，发给模型的历史用它）；`compacted` = 已提纯进摘要、不再发给模型但原文保留给用户翻看；`kind=divider` 是「已整理前 N 轮」分隔提示；`partial` = 回复中途断开存下的半截
- `ChatMemory.js` - 「小梦记得的事」（事实卡）：陪聊跨会话、客服只在本会话内（`sourceThreads`）；可编辑 / 回退上一版 / 置顶 / 删除；删会话时从它提炼的卡一并硬删；不做 TTL
- `ChatUsageLog.js` - 每次调模型的 token 用量（只有数字：prompt / completion / 缓存命中 / 未命中 / 推理），kind = reply | compact；Mongo TTL 180 天
- `DeletionLog.js` - 用户主动删除过什么（只存 ID，TTL 400 天）：备份恢复后按它重放删除，被删的东西不复活
- `CompanionSetting.js` - 每个用户给数字人（官网看板娘 + App 客服，同一形象）做的三项选择：persona（人格市场）/ model（Live2D 模型市场，null = 官方内置）/ voice（豆包音频覆盖：单音色 `voiceId` 或声音市场的混音配方 `mix` + 来源 `templateId`）。persona / model 只存 id 不存快照，被删/取消分享读取时静默回退；voice 的混音配方是**快照**（模板被删只把 `templateId` 置 null，嗓子不变）。`voiceSettingsSchema` / `voiceMixEntrySchema` 子文档被 `Persona.voice` / `Live2dModel.voice` / `VoiceTemplate.recipe` 复用；与 `PersonaEquip`（Arena 发言风格）是两回事
- `Live2dModel.js` - Live2D 模型市场条目：解压目录与入口 model3.json（相对 uploads/ 的路径，对外 URL 按请求 host 现拼）、推荐人格（引用 Persona）、推荐嗓子（voice）、shared、stats(view/download/like)
- `Live2dModelInstall.js` / `Live2dModelLike.js` - 模型的收藏下载 / 点赞关系，{user,model} 唯一索引，与 PersonaInstall/PersonaLike 同款
- `VoiceTemplate.js` - **声音市场**的混音模板：1～3 味豆包 1.0 音色（`config/voices.js` 的 `MIXABLE_VOICES`，23 个验证过能出声的）按权重调一把嗓子（`recipe` 归一化：和 = 1、三位小数）+ rate / pitch / instruct / expressive、shared、stats(use/like)。「使用」是**快照**语义：配方复制进引用方的 voice，只留 `templateId` 标来源，作者改 / 删都不影响已使用的人
- `VoiceTemplateLike.js` - 声音模板点赞关系，{user,template} 唯一索引
- `GenTaskCharge.js` - **一发受理了的生成任务的账**（2026-10-07，失败退款的底账，`services/taskRefund`）：一个上游任务号一行（`{provider, taskId}` 唯一；provider ark / minimax，kind video / draft / draftFinal / 3d / blockout / minimax —— MiniMax H3 记 `video`，真人档才是 `minimax`）；实扣 `charged` + 从哪两桶扣的 `took{plan,addon}` + 管理员免单 `free` + MiniMax 的 `region` + MiniMax 的接口版本 `api`（`"v2"` = H3，没有 = v1 真人档，2026-10-26；结局怎么认、清扫器去哪问都按它分；部分索引 `{api, createdAt}` 只收 V2 的行，给并发闸数）；状态机 `open → claimed → refunded`（或 settled / skipped / lost），每一步条件原子更新；`notified` = 退款之后的收尾（钉白模取件单 / 发通知）做完没有；**TTL 只挂在终态上**（`purgeAt` = 结局 + 30 天）—— open / claimed 的行绝不被 Mongo 悄悄删掉
- `NarrationFreeUsage.js` - 剪辑页配音免费额度的计数器（2026-10-08，`services/narrationFree`）：一行 = 一个账号一个 UTC 日已经占掉几个字符（`{userId, day}` 唯一索引，额度的「够才加」靠在它上面做条件 upsert —— 不数流水：先查再放冲得破上限、在途的那几发也数不到）；`expireAt` TTL 3 天。只是计数器不是账，对账看 `TokenLedger` 的 `narration_free`
- `ArkImageGroup.js` - 一组「组图」出图任务（`services/arkImageGroup`）：model（客户端发来的 id）/ upstreamModel（真发给方舟的接班型号，只为对账、不回给客户端，2026-10-10）/ images（index = 第几个镜头，被审核拦下的那一张不在里面）/ failures / prepaid / took（预扣从哪两桶扣的，一张没拿到时按它原样全退）/ charged / interrupted；`{userId}` 在 `status: "running"` 上的**部分唯一索引** = 同一个人同时只画一组（并发两发只有一发建得出来、输的那一发一分钱没动）；48h TTL（方舟链接 24 小时失效）
- `Interest.js` - 公司兴趣表达
- `OtpToken.js` - 邮箱验证码（2026-12-02 加 `emailId`：发信那一拍记下 Resend 回包的邮件 id，webhook 按它回连；`deliveryFailed`：webhook 报 bounced 时置真，客户端提示「邮件可能没收到，点此重发」）
- `EmailEvent.js` - **Resend 邮件事件**（2026-12-02，集合 `emailEvents`）：`{ emailId, to[], subject, event, bounceType, reason, createdAt }` 一行 = 一封邮件的某一类事件；`(emailId, event)` 唯一索引 = 幂等键。★ 只存事件元数据，**不落邮件正文 / HTML / 验证码**；`bounceType` 是 `Permanent/Suppressed` 这种 type/subType 拼接
- `AiJob.js` - AI评审任务队列
- `PointsLedger.js` - 虚拟点数账本（只追加的记账分录；`user:null` = 悬赏托管账户）
- `BranchVideo.js` - 分支视频作品（ideahub-app「卡片工坊」发布的成片）。2026-09-07 加三个字段：`revision`（回炉次数，同时是**乐观并发的唯一支点**）、`revisedAt`、`assetUrls`（这条作品占用的全部云端地址，摊平成带索引的数组，供 in-use 反查 —— `branchTree.nodes` 是 Map，按点号路径查永远拿到空）
- `BranchProject.js` - 已发布作品的「工坊工程」（画布快照，回炉重做用），按 `video` 唯一。**独立集合**（不挂在 BranchVideo 上：那三条读路径都是无投影 lean，挂上去每页要多搬 12~50 份画布，而补 `.select()` 就是同一条规则写三处）；**不加 TTL**（用户资产不是任务行）；`canvas` 里不许出现 `data:` / `idb:` / 方舟临时地址（PUT 的 zod 与客户端断言两道门）。⚠ `videoRevision`（这份画布描述的是哪一版）**只能靠 `putProject` 往前走**，回炉成功时只把 `stale` 置真 —— 替一份还没换的画布盖章说"我是新版"会把「陈旧画布」这一档唯一的检出信号抹掉

---
- `GameRoom.js` - **工坊对局的一间房**（`gamerooms`，2026-11-23，G5 联机的第一块：HTTP 轮询版；当天接上回合引擎）。`code`（6 位房号，字符集去掉 I/O/0/1）**唯一索引 = 建房的并发闸**（撞码 → E11000 → service 换个码重来）、`mode`（match4/match8/custom）、`seats`、`hostId`、`status`（waiting → playing → closed）、`members[{userId, ready, hp, joinedAt}]`（**数组顺序就是座位**，`seat` 是派生量不落库 —— 存成字段就要在有人离开时重排，两处写库必然漂移；`hp` 开局 100、0 = 淘汰，不另存 eliminated 布尔）、`rounds[]`（**回合历史**：`{round, phase, entries[], likes[], votes[], settlement}`；当前回合 = 最后一条，不另存指针；点赞 / 投票存**回合上**而不是作品上，因为「一人一条一次」要写进同一条原子更新的条件）+ `origin`（create/match）、`startedAt`。★ `rounds[].entries[]` 每条有 `entryId`（ObjectId，2026-11-24 为举报 `game-entry` 加：首次交片生成、覆盖提交**不变**；服务层判定的，不是 schema default 每次生成），并加索引 `{ "rounds.entries.entryId": 1 }`（举报受理 / 管理端现查按它找靶子 —— 单键、路径穿过两层数组）。索引 `{status, lastSeenAt}`（懒清理按状态给两种寿命）+ `{ "members.userId": 1 }`（一人一间）。**只存 ObjectId，不存用户名 / 邮箱**（快照里现拼）。★★ 有 `lastSeenAt` 与 `updatedAt` 两个时间：`updatedAt` 是最后一次**状态变化**（给界面看），`lastSeenAt` 是最后一次**有人在看**（成员轮询会续命，过期判它；续命那一下 `timestamps:false`，免得把 updatedAt 也改了）。**不设 Mongo TTL**（删不掉「0 个人的房」，也没法按状态分寿命）。★ 回合数据**内嵌**不另开集合（≤8 人 × 几十 KB；删房间 = 回合数据一起没，不需要第二处级联）。2026-11-24 加 `visibility`（public/private，**缺省 private**；老房间缺这一格读时按 private，不写迁移 —— 判据只有 `visibilityOf` 一处）与 `spectators[{userId, joinedAt}]`（**观众席**：不占座、没有 ready/hp、不参与回合三个汇总数，上限 20，与 members 互斥；房间过期删整份文档 = 观众行一起没），索引 `{visibility, status, createdAt:-1}`（公开房大厅固定查询）
- `GameQueue.js` - **工坊对局的匹配队列**（`gamequeues`，2026-11-23）：一行 = 一个人（`userId` 唯一 = 并发进队的锁，也保证「同时只能在一个池子里」）。`mode`（match4/match8）、`status`（waiting → matched）、`enqueuedAt`（排队顺序，**续队不动它**）、`lastSeenAt`（心跳，90 秒没续就算人走了）、`matchedAt` / `roomId` / `code`。★ 撮合成功**不删这一行**：撮合发生在别人的请求里，删了本人就把房号错过了（客户端读 `matched` + `code`，`DELETE /api/game/queue` 是显式收尾，10 分钟撮合寿命后懒清理）。索引 `{mode, status, enqueuedAt}`（撮合按排队顺序取前 N 个）+ `{status, lastSeenAt}`（过期扫）

---
- `TutorCourse.js` / `TutorMaterial.js` / `TutorChunk.js` / `TutorDoc.js` / `TutorRun.js` / `TutorTurn.js` / `TutorRevision.js` / `TutorExport.js` / `TutorJob.js` / `TutorUsage.js` - **老师人格（tutor，2026-09-28 从 tutor 仓移植）**：课程（永不发布）/ 教材（{course, sha} 唯一，原件在 Cloudinary raw）/ 块级文本（一页一条，永不进导出件）/ 头文档（一门课一条、可变，= 自用件 persona.md）/ 学习过程（{course, user} 唯一，progress 只由 core/session/progress.js 的 advance 写）/ 轮次（{run, seq} 唯一）/ 修订记录（append-only）/ 导出留痕（≥180 天）/ 生成作业（partial unique：一门课同时一个未完成）/ 模型用量账本（只有数字，TTL 180 天）。ER 见 tutor 仓 docs/05 §3。
- `TutorRelease.js` - 老师人格的**发布版**快照（M2，2026-09-28）：`{persona, version}` 唯一、不可变；`doc` 是 market 口径（② 只种子、学生问答不带、③ 状态列清空，与导出发布件同一份实现）+ 渲染后的 `text` / `sha256` / `produceId`；`Persona.currentDoc` 指向最新一条，「开始跟这位老师学」从它复制。`TutorCourse` 多 `sourcePersona / sourceRelease / sourceVersion`（从市场开出来的课指向那位老师）。
- `TutorReferral.js` - 引流位度量（M3，2026-09-29）：各入口 `?from=` 落到 /tutor 记一行，`{day, from, subject}` 唯一（同一主体同一来源每天一条）、90 天 TTL、游客只存 IP 指纹；只记不奖励，写入只在 `tutorMetrics.service`
- `TutorRating.js` - 老师人格的评分（M2 后半，2026-09-29；全仓第一张 1~5 星表）：`{user, persona}` 唯一 = 一人一票可改；`Persona.stats.ratingAvg / ratingCount` 由本表按星 aggregate 重算回写（不 $inc）；能不能评在 `core/publish/rating.canRate` 一处。`TutorRun` 多 `nextReviewAt`（回访到期扫表键，索引）/ `reviewNotifiedAt` / `archived`（合并新版归档的阶段），`TutorCourse` 多 `mergedAt`。

#### `server/src/controllers/`
**17个控制器**（核心如下）:
- `auth.controller.js` - 登录、注册
- `authOtp.controller.js` - 邮箱验证码
- `guest.controller.js` - 游客账号（2026-11-29）：`POST /api/auth/guest` 幂等建号/续期、`upgrade/start` 发码、`upgrade/verify` 原地升级（**同一个 `_id`**，旧 token 作废、补注册点数）
- `ideas.controller.js` - 创意CRUD
- `ideaInteractions.controller.js` - 点赞、评论、收藏（含评论图片）
- `interest.controller.js` - 公司兴趣
- `notifications.controller.js` - 通知
- `messages.controller.js` - 私信与请求处理
- `aiReview.controller.js` - AI评审
- `aiJobs.controller.js` - AI任务查询
- `admin.controller.js` - 管理后台
- `scraper.controller.js` - 外部内容抓取
- `workshop.controller.js` - 工坊模板、评论、AI 改版与应用
- `branchVideo.controller.js` - 分支视频作品：列表/发布/详情/删除/播放/点赞/收藏/评论/弹幕，以及 **PATCH 的两条分支**（改壳 vs 回炉重做）。回炉那条：作者本人 + **版次预检**（花钱之前挡掉必然失败的那一发）+ 乐观并发（`revision`）+ 逐键转存（`transferAssetsFor` 只处理请求里真的带了的键，`branchTree: null` / 空 `deck` 翻成 `$unset`）+ 资产差量回收（带 `assetInUseByOthers` 反查；409 时把本次新转存的地址也交给清扫器）+ 清空该作品弹幕 + 给收藏者发 `BRANCH_REVISED` + 把工程标 `stale`。改壳那条：`normalizeLinkOnly`（与回炉共用的唯一实现）+ **改封面时重算 `assetUrls`**
- `branchProject.controller.js` - 工坊工程读/写/删（`putProject` / `getProject` / `deleteProject` / `listProjects`）。只有作者能碰；`bytes` 服务端自己量；配额 100 条 / 50MB **不自动淘汰**（超了整句拒）

---
- `tutor.controller.js` - 老师人格全部端点的控制器：每个入口先 `CourseCtx.load(courseId, req.user)`（不是本人的课 404），再交给 tutor*.service；契约见 docs/api-contract.md「老师人格（tutor）」。

#### `server/src/routes/`
**16个路由模块**:
- `health.routes.js` - 健康检查
- `auth.routes.js` - 邮箱密码认证、当前用户状态、登录能力探测、已登录设密码；2026-11-29 起同前缀下还有游客登录 `POST /guest` 与升级绑定 `POST /guest/upgrade/{start,verify}`（IP + 设备键 / 账号两级限流）
- `authOtp.routes.js` - OTP验证；2026-12-02 起多一条 `GET /email/otp/status?requestId=`（发码回退状态：只回 `{ deliveryFailed }`，按 requestId 查、不按邮箱查）
- `webhooks.routes.js` - **第三方服务端回调**（2026-12-02）：`POST /api/webhooks/resend` 接 Resend 邮件事件。免登录，安全全压在 Svix 验签上（缺 secret 503 / 签名错 401）；原始字节由 `app.js` 在全局 `express.json()` 之前挂的 `express.raw` 提供。业务逻辑在 `services/resendWebhook.service.js`
- `oauth.routes.js` - OAuth（登录 + 显式第三方账号绑定/解绑；不再按 email 自动并号；**2026-10-15** 发起时 `?state=` 带的 App 一次性 state（8～128 位 URL 安全字符，不合形状当没带）签进 OAuth state 的 `app` 字段，成功 / 失败的回跳都回带 `state=`（网页 `/oauth/callback?…` 与深链 `ideahub://oauth?…` 两种落点），App 对不上就丢 —— 手机上任何 App 都发得出 `ideahub://oauth?token=…` 换掉登录态；**2026-10-19** 起 Google / GitHub 回调不再用写死的 `failureRedirect`（它不看 state，App 发起的失败只能落官网），改用 passport 自定义回调 `oauthCallback`：取消授权 / provider 报错 / 换 token 失败 / 我们的 state 过期都从 `failBack` 一处出去 —— 签名对（含过期）且签进去的 next 是 App 深链的回 `ideahub://oauth?error=oauth_failed&…&state=<app>`，网页发起的与签名不对的照旧经 `/oauth/fail` 落官网、不回带；**2026-10-20** 签进 state 的 provider 与回调那一家对不上（`stateFromOtherProvider`）= 不是这一跳的 state：失败不回 App、成功不登录不绑定，没写 provider 的照旧认；GitHub 坏 code 那种「换 token 回 2xx 却没有 access_token」的裸 Error（`isNoAccessTokenError`，只认 passport-oauth2 那一句）只记一行、不落堆栈）
- `clientEvents.routes.js` - **App 自报的客户端事件**（2026-10-15）：`POST /api/client-events { kind: render-error|unhandled-rejection|update-failed|idb-dataloss|boot-blocked, version, where?, name? }` → 204；免登录（白屏与开机被拦发生在登录之前）、按 IP 10 次/分钟（429）、**只写一行 `[client-event]` 日志**（控制字符剥掉），不落库、不读账号、不做判断（与 `X-App-Version` 同一条纪律）—— 2.51～2.55 的白屏发了五天服务端零痕迹；`GET /api/ark/health` 的 `clientEvents: true` 是能力位，App 见不到就不发
- `videoZone.routes.js` - **出片地区**（2026-10-26）：`GET /api/video/zone` → `{ ok, v: 1, zone: cn|intl|blocked, country, providers, gate }`；免登录（optionalAuth，开机就要问、在登录之前）、`Cache-Control: no-store`（地区跟着出口 IP 走，开关 VPN 会在会话中途变）、限流约 60 次/分钟（登录按账号、游客按 IP —— 不用 aiRateLimit：它对游客回 null = 不限）；`providers` = 此刻对这个请求放行哪几家，**跟着 gate 走**（`config/videoRegion.offeredProviders`：on = 政策 `ZONE_UPSTREAMS` ∩ 这台服务器接着的上游，MiniMax 连站一起算、海外只准国际站；off / observe = 配了的全部几家、不看地区），App 只照它摆档；`/api/ark/health` 的 `videoZone: true` 是能力位（只放「有没有」，不放地区本身）；`minimax` 一个名字管 MiniMax 的全部出片（真人档 + H3 三档，同一个站、门禁同一个答案），App 摆 H3 三档 = `providers` 有 `minimax` **且** `/api/ark/health` 的 `minimaxV2` 为真（2026-10-26；不在这个回包里另报一位 minimaxV2）
- `ideas.routes.js` - 创意
- `me.routes.js` - 个人中心（含 `GET /points` 余额、`GET /points/ledger` 点数流水、
  `POST /accept-terms` 用户协议同意留痕——写 `User.termsAcceptedVersion/At`，
  读走 `GET /api/auth/me`；契约细节见 app 仓 `docs/api-contract.md`「用户协议同意留痕」）
- `company.routes.js` - 公司
- `messages.routes.js` - 私信与会话请求
- `notifications.routes.js` - 通知
- `aiJobs.routes.js` - AI任务
- `admin.routes.js` - 管理
- `tagRank.routes.js` - 标签排行榜
- `scraper.routes.js` - 外部内容抓取
- `uploads.routes.js` - 内容图片上传
- `users.routes.js` - 用户资料与关注关系
- `workshop.routes.js` - 工坊模板市场、编辑与全站 AI 改版
- `minimax.routes.js` - MiniMax 出片代理，两套接口：① 真人视频档（海螺 2.3，v1：`POST /video`、`GET /video/:taskId`、`GET /file/:fileId`；按发计价 `MINIMAX_FLAT_COST`；字段白名单外的丢弃、上游 200 + base_resp 原样透传）；② **MiniMax H3**（V2，2026-10-26，海外的「草稿 / 高清 / 电影级」：`POST /v2/video`、`GET /v2/video/:taskId`、`GET /video-tasks`（App 重启之后取回用的登记列表）；按秒计价 `MINIMAX_SEC_COST`；只在国际站开，否则 501 `MINIMAX_V2_OFF`）。V2 的请求体按 `schemas/minimaxV2.schemas.js` 校验并**重建**（名单外的整句 400）、扣费之前先用同一个 `arkGateway.regionGate` 预检地区（门禁 on 时受制裁地区在并发闸之前就回 403 `REGION_UNAVAILABLE`）、再过按人的并发闸（同一个人在跑的 + 本进程在建的 ≥ 4 → 429 `IN_FLIGHT_LIMIT`）再过全站并发闸（库里在跑的 + 本进程在建的 ≥ 25 → 503 `UPSTREAM_BUSY`；「在跑」= 账 open 且上游没明说过失败，判据 `taskRefund.v2RunningFilter`）、受理后在 `ArkVideoTask` 登记一条（`provider: "minimax"`，`costTokens` 记实扣、管理员免单 0）、上游拒绝换成我们自己的码（上游 401 / 402 原样回去会被 App 当成登录过期 / 余额不足）、查询只给任务的主人看、看见 failed / cancelled 按原桶退回；v1 的查询（不查归属）拒账上记着是 H3 的任务号（404）。查询的归属：账上有 H3 那一行看账，没有看取回登记，两样都没有 404（2026-10-26 终审）；没付过钱的人带图 → 403 `PLAN_REQUIRED` + `freeTextOnly`（`tokens.MINIMAX_V2_FREE_TEXT_ONLY`）；请求体 ≤ 1MB（`app.js` 在 `/api/minimax` 的大 body 之前挂小解析器）。两套都走 `arkGateway.chargedArkCall`（按效果上谁先拒人：在册 → 出片地区门禁 → 冻结 / 套餐 / 日上限 → 原子扣 → 转发 → 没受理退）。没配 key 全部 501
- `runway.routes.js` - 真人视频档供应商代理（Runway image_to_video）。同上；contentModeration 由服务端钉死不透传（合规决定，见文件头）
- `branchProject.routes.js` - 已发布作品的「工坊工程」（画布快照），同一个 `/api/branch` base，路径全在 `/projects` 下：`GET /projects`（只回元信息，**绝不回 canvas**）、`GET|PUT|DELETE /projects/by-video/:videoId`（PUT 限流 12/分钟 `branch:project`）。四条全部 requireAuth + 仅作者
- `companion.routes.js` - 首页看板娘数字人（**含自伤危机协议**：输入命中不调模型直接回求助卡、输出侧守卫、`notice` 身份告知、`PUT /consent` 首次同意、`config.safety`）：`GET /config` 游客探测（有没有 AI/TTS、叫什么；登录用户还带自己的 `persona` / `model` / `voiceSettings` 解析结果），`GET|PUT /settings` 数字人三项选择（人格市场的人格 / Live2D 模型市场的模型 / 豆包音频覆盖；人格要能选用：公开或自己的，付费需已购，否则 403 带 `details.reason`），`POST /chat` 登录 + 按用户限流的 **SSE 流式对话**——LLM 按「一句一组 `[情绪][face:x][action:y]` 标签」输出，服务端逐句切分、解析标签后以 `sentence` 事件下发（含给 `/api/tts` 用的情绪参数），前端按句合成语音并切表情/动作。客户端断开即 abort 上游，不白烧 token。**2026-09-18 起**请求体可以是 `{ message, threadId? }`（历史由服务端持有，见 `chatMemory.service`；先发 `thread` 事件，`done` 带 `threadId` 与 `context` 用量），旧写法 `{ messages[] }` 保留给已发布的客户端（不落库）
- `support.routes.js` - App「AI 客服」。**2026-09-25 起同样接了自伤危机协议**（它是 Google Play 上唯一的通用对话入口，同一位看板娘、同一套人格，而「纯客服豁免」还没拍板）：输入命中不调模型直接回求助卡、输出逐句 + 整段复查、接守卫后不再发未经检查的 `token` 事件。（一个文件导出 publicRouter + adminRouter）：`GET /api/support/config`（登录用户同样带 `persona` / `model` / `voiceSettings`，与官网看板娘共用同一份 CompanionSetting）、`POST /api/support/chat`（SSE，请求体与事件都与 companion 相同——含 2026-09-18 起的 `{ message, threadId? }` 按会话写法，多一个 `handoff`——模型在回复开头写 `[handoff:类别]` 即转人工判定；存进历史的原文剥掉 handoff 标记）、`POST /api/support/tickets`（建单 → 通知所有管理员 + 邮件，10 分钟内复用）、`GET /tickets/mine`、`POST /tickets/:id/messages`；管理员 `/api/admin/support/tickets` 列表/详情/回复/改状态（回复与结单会给用户发 SUPPORT_REPLY 通知 + 邮件）。通知与邮件都是尽力而为，失败不影响 201；`POST /feedback` 满意度、管理员 `GET /feedback?rating=`
- `takedown.routes.js` - NCII 移除：`POST /api/takedown`（**免登录**，按 IP 10 次/小时）+ `/api/admin/takedown`（列表 / `:id/scan` 副本检索 / `:id` 处置）。★ 与站内举报是两条通道：举报要登录、指向站内对象；这条免登录、只要一个链接，且有 48 小时法定时限
- `companion.routes.js` - 首页看板娘数字人：`GET /config` 游客探测（有没有 AI/TTS、叫什么；登录用户还带自己的 `persona` / `model` / `voiceSettings` 解析结果），`GET|PUT /settings` 数字人三项选择（人格市场的人格 / Live2D 模型市场的模型 / 豆包音频覆盖；人格要能选用：公开或自己的，付费需已购，否则 403 带 `details.reason`），`POST /chat` 登录 + 按用户限流的 **SSE 流式对话**——LLM 按「一句一组 `[情绪][face:x][action:y]` 标签」输出，服务端逐句切分、解析标签后以 `sentence` 事件下发（含给 `/api/tts` 用的情绪参数），前端按句合成语音并切表情/动作。客户端断开即 abort 上游，不白烧 token。**2026-09-18 起**请求体可以是 `{ message, threadId? }`（历史由服务端持有，见 `chatMemory.service`；先发 `thread` 事件，`done` 带 `threadId` 与 `context` 用量），旧写法 `{ messages[] }` 保留给已发布的客户端（不落库）
- `support.routes.js` - App「AI 客服」（一个文件导出 publicRouter + adminRouter）：`GET /api/support/config`（登录用户同样带 `persona` / `model` / `voiceSettings`，与官网看板娘共用同一份 CompanionSetting）、`POST /api/support/chat`（SSE，请求体与事件都与 companion 相同——含 2026-09-18 起的 `{ message, threadId? }` 按会话写法，多一个 `handoff`——模型在回复开头写 `[handoff:类别]` 即转人工判定；存进历史的原文剥掉 handoff 标记）、`POST /api/support/tickets`（建单 → 通知所有管理员 + 邮件，10 分钟内复用）、`GET /tickets/mine`、`POST /tickets/:id/messages`；管理员 `/api/admin/support/tickets` 列表/详情/回复/改状态（回复与结单会给用户发 SUPPORT_REPLY 通知 + 邮件）。通知与邮件都是尽力而为，失败不影响 201；`POST /feedback` 满意度、管理员 `GET /feedback?rating=`
- `asr.routes.js` - 语音识别代理（火山 openspeech「大模型录音文件识别·极速版」，resource `volc.bigasr.auc_turbo`，与 TTS 同一把 key 但商品要单独开通）：`POST /api/asr` 收音频二进制（自己 express.raw 6MB，不占全局 1MB JSON 阈值）→ `{ text, durationMs }`；识别结果不落库不留音频
- `tts.routes.js` - 豆包语音合成代理（openspeech V3 SSE），base `/api/tts`：`GET /health`（配没配 key）、`GET /voices`（`{ voices: 2.0 目录(每条 generation:"2.0"/mixable:false), mixable: 23 个 1.0 可混音音色(id/name/gender/generation:"1.0"/mixable:true), defaultVoiceId, maxMixVoices: 3 }`，数据源 `config/voices.js`）、`POST /`（登录 + 30 次/分钟；`mix` 同时接受 `[{ id, w }]`（老）与 `[{ voiceId, weight }]`（VoiceSettings.mix），≤3 味、权重归一到和 = 1，走 `custom_mix_bigtts` + `seed-tts-1.0`；单音色按 uranus 与否选 seed-tts-2.0 / 1.0，`instruct` 只对 2.0 生效；**按字计费**走 `billing.chargedCall`，唯独 `purpose:"cut-narration"`（剪辑页旁白，2026-10-08）不扣钱、走每天限量的免费额度（`services/narrationFree`，用完 429 `NARRATION_DAILY_LIMIT`，只收「只念字」的形状，出了声落一笔 `narration_free`）；`GET /voices` 带能力位 `narrationFree: { dailyChars }`）
- `gameRoom.routes.js` - **工坊对局的房间与匹配 + 回合引擎**（2026-11-23，挂 `/api/game`，与游戏券共用前缀、路径不重叠）：`POST /game/rooms`（建房，201）、`POST /game/rooms/join`、`GET /game/rooms/:code`（快照，成员带 `hp`）、`POST /game/rooms/:code/leave|ready|start|kick`、`POST|GET|DELETE /game/queue`（进队续队 / 状态 / 离队）；回合引擎十条 `POST /game/rooms/:code/rounds/start|entries|phase|like|vote|settle|next` + `GET /game/rooms/:code/rounds/current`、`GET /game/rooms/:code/rounds/history`（2026-11-24：历史回合 + 战绩，只读、全部回合按 round 升序） + 回合间事件 `GET /game/rooms/:code/rounds/events` / `POST /game/rooms/:code/rounds/events/choice`（快照带 `state` / `winners` / `finishedAt`）。★ 交片 / 回合快照的 `entries[]` 带 `entryId`（2026-11-24：举报 `game-entry` 的 targetId，首次交片生成、覆盖提交不变）。**判定都在 `services/gameRoom.service` / `gameRound.service`**，路由只做四件事：`GAME_ROOMS=off` 的 503 闸（只挂 `/rooms` 与 `/queue` 两个前缀 —— 光秃秃的 `router.use` 会把同前缀的 `GET /api/game/tickets` 一起 503 掉）、`GAME_ROUNDS=off` 的 503 闸（只挂 `/rooms/:code/rounds`）、`GAME_EVENTS_API=off` 的 503 闸（只挂 `/rooms/:code/rounds/events`，与回合闸分开 —— 事件出问题不关上整局）、`GAME_HISTORY=off` 的 503 闸（只挂 `/rooms/:code/rounds/history`，注册在回合闸**之后** —— 只关历史不影响其余回合端点）、限流（快照 / 回合快照 / 历史回合 240/分钟因为是轮询；动作 120；进队 120；建房 20；进房 / 离队 30）、把 `{ok:false, status, code, message}` 照原样回出去。★ 轮询 + SSE 推送（2026-11-23）：`GET /game/rooms/:code/stream` 一条长连接收 snapshot / update / ping / error / end；推送**有 Redis 时跨实例**（2026-11-24：`services/gameRoomBus` 走 pub/sub，A 实例的写能推到连在 B 实例上的客户端），没有 Redis / 连不上时退回进程内，那段时间轮询端点是唯一退路（`/api/ark/health` 的 `gameRoomStreamShared` 报这件事）。所有写路由统一经 `replyWrite` → `bumpRoom`（**唯一 emit 口**，失败不推；`next` 的 `GAME_OVER` 例外 —— 它落了 `over`）。★ SSE 那条路注册在 `GAME_ROOMS` 闸**之前**（总开关关着时也要回 `event: error` 的 `GAME_ROOMS_OFF`，而不是 JSON 503）—— 处理器自己判开关；鉴权在同一条路由上把 `?token=` 搬进 `Authorization` 头（只在这一条路上，不改全局 auth）。2026-11-24 加**公开房列表与观战**：`POST /game/rooms` 建房体多一位 `visibility`（缺省 private）、`GET /game/rooms`（公开房列表，只列 public，`?visibility&state&mode&page&limit`；`GAME_PUBLIC_ROOMS=off` 闸 → 503 `GAME_PUBLIC_ROOMS_OFF`）、`POST /game/rooms/:code/spectate|spectate/leave`（进 / 出观众席，不占座；`GAME_SPECTATORS=off` 闸 → 503 `GAME_SPECTATORS_OFF`）—— 两道新闸都注册在 `GAME_ROOMS` 总闸**之后**；观战进 / 出**不走** `replyWrite`（观众人数变化不广播，下一次轮询刷新）
- `voiceTemplate.routes.js` - **声音市场**（豆包 1.0 混音模板），base `/api/voice-templates`：广场列表（`?page&limit(≤40)&sort=new|hot&q&scope=all|mine` → `{ templates, total, page, limit, totalPages }`，all = 已分享、mine 未登录 401）、详情（私有非作者 403）、创建（登录 + 按用户 10 次/分钟；`{ name(1..60), description?(≤300), recipe[1..3]{voiceId,weight}, rate?, pitch?, instruct?, expressive?, shared? }`，recipe 只收 `MIXABLE_VOICES`，2.0 进来 400 且 message 说明只能混 1.0）、作者改 / 删（删除连点赞一起删，引用它的数字人设置 / 人格 / 模型只把 `templateId` 置 null、配方快照保留）、`POST /:id/like` → `{ liked, likeCount }`、`POST /:id/use` → `{ useCount }`（前端应用模板时调一次）。载荷 `VoiceTemplate = { _id, author{_id,username}, name, description, recipe, rate, pitch, instruct, expressive, shared, stats{useCount,likeCount}, liked, isOwner, createdAt, updatedAt, voice }`，其中 `voice` 是由 recipe/rate/pitch/instruct 拼好、`templateId=_id` 的 VoiceSettings 快照，前端直接塞进 `settings.voice`
- `chatThreads.routes.js` - 数字人对话的会话与记忆（陪聊 + 客服共用，base `/api/chat`，全部需登录、只碰自己的）：`GET /threads?scene=` 会话列表（带 context 用量）、`GET /threads/:id/messages?before=&limit=` 翻历史、`POST /threads/:id/compact {focus?}` 手动「整理记忆」（调模型，按用户 5 次/分钟；正在整理 409、会话已删 404、失败 502）、`DELETE /threads/:id` / `DELETE /threads?scene=`（硬删，连带从它提炼的记忆卡）、`GET|DELETE /memories?scene=`、`PATCH /memories/:id {text?, pinned?}`、`POST /memories/:id/revert`、`DELETE /memories/:id`
- `live2dModel.routes.js` - **Live2D 模型市场**（数字人套装 = 模型包 + 推荐人格 + 推荐嗓子），base `/api/live2d-models`：广场列表（sort=new|hot、q、tag、scope=all|installed|mine；第一页最前面是固定 id `official-mascot` 的官方内置条目，modelJsonUrl 留空 = 前端用自己打包的看板娘）、详情、上传（multipart：`bundle` zip ≤25MB + name/description/coverImageUrl/tags/shared/personaId/voice(JSON)，按用户 5 次/分钟）、作者改/删（删除连解压目录、收藏、点赞一起删，正在用它的用户回到官方）、收藏下载、点赞。解压白名单 / zip-bomb 记账 / model3.json 校验（只认 Cubism 4；引用的每个文件都必须在包里 —— **2026-10-15** 起连动作 / 表情 / 物理 / 姿势 / cdi3 / 用户数据 / 声音的引用一起查，外链 / `//` / 绝对路径 / 出包整句 400）在 `services/live2dBundle.service.js`，与 `/api/me/components/live2d/upload` 同一份；产物落在 `uploads/live2d-market/<uid>/`；**2026-09-05 创作中心**：`POST /inspect`（只看不存：zip → 能力档案 capabilities + 自动映射 mapping + completeness + 入口候选 entries，按用户 10 次/分钟）、上传 / 修改多收 `mapping`（companion.json 内容，按能力档案校验后写到 model3.json 旁边）/ `entry` / `selfMade`，payload 多 `capabilities` / `mapping` / `license` / `takenDown`；下架（takenDown）的不进市场、他人详情 404、`loadUsableModel` 回 null；**2026-09-07** 加 `POST /bundle/sign`（Cloudinary raw(zip) 直传票，5 次/分钟 + 20 次/天；App 的 25MB zip 走 multipart 必被 CF 125 秒读超时掐断），`/inspect` 与 `POST /` 都可以用 `bundleRef`（直传回来的 public_id，过归属校验后取回）代替 `bundle` 文件；create 用完把那份 raw 资产 destroy 掉

---
- `tutor.routes.js` - `/api/tutor`（**只在 `TUTOR_ENABLED=true` 时被 app.js 挂上**）：建课 / 教材直传票与验收 / 生成作业 / 试教 SSE / 扫描点头 / 学习会话（turns SSE、quiz、progress、review-due…）/ 蒸馏与修订审阅 / 导出导入 / 使用记录 / 用量账本。限流：AI 端点 aiRateLimit（scope `tutor:*`），上传 userRateLimit。 **M2**：`GET /market`、`/market/:id`（optionalAuth，挂在 requireAuth 之前：游客可逛）、`POST/DELETE /personas/:id/publish`、`POST /runs`（开始学）。

#### `server/src/middleware/`
- `auth.js` - 认证中间件（requireAuth, requireRole）
- `guest.js` - **游客能力位闸**（2026-11-29；主人口径「游客不可游玩、不给券和 AI 额度，只能点手机入口浏览视频」）：`guestWriteGate({allow, message, feature})` 拦前缀下的写（游客 `req.user.guest === true` → 403 `GUEST_FORBIDDEN`，`details={bind, feature}`）；`guestPlayGate` 把 `/api/game` **全部方法**（连 GET）一并拦 —— 大厅能看就等于能点进去；`requireFullAccount` 是逐条挂的备用形态。挂在 app.js 的名单先于各路由；闸里自己跑一次 requireAuth（公开写跳过），成功后打 `_guestGateAuth` 让路由的 requireAuth 不再查一次库。SSE 的 `?token=` 兜底与 gameRoom.routes.streamAuth 逐字一致（否则正式用户用 EventSource 连流会被闸判成匿名 401）
- `registerRateLimit.js` - **注册加固第一层**（2026-11-30）：挂 `POST /api/auth/register` 的两道同 IP 限流（小时 5 / 天 10，`REGISTER_RATE_IP_HOUR` / `REGISTER_RATE_IP_DAY` 可调；计数按注册请求次数，不是成功建号数），复用 `rateLimit` 的 Redis / 进程内双后端，超限 429 `REGISTER_RATE_LIMITED` + `Retry-After`（秒）
- `error.js` - 错误处理中间件
- `validate.js` - 请求验证中间件
- `upload.js` - 图片上传中间件（内存上传 + Cloudinary转存、格式与大小限制）
- `appVersion.js` - App 版本头 `X-App-Version: <versionName>+<versionCode>`（App 2.63 起）→ `req.appVersion = { name, code, raw }`（没带 / 写法不对 = null）。**只进日志、不做任何判断**（头是客户端写的）；全局挂在 `cors()` 之后。CORS 不写 `allowedHeaders`（反射预检要的头）所以天然放行，收紧时漏了它 = App 每个请求预检被拒（`tests/appVersion.spec.js`）；`cors()` 的 `maxAge: 7200` 让每个地址的预检两小时只发一次（不写的话 Chromium 只记 5 秒）

---

#### `server/src/services/`
- `email.service.js` - 邮件发送：通用 `sendEmail({to, subject, html, text})`（Resend / dev 打日志）+ `sendEmailOtp`；2026-12-02 起 Resend 回包里的 email id 也带回来（OTP 靠它回连退信）
- `otp.service.js` - OTP生成/验证；`sendOtpEmail` 发信后把 Resend 的 email id 写进 `OtpToken.emailId`（写失败只记日志、不让发信看起来失败），`otpDeliveryFailed` 供退信提示端点查一个布尔
- `resendWebhook.service.js` - **Resend webhook 的验签与事件处理（唯一实现）**（2026-12-02）：用官方 `svix` 库验 `svix-id`/`svix-timestamp`/`svix-signature`（原始字节、±5 分钟、恒定时间比较；谁都不自己写 HMAC）；四类事件（delivered / bounced / complained / delivery_delayed）按 `(emailId, event)` 幂等落 `emailEvents`；bounced/complained 打 `[RESEND-EVENT]` error 日志（收件人脱敏成 `l***@gmail.com`）；bounced 回连 `OtpToken` 标 `deliveryFailed`。缺 `RESEND_WEBHOOK_SECRET` 时整条端点 503、拒绝一切未验签事件
- `guest.service.js` - 游客账号的找/建/续期/过期重建（2026-11-29）：`guestKeyHash` 唯一索引兜底并发（撞 E11000 回读赢家）、过期只摘设备键不删数据、升级过的账号保留设备键绑定（同设备再用 /guest 回同一个正式账号）
- `notification.service.js` - 通知创建
- `aiReview.service.js` - AI评审队列
- `workshopAi.service.js` - 工坊模板与全站编辑 AI 草案生成
- `companion.service.js` - 看板娘数字人的「演出协议」：人设提示词（9 种表情 × 11 种动作的标签规范）、流式切句器（标签跨 chunk / 句尾无标点也能切）、标签解析（未知值回退默认；分隔符冒号与等号都认，`[face=normal]` 也算，2026-10-20）、情绪 → 豆包 TTS 参数映射。纯函数、无 IO，`tests/companion.spec.js` 直接测；2026-09-05 起还放 `streamCompanionReply`（SSE 流式回复 sentence / token / done / error 的唯一实现，首页看板娘与人格试聊共用；客服链路因 handoff 前缀仍是自己的一份）与 `personaExampleMessages`（人格卡的示例对话 → few-shot 轮次，助手侧补中性演出标签）
- `personaAi.service.js` - 人格向导的 AI：`analyzeMaterials`（素材按段抽样到 12k 字 → 口头禅 / 句长 / 标点 / 语气词 / 立场 / 话题 / 代表性原话）、`generatePersonaDraft`（基本设定 + 问卷 + 分析 / 或老入口的一段聊天 → 人格卡草稿，含 tone / addressUser / greeting / examples / boundaries；`only` + `draft` 只重生成部分字段）；只出草稿不落库，进出文本一律 `scrubPii`（手机号 / 身份证 / 邮箱 / IP）
- `support.service.js` - AI 客服的知识检索与提示词：读 `src/knowledge/support-kb.md`（由 app 仓 docs/support-knowledge-base.md 剥掉代码出处生成）按标题切节，按问题用字二元组重叠打分挑 5 节 + 固定带上「禁止承诺 36 条」「转人工判定」「联系方式」；客服人设提示词（依据知识库作答、不编造、满足条件在开头打 `[handoff:类别]`）；有的问法不喂某一节（`SECTION_VETOES`：问注销 / 删号 / 找回账号不喂「删掉一段与撤销」）；`isEnglishAsk`（这一问是不是英文：至少两个实词，链接 / 邮箱 / 带数字的串不算）+ `replyInEnglish`（路由用：没汉字又判不了的短追问跟着上一问走）与检索用的 `latinLine`（没汉字的行走英文表）分开；`parseHandoff` / `stripHandoffTags`（分隔符与 `companion.parseTags` 同一个口径：`:` `：` `=`）；转人工时 `summarizeTicket` 用 AI 归纳标题/摘要/分类（失败退回启发式，绝不因此建不了单）
- `chatSafety.service.js` - 聊天链路的**自伤危机协议**（2026-09-25 评审后：方法类词表带意图/动作/量词约束，「打农药」「医生开的安眠药」「跳楼机」「烧炭烤肉」不再误伤；归一化改白名单，emoji / 软连字符 / 字母数字插字都挡得住；`sanitizeHistory` 给旧写法那条不存历史的链路做占位替换）（加州 SB 243 §22602、纽约 GBL §1701/§1702）：归一化（「想 死」「自.杀」这类插字写法照样认）、输入检测（C-SSRS 五类：想死 / 自杀 / 方法 / 自伤）、输出检测（另加鼓动、教方法、骂人「去死」）、按地区给热线（US 988 / 大陆 12356+110/120 / 其它 findahelpline）、`recordReferral` 匿名计数、`PROTOCOL_VERSION`（与官网 /safety/ai-chat 同版本）。刻意排除「我想死你了」这类想念说法；纯正则纯函数，可以在流式回调里逐句跑
- `nciiTakedown.service.js` - NCII 移除请求的**已知相同副本检索**（§3(b)(1)(B)）与到期提醒：`MEDIA_SOURCES` 是「用户上传的影像可能落在哪」的唯一登记表（24 张表，含 2026-11-23 的 `GameRoom.rounds.entries.videoUrl|posterUrl`；漏登记一处 = 那份副本永远搜不到且零报错，`tests/nciiTakedown.spec.js` 扫模型目录逐字段核对），作品页链接会展开成该作品的全部资产地址再反查，Cloudinary 变换过的地址按尾段文件名也认得出；`sweepDueReminders` 在剩 12 小时与逾期各发一封信（只在 0 号实例跑）。⚠ 与 `utils/branchAssetRefs` 的取舍**刚好相反**：那边刻意不含卡组快照（免得回收时把别人的卡面删花），这边卡组快照正是必须找出来的副本
- `payment/play.service.js` - **Google Play 结算**：`sweepUnconsumed` 清扫器（每分钟，0 号实例）把没跑完的订单接着跑完 —— consume 重试（测试购买 60 秒快车道：3 分钟不 acknowledge 就会被 Google 自动退款）与「崩在抢到发币权与币真的进账之间」的补发（按**账本**里那条带订单号的 recharge 判断发没发）；服务账号 JWT 换 access token（不引 google-auth-library，十几行的事）、`purchases.productsv2` 查验（⚠ `quantity`/`productId`/`consumptionState` 在 `productLineItem[].productOfferDetails` 里，**不在顶层**）、发币（抢占条件带 `revokedAt: null` —— 退款通知可能先于兑换到达）、consume（在发币之后；它蕴含 acknowledge）、退款回收（`revokedAt` 条件原子抢占，RTDN 与每小时轮询必然重叠）、部分退款按 `voidedQuantity/quantity` 比例（**分母取订单快照**，API 那边的 refundableQuantity 退款后已经变了）。⚠ **不走 order.service.applyCallback**：Play 回包里没有任何金额字段，那里的 `paidFen < amountFen` 会把每一笔真实购买标成 failed
- `billing.service.js` - **「钱」的序列，唯一实现**：冻结（退款欠额）→ 套餐门禁 → **每日上限**（按 `isPaidUser` 分档）→ 原子扣（交出 `took`：从 plan / addon 各扣多少）→ 转发 → 没受理按原桶退 → 管理员免单记账。受理之后才失败的退款不在这里（结局要等上游明说），在 `taskRefund.service`。`chargedCall` 给非流式链路一把梭；流式链路（陪聊 / 客服 / 试聊）用 `preAuthorize` + `refundUnaccepted` 两段（SSE 是边跑边写的，包不进 forward，而「先扣再转发」不能让步）。`settleOverCharge` 给 ASR 做「预扣上界、按真实时长多退」
- `chatMemory.service.js` - 数字人对话的「记忆」，**两条聊天链路与 `/api/chat` 只调这里**：会话开 / 存（`beginTurn` 先存用户那句，`finishTurn` 存回复——半截的也存、标 partial——并记用量）；上下文组装 `buildContextMessages`（摘要与原文起点出自同一份会话文档；system 末尾接记忆块：事实卡 + 摘要、每条压成一行，客服那块写明不得覆盖上面的规则；最多取最近 400 条原文，连续同角色合并且一条 ≤4000 字；超预算从最老的原文线性兜底裁剪）；用量 `contextState`（上一轮接口 usage 的 prompt + completion ÷ 产品预算：陪聊 `COMPANION_CTX_BUDGET` 默认 32000、客服 `SUPPORT_CTX_BUDGET` 默认 16000；≥60% warn、≥75% 回复后异步自动提纯、连续两次提纯失败 full）；提纯 `compactThread`（抢带时限的提纯租约 → `aiComplete` 出 JSON：摘要 + 事实卡增 / 改 / 删，敏感信息过滤（NFKC 后按模式认号码，允许段间夹空格 / 横线 / 破折号 / 斜杠 / 逗号；变形邮箱在提到「邮箱」时拦）；切口落在轮次边界、一次最多压 4 万字，保留最近 6 轮陪聊 / 4 轮客服原文，手动整理只留 1 轮；自动提纯至少要压掉 2 轮才调模型；等模型期间会话被删则什么都不写，收尾时发现会话没了就把这次写进去的卡清掉）；硬删与 `DeletionLog`（DeletionLog 先写；删会话一律**先删会话本体**，同时在写的消息 / 提纯以它为准自清；删到一半出错再删一次能续做完）；`purgeUserChatData`（三条删账号入口都在删 User 之前调它）；`sweepExpiredChats` 惰性过期清扫（每进程 10 分钟一轮，删前再核 lastActiveAt、跳过正持有提纯租约的；客服的记忆卡随会话删，陪聊的保留）。token 估算：汉字 0.6、其余 0.3，用接口 usage 滑动校准
- `companionSetting.service.js` - 数字人三项选择的读取 / 合并 / 写入：人格 = 用户选的 → 模型作者推荐的 → 默认；音频 = 用户覆盖 > 人格自带 > 模型推荐 > `COMPANION_TTS_VOICE`（声音身份 `mix` / `voiceId` / `templateId` **整体**取自第一个带身份的层，rate / pitch / instruct 逐字段，见 `utils/voiceSettings.js`）；`PUT /settings` 的 voice 可以只给 `{ templateId }`，经 `voiceTemplate.service.expandVoiceInput` 从模板展开成快照；`personaPromptLine` 给两条聊天链路的系统提示词加一段【人设】（只改语气措辞，客服的依据/红线/转人工规则不动）
- `voiceTemplate.service.js` - 声音市场的序列化（`toVoiceTemplatePayload`，含 `voice` 快照）、`expandVoiceInput`（收 VoiceSettings 的三个写入口——数字人设置 / 人格 / Live2D 模型——共用：完整快照照 normalize，只给 `{ templateId }` 就从模板展开，显式 rate / pitch / instruct 覆盖模板的；模板不存在 404、私有他人 403）、`detachTemplateEverywhere`（删模板时把 CompanionSetting / Persona / Live2dModel 里的 `voice.templateId` 置 null，配方保留）
- `personaAccess.service.js` - 「这个用户能不能选用这个人格」的唯一判定（公开或自己的；付费须有已结算的 PersonaPurchase）+ 数字人接口用的人格摘要（含 styleDescriptor、greeting、examples、voice）+ `styleDescriptorOf`（人设文本的**唯一**拼法：名字｜风格｜语气｜口头禅｜倾向｜称呼用户｜边界，≤900 字；persona.controller.computeStyleDescriptor 只是它的别名）
- `live2dBundle.service.js` - Live2D 模型包的接收（multer 25MB zip）、安全解压（扩展名白名单、zip-bomb 记账、路径穿越剥离）、入口识别（多个 model3.json 时按名字排序 / 上传者指定 `entry`）、model3.json 校验（Cubism 4 + moc3 文件头 `MOC3` + **每一处文件引用只许指向包内且真在包里**：Physics / Pose / DisplayInfo / UserData / 表情 / 动作 / 声音全过同一个 `resolveRef`，带协议 / `//` / 绝对路径 / 出包整句 400 —— 2026-10-15，App 的 prefetch 会逐条 fetch，外链 = 追踪像素；声音只查指向不查存在，白名单不收 .wav；引用条数上限 5000）、`inspectBundleBuffer`（解到 `uploads/tmp-inspect/` 只看不存）、`reinspect`（老数据补能力档案）、`writeCompanionJson`（映射落成 model3.json 旁边的 companion.json）、`downloadDirectBundle`/`destroyDirectBundle`（签名直传上来的 zip：走公开投递地址取回、用完 destroy，raw 的 public_id 带 .zip）、目录删除；组件中心与模型市场共用
- `directUpload.service.js` - **Cloudinary 签名直传「一张票」的唯一实现**（铁律六）：`signDirectUpload`（public_id 服务端签死 / overwrite:false / allowed_formats 三条纪律与它们各自挡住的实测漏洞）、`cloudinaryReady`、`directDownloadUrl`（**签名下载**地址：raw 的公开投递在本账号上是 401，2026-09-07 线上实测，只有 `api.cloudinary.com/.../raw/download` 这条签名链接回 200；本地算签名，仍然不烧 Admin API 的 500 次/小时配额）、`DIRECT_UPLOAD_CHUNK_BYTES`。三个上传口共用：模板视频 / 发布成片 / Live2D 模型包
- `live2dCapabilities.service.js` - 第三方 Live2D 模型「会什么」：`extractCapabilities`（动作组 / 表情 / 命中区 / 参数（cdi3）/ 物理 / 贴图尺寸 → `Live2dModel.capabilities` + 市场角标）、`suggestMapping`（nizima 规范名 / 官方 mascot 组名 / 旧式参数 id → 我们的动作 / 表情 / 触摸 / 参数槽，对不上留 null）、`validateMapping`（用户提交的 companion.json：槽位名只能是我们认识的，引用的动作组 / 表情 / 命中区必须在包里）、`completenessOf`；**自动映射只有这一处实现**，槽位名镜像 `companion.service` 的 FACES / ACTIONS 与两端 protocol.ts 的 TOUCH_AREAS
- `live2dMarket.service.js` - 模型市场的序列化（persona 只在看的人能用时带出）、官方内置条目 `official-mascot`、可用性判定（公开或自己的）
- `tokenWallet.service.js` - AI token 钱包（所有 token 变动的唯一入口；W1 并发不超付 / W2 退款按扣的那两桶原样退回（`debitSplit` + `refundSplit`）/ W3 付费套餐月度刷新、免费版按 UTC 日补 2,000 到 14,000、新钱包一次 170,000 进 addon / `paidEver`：充值与买套餐置真；事实来源是**还作数的订单**（`hasLivePayment`：paid / settled、没被回收、不是 Play 测试购买，部分退款剩下的份也算），老钱包按它回填一次、Play 回收之后按它重算（`refreshPaidEver`））
- `taskRefund.service.js` - **受理之后才失败的生成任务退钱的唯一实现**（2026-10-07）：`recordCharge`（受理时记账：/api/ark 代理、白模化、MiniMax）→ `settleTask`（上游明说 failed / cancelled / expired / Fail → open→claimed 原子抢占 → `refundSplit` 按原桶退给账的主人 → refunded；成功 → settled；只认明说的终态，404 / 504 / 读不懂一律不退）→ `resumeClaimed`（搁浅的 claimed 再抢一次 + 按账本 memo 判断钱进没进过）→ `reconcile`（替没人再来问的那些问上游、退避、8 天问不出记 lost 并吼；MiniMax 只回建任务的那个站问，`settleTask` 也按 `region` 只结那个站建的账；H3（`api: "v2"`，2026-10-26）认小写 succeeded / failed / cancelled、清扫器问 `/v2/query/video_generation/{id}`，`settleTask` 按 `api` 只结同一版接口建的账）→ 收尾（白模取件单钉成 failed、钱不是在本人轮询里退的发 `GEN_TASK_REFUND` 通知，3D 本人轮询退的也发）。清扫器 `sweepTaskRefunds` 在 0 号实例每 5 分钟一轮、不重入。`MINIMAX_FAIL_REFUND=off` 时 `settleTask` 不动钱、账留 open，但把上游明说的失败记进 `upstreamStatus`；H3 两道并发闸的计数（`minimaxV2InFlight` / `minimaxV2InFlightOfUser`）都问 `v2RunningFilter`（open 且上游没明说过失败），问到的失败不占位；开关打开之后，记着上游明说失败的那几行由清扫器按记下的那句直接结（`knownFailureOf`，不再回去问：H3 只查得到 7 天内的任务）；`recordCharge` 撞上唯一索引时库里那一行不是这一笔（人 / 接口版本 / 站对不上）就吼「撞上了另一笔账」。**2026-11-23**：`recordCharge` 收 `currency`（`GenTaskCharge.currency: "token" | "ticket"`，判否定：没有这一位的老行 = token），`payRefund` 按它分家 —— 券那一笔走 `gameTicket.refund`（幂等键 `provider:taskId`），**不进** TokenLedger；轮询回包对券那一笔是 `{ state, tokens: 0, tickets: 1, currency: "ticket" }`，token 那一笔形状逐字节不变
- `gameTicket.service.js` - **工坊游戏券的唯一实现**（2026-11-23，设计正本 app 仓 `docs/g2-game-ui.md` §7 与 `docs/g4-ui-revamp-spec.md` §0）：`ensureTickets`（跨月懒发每月 6 张，`(userId, monthly, YYYY-MM)` 唯一键抢占，没有定时任务）/ `balance`（给客户端的扁平快照：`left` 是余额、`used = spent − refunded`、`nextResetAt`）/ `grant`（幂等 + 任务加券日上限 5 张）/ `spend`（一次带 `balance: { $gte: 1 }` 条件的 `$inc`，与 `tokenWallet.debitSplit` 同一条 W1）/ `refund`（幂等键 `provider:taskId`）/ `payWithTicketOf` + `currencyOf`（"这一发用不用券"的唯一判据：请求头 `X-Game-Ticket: 1` 或请求体 `payWithTicket: true`，且**必须是出片**——出图 / 对话 / Seed3D 带标记直接拒，不静默改走 token）。券与 token 不可互换，券的进出**不记** TokenLedger。规则常量与总开关在 `config/gameTicket.js`
- `gameRoom.service.js` - **工坊对局的房间状态机 + 撮合 + 懒清理（唯一实现）**（2026-11-23，G5 联机第一块，HTTP 轮询版；设计正本 app 仓 `docs/workshop-game-design.md` §三 / `docs/g2-game-ui.md` 大厅需求）。房间：`createRoom`（座位数由模式锁死，custom 2~8；一人一间）/ `joinRoom`（码错 / 满员 / 已开局 / 重复 / 在别的房里各有明确的码；容量与「没在里面」写进**同一个**原子更新的条件里）/ `leaveRoom`（**房主自动转移**给最早进房的人；最后一人退房当场删房）/ `setReady` / `startRoom`（仅房主；人数 + 全员 ready 一起写进原子条件）/ `kickMember`（仅房主，不能踢自己）/ `getRoom`（快照；**成员**轮询才续命）/ `snapshotOf`（唯一的对外形状：座位是下标派生、用户名现拼、`canStart` 是看的人视角 + `startBlockedBy` 客观原因；另有 `state`（waiting/playing/over）/ `winners` / `finishedAt` —— 打完一局后**任何人**读快照都能判结束与平局）。队列：`enqueue`（进队 / 续队，**也是撮合的那一拍**：续队只刷心跳不动 `enqueuedAt`）/ `queueStatus`（还差几个、粗算 ETA、两个池子的现状）/ `dequeue`；撮合 `tryMatch`（同模式、心跳没超时的前 N 个、**逐个带条件原子更新占人**，凑不满就放回去；成功则建房把房号写进那 N 行，房主 = 最早排队）。判据 `hostIdOf` / `isExpired` / `startBlockedByOf` / `stateOf` / `normalizeCode` 都只此一处（`stateOf` / `isoOf` 另导出给历史回合用同一套对外形状）。`over` 房用 30 分钟那档寿命（`ttlMsFor` / `sweepExpired` 同一口径），且**不算「还在一间房里」**（`findActiveRoomOf` 只认 waiting / playing：打完一局不挡下一局）。规则与寿命在 `config/gameRoom.js`（房间 30 分钟 / playing 120 分钟 / over 30 分钟 / 队列心跳 90 秒 / 撮合行 10 分钟 / `GAME_ROOMS=off` 总开关）。2026-11-24 加**公开房列表 + 观战**：`listPublicRooms`（只查 `visibility: "public"`、过期 / 0 人 / 满员（state=waiting 时）不列、`createdAt` 倒序 + `page/limit`，回 `{ total, hasMore, rooms:[{code,mode,seats,members,hostName,createdAt,state,joinable}] }`；**不列而不是标 joinable:false**，显式查 playing/over 时 `joinable:false`）、`spectate`（不占座、`spectators[]` 上限 20，容量与「不是成员 / 不是观众」写进同一个原子更新；已观战幂等 `already:true`；满员 429 `TOO_MANY_SPECTATORS`）、`leaveSpectate`（只拉 `spectators`，**与玩家 leave 分开**；幂等 `left:false`）、`visibilityOf` / `isSpectatorOf` / `spectatorWriteDenial`（观众写操作的**唯一判据**，所有写端点在读完房间的第一件事就是问它，早于房主 / 阶段判定）。观众进席 / 出席 / 读都不写 `lastSeenAt`（房间寿命只按成员的活跃度算；过期级联自动带走观众行）
- `gameRound.service.js` - **工坊对局回合引擎的唯一实现**（2026-11-23，设计正本 app 仓 `docs/workshop-game-design.md` §2.0/§2.5、`docs/game-rules-engine.md` §5-8、`src/studio/game/rules.ts`）：`startRound`（开第 1 回合，仅房主、`playing`、`rounds: {$size:0}` 原子闸）/ `submitEntry`（一人一条、重复覆盖；替换 / 追加两步原子 upsert，同一用户并发不会出现两条；★ 2026-11-24：每条投稿带**稳定 `entryId`** —— 首次生成、覆盖提交**不变**，覆盖那一格走逐字段 `$set` 而不是整条替换，免得把已经发出去的 id 换掉（举报 `game-entry` 认它））/ `getCurrent`（回合快照：点赞投票只给**计数** + `likedByMe`/`votedByMe`，`likesPending`/`votesPending` 是数字；成员读续命）/ `setPhase`（creating→screening 要全员交片，否则 `NOT_ALL_SUBMITTED` 带 `waitingOn`；screening→voting 房主可提前）/ `likeEntry` / `voteEntry`（`{rounds:{$elemMatch:{round,phase,"likes.userId":{$ne:uid}}}}` 把回合 + 阶段 + 一人一次写进同一个原子条件，重复 / 并发幂等；不能给自己；投票 `null` = 弃权也留一行）/ `settle`（竞赛排名 + `composite` 不并列 + 扣血绝对值先落库、再抢占 `voting→settled` 只结算一次；房主可提前，全员投票后任何成员可触发）/ `nextRound`（回合 +1、当前回合三个数组从空开始、历史保留；`gameOverOf` 判 `GAME_OVER` + winners，**并顺手把房间落成 `over`**（写 `status` / `winners` / `finishedAt`，`markRoomOver`）—— 结束不再只活在那一次回包里）/ `getRoundEvent` / `chooseRoundEvent`（第 2/4/6 回合结算后的三选一：`eventContextOf` **一处**做前置闸（成员 / 未淘汰 / 当前回合 settled / 未 GAME_OVER / 是事件回合），`eventChoiceStateOf` 一处算 `myChoice` + `allChosen`；选择**幂等 + hp 只落一次** = 同一次原子更新里 `$push` 选择 + `$set` 绝对血量（条件带 `eventPicks.userId:{$ne:me}` 与「下一回合还没建」），没匹配上就重读、第一选作数；`effects.server` 只有 hp，其余 `effects.client` 原样交给 App）/ `getHistory`（2026-11-24：**历史回合 + 战绩的唯一实现** —— 全部回合按 round 升序、`settled` 标清（`settlement` 只在已结算回合出现）、entries 带 `modelTier` 但不带 `likedByMe`/`votedByMe`；`summary` 的 `roundsPlayed` / `wins`（综合名次第一的次数）/ `likesTotal` / `votesTotal`（全回合累加、弃权不计）/ `bestRound`（最好名次那一回合，没进过榜就没有这一格）口径写在函数头与契约里；只有成员能读（403）、成员读续命、房间过期 → 404；与回合快照共用 `countsOf` 与按座位的投稿排序）。扣血公式在 `config/gameRound.damageForRank`（与 App `damageForRank` 逐字一致：4 人 5/10/15/20、8 人 10×5+20/30/40、3 人 5/10/15、2 人 5/10），胜者名额 `winnerTargetOf = min(2, 开局人数−1)`（2 人局剩 1 人才结束）。回合数据内嵌在 `GameRoom.rounds[]`，过期懒清理删房间时一起没。2026-11-24 **观众**：`getCurrent` / `getHistory` 对观众开放（非成员非观众仍是原来的 NOT_IN_ROOM；**成员读续命、观众读不续命**）；所有写端点（startRound / submitEntry / setPhase / like / vote / settle / nextRound / chooseRoundEvent）在读完房间之后**第一件事**就是问 `gameRoom.spectatorWriteDenial`（唯一判据）→ 403 `SPECTATOR_NOT_ALLOWED`，排在 NOT_HOST / 阶段 / 成员判定之前；`eventContextOf` 加 `forWrite`（写入口先拦观众，读入口不传 —— 事件不在观众可读范围）。2026-11-28 **联机计分链**：交片请求多两个可选计分输入 `roles` / `items`（这一段实际点名的人物卡 / 道具卡数，缺省 0；老客户端不发也照常交片），落库进 `rounds[].entries[]` 与结算榜 `settlement.ranking[]`；`settle` / `getHistory` 的 `settlement` 多 `phaseScores`（到这一回合为止每段一条的段分账本，App `PhaseScore` 同形：`playerId` / `seconds` / `roles` / `items` / `likes` / `votes` / 五项分项 + `total`），段分系数唯一出处是新 `config/gameScoring.js`（与 App `src/studio/game/scoring.ts` 逐字一致，文件头写着"改一处要同步"；账本从落库榜**现算**、不另存段分）。
- `config/gameDuel.js` - **「创意对对碰」（duel）的规则表 + 卡组合法性（唯一实现）**（2026-11-29，设计正本 app 仓 `docs/duel-mode.md` §2.1 / §9.8、`src/studio/game/duel/draft.ts` 的 `validateDuelDeck`）：6 段 × 每段 5 张手牌 / 卡组 40~50 张 / 人物 ≥3 / 场景 ≥1（道具不限，可以为 0）；`parseDeck(raw)`（**请求体的唯一入口**：排队 / 建房 / 进房 / 准备四处共用，认 `{id,name,cardCount,hash}` 与带 `cardIds`+`cards` 的富形状；只报元数据时判得了张数、人物 / 场景那两条**跳过**（不装样子），返回的落库形状**只有元数据 + 三个卡种计数、不留卡 id 清单**）、`checkStoredDeck`（开局那一闸：落库的卡组再判一次）、8 个原因码 `DECK_ISSUES`（empty-deck / count-too-few / count-too-many / duplicate-card / unknown-card / unsupported-kind / characters-too-few / scenes-too-few，与 App `DuelDeckIssueCode` 同名同序）、`deckHashOf`（FNV-1a 32 位，去重排序后 `"\n"` 连接 → 8 位 hex；App 下一轮照它实现）、`cumulativeRowsOf` / `winnersOf`（6 段累计榜与胜者：总分 → 票 → 赞 → playerId，同分并列都算胜者；与 App `scoring.matchLeaderboardOf` 同序）、`enabled()`（`GAME_DUEL=off` 急停，只停新开一局）。★ 服务端**没有卡目录**，卡组是客户端报上来的元数据：判据挡的是"两端拼接错位"，不是安全边界。
- `models/GameRoom.js` / `config/gameDuel.js` / `gameRoom.service.js` / `gameRound.service.js` / `gameRoom.routes.js`（2026-11-29 续 · **段内桌面快照 `seatTable`**，重连恢复摆到一半的牌桌）：房间成员多一格 `seatTable`（`{ round, roles:[string|null ×4], scene, items:[{roleCardId,itemCardId}], deckId, deckHash }`；`deckId`/`deckHash` 是**写入那一刻的卡组指纹**，只在读时判「这一桌还是不是这一局那一副卡」，**不对外下发**；`hand` / `trash` 是 App 本机事实、不存）；形状解析在 `config/gameDuel.parseSeatTable`（**唯一入口**：PUT 与交片体共用；`null` = 清空；坏形状 `400 BAD_SEAT_TABLE` + `reason`；`TABLE_ROLES=4` / `TABLE_ITEMS_MAX=16` 防呆）；写两条路：新端点 `PUT /api/game/rooms/:code/rounds/seat-table`（成员、duel 专属、不广播 SSE）与 `POST .../rounds/entries` 请求体里的可选 `seatTable`（与交片**同一次原子写**）；`seatTable.round` 必须等于当前段，否则 `409 STALE_TABLE`（PUT 的原子条件另带 `rounds:{$size:当前段}`，与 `nextRound` 的 push 撞上时晚到的一发按旧段回；`members.$[m]` 用**显式 arrayFilters** —— 位置 `$` 在同时有 `members` / `rounds` 两个数组条件时会绑错元素，实测把第二个成员的桌面写进第一个成员）；读：房间快照与回合快照的 `seatTable` **只给本人**，其他成员 / 观众是 `null`，经典房**不出现这个键**；`gameRoom.seatTableViewOf`（两个快照共用）在「段号不是当前段 / 卡组认不出 / 落库形状坏了」时回 `null` 不报错（App 降级）。测试 `tests/gameDuelSeatTable.spec.js` 29 条。
- `gameRoom.service.js`（2026-11-29 续）：队列模式加 `duel4` / `duel8`（与 match4 / match8 **分池**）；`createRoom` / `joinRoom` / `setReady` / `enqueue` 收 `deck`（`deckInputOf` 唯一解析入口，坏卡组 400 `BAD_DECK` + 原因码），进房后**冻住**（换一套 → 409 `DECK_LOCKED`）；`startRoom` 对 duel 房再判一次全员卡组（400 `BAD_DECK` + `playerId`）；`tryMatch` 把队列行上的卡组搬进 `members[].deck`；快照加 `rules` / `maxRounds` / `segmentSeconds` / `currentRound` / `roundsPlayed` / `members[].deck`（经典房全是 classic / null），duel 房 `members[].hp` 恒 `null`（没有 HP）；`GAME_DUEL=off` 时 duel 新开一局 503 `GAME_DUEL_OFF`。
- `gameRound.service.js`（2026-11-29 续）：`config/gameRoom.rulesOf` 一处判规则；`gameOverOf` 的 duel 分支 = **第 6 段已结算**（不看血），胜者 = 累计段分最高（`gameDuel.winnersOf`）；`settle` 的 duel 分支**不写 `members[].hp`**、榜上**不出现** `damage` / `hp` / `eliminated`（`settlementOf` 按规则过滤），`winners` 也不在结算里出（只在 `GAME_OVER`）；`eventContextOf` 对 duel 房直接 404 `NO_EVENT`（跳过整个事件回合，连成员身份都不判 —— 那不是"你没资格"，是这一局没有这个玩法）；回合快照加 `rules` / `maxRounds` / `segmentSeconds` / `deck`（**我自己**这一局的卡组，重连重发手牌用；观众读不到），历史 `room` 加 `rules` / `maxRounds`、`perPlayer[].hp` 为 null 且多一格 `deck`。
- `gameRoomBus.js` - **工坊对局变化总线**（2026-11-23 建；2026-11-24 起有 Redis 时跨实例，SSE 推送的唯一广播口）：`publish` 只广播「这间房变了」**不带任何数据**（房间快照的 `canStart`、回合快照的 `likedByMe` / `votedByMe` 都是**看的人视角**，数据必须由每个连接按自己的 userId 重读 —— 一份广播数据不可能对每个人相同）；每间房最多 64 个 listener（8 座 × 每人 2 条 × 4 倍余量给换设备时新旧连接重叠），`subscribe` 超限返回 null，退订函数幂等、归零时整条频道清掉（防泄漏 + 防计数残留挡住后来的订阅者）。★★ **跨实例**：本地 `EventEmitter` 按房号分频道（`game-room:<CODE>`，房号统一大写）；配了 `REDIS_URL` 时每个实例启动 `PSUBSCRIBE game-room:*` 一次，`publish` 先本地 emit 再 PUBLISH，消息体 `{instanceId, room: CODE}`，收到自己的回环按 `instanceId` 丢掉 —— 每个实例恰好分发一次；拿不到 Redis / 连不上 / 订阅重连中自动退回进程内（warn 一次），`/api/ark/health` 的 `gameRoomStreamShared` 报这个状态。`createRoomBus()` 工厂只为测试 / 多连接；生产用模块单例。`close()` 由 `index.js` 优雅退出调用（退订 + quit）
- `gameRoomStream.service.js` - **工坊对局 SSE 端的全部行为**（2026-11-23，`routes/gameRoom.routes.js` 只挂一条线）：`GET /api/game/rooms/:code/stream` 的 handler。建连即 `event: snapshot`（data `{ room, round }`，room 与 `GET /rooms/:code` 同形、round 与 `GET rounds/current` 同形，没有回合时 `round:null`）→ 之后 bus 广播就按看的人重读并推 `event: update`（同形、整份快照）；`event: ping` 每 20 秒（data **空串**，防 nginx / Cloudflare 掐空闲连接）；业务失败（`GAME_ROOMS_OFF` / `ROOM_NOT_FOUND` / `NOT_IN_ROOM` / bus 满 / 读库失败 `STREAM_ERROR`）推 `event: error` 后关闭；单条连接寿命 30 分钟，到期推 `event: end`（`{reason:"lifetime"}`）再关，让客户端重连。每用户同时 **2 条**（超出回 **HTTP 429 `TOO_MANY_STREAMS`** —— 连接还没建立，能回真状态码）、每间房 64 个订阅者（bus 上限）；`res` 的 `close` 统一清理（退订 + 清心跳 / 寿命定时器 + 释放每用户名额，幂等）。连接期间每 60 秒给房间续一次命（`lastSeenAt`）—— 有了推送客户端不再轮询，不续命的话 `playing` 房 120 分钟后会被懒清理删掉。★ 订阅放在读第一份快照**之前**（读库是异步的，先读后订阅会静默漏掉中间那次写）；推送串行 + `dirty` 补帧（收尾再查一次 `dirty`，防止落在 while 判断与 pushing=false 之间的变化被丢掉）。鉴权：`Authorization: Bearer` 优先、`?token=` 兜底（同一套 `requireAuth`；query token 只在 gameRoom 路由的 `streamAuth` 里搬进头，不改全局 auth）。2026-11-24：**观众也可连**（`buildSnapshot` 的判据是「成员**或**观众」，两者都不是仍 `NOT_IN_ROOM`）；`buildSnapshot` 把 `member` 一起回给调用方 —— **观众连接只发心跳、不给房间续命**（`memberViewer === false` 直接跳过 touch），房间寿命只按成员的活跃度算
- `narrationFree.service.js` - 剪辑页配音免费额度的「占」与「还」（2026-10-08，每个账号每个 UTC 日 `config/tokens.NARRATION_FREE_DAILY_CHARS` 个字符）：`reserve`（够才占：原子条件 upsert；撞唯一索引后不带 upsert 再做一次条件 `$inc`，不中才拒 —— 当天第一批并发的几发也会撞索引，那时余量其实够）/ `release`（没出声就还，永不抛）。调用方只有 `tts.routes` 的旁白那一支；顺序与 `billing.chargedCall` 同形：先占、再合成、没出声就还
- `arkGateway.service.js` - 方舟出口 +「一次方舟调用怎么收钱」的唯一实现（按效果上谁先拒人：在册 → 出片地区门禁 → 冻结 / 免费档门禁 `videoPlanDenial` / 日上限（在 billing 里，与扣费同一拍）→ 原子扣费 → 转发 → 没受理就按原桶退）。`/api/ark` 代理与服务端自发的调用（白模化）共用它，避免两套记账。转发前由 `withServerTaskFields` 给每一发任务剥 `callback_url` / `service_tier` / `tools` / `priority`、给 Seedance 任务钉 `execution_expires_after: 86400`（2026-10-07）。`openArkStream` 是流式（SSE）那一版出口（组图用：Node 自带 fetch 300 秒等不到响应头就断）。**出图接班**（2026-10-10，方舟 11-24 下线老 Seedream）：`withUpstreamImageModel` 在转发那一刻把老 id 换成接班型号（在册 / 计价 / 门禁仍认发来的 id；判据 `config/tokens.upstreamImageModel`），流水 memo 写 `image <发来的>→<真发的>`（`imageMemoModel`），`noteImageAlias` 按「老 id → 接班型号 × App 版本」每进程记一行日志；单张（`chargedArkCall`，收可注入的 `now`）与组图两个出口共用。**出片地区门禁**（2026-10-26）：`regionGate`（off / observe / on 的唯一执行，地区从 `req` 现算 = `config/videoRegion.requestZone`）挂在 `chargedArkCall` 的「免费档门禁判定之后、扣钱之前」，on 时海外的 Seedance 出片、不在准用站上的 MiniMax 出片（真人档 `minimax_video` 与 H3 `minimax_v2` 都按「地区 + 站」判：海外只准国际站，受全面制裁的地区一家都不给）回 403 `REGION_UNAVAILABLE` + `billed:false`、不扣钱不出网（效果上先于套餐门禁）；`chargedArkCall` 收 `req`，归门禁管的调用不带就抛；白模化在看帧之前、H3 出片在两道并发闸之前用同一个 `regionGate` 预检
- `arkImageGroup.service.js` - **组图**（Seedream `sequential_image_generation: "auto"`，一次出一组关联的图）：受理时按「单价 × max_images」预扣（`billing.preAuthorize`）→ 后台对方舟走流式、每画好一张追加进 `ArkImageGroup.images` → 按**拿到手的张数**结算（一张没有 = `refundUnaccepted` 按扣的那两桶原样全退（`took` 记在这一组上，字段上线之前的老组退进 addon）；拿到 k 张 = `settleOverCharge` 冲正回 plan）。先原子地把这一组改成终态、改成功的才结钱（只结一次）；跑它的进程没了的那一组由**懒回收**（这个人下次查询 / 开新的一组时，超过 20 分钟还在 running 的按已写进库的张数结掉）。计价之后才把老 id 换成**能出组图的**接班型号（`group: true`：4.5 接 4.0 新版本、不接出不了组图的 5.0 pro），真发的型号记在这一组的 `upstreamModel` 上，三笔流水的 memo 都按它写
- `blockoutize.service.js` - 白模化（任意视频 → 带编号白模）：Cloudinary 变换预热、**看几帧**（`visionFrameTimes`）、两段提示词（先看/点名；**2026-10-26** 起「先看」那一发每行末尾多一列 `神态：…`，由 `takeExprColumn` 摘走（带 `神态：` / `表情：` 前缀的列在哪一列都摘；漏写前缀要末列**像神态**才摘；摘完不剩描述的行 desc 记占位 `EXPR_ONLY_DESC`、不丢行）、`sanitizeExpr` 清洗（上限 `EXPR_MAX` = 16；引号连同里面的话去掉），经 `parseRoles` 的回填口 `meta.exprs` 交出去；认出来的神态列不进 desc，也就不进「点名」那份白模化提示词。看帧回包两条路都只经 `visionReply` 读（带 `finish_reason`：截断时 `parseRoles(…, { truncated })` 不取最后一行的神态、响亮记一笔）)、方舟任务状态的**一次性核实**（failed / cancelled / expired 都算终局失败，交给 `taskRefund` 退 r2v 那一笔）与产物转存。★ 2026-08-16 起**服务端不再轮询**（原 `pollTask` 已删）：白模化拆成两阶段，轮询归客户端，理由见 `models/BlockoutJob.js` 文件头

> ⚠️ 本节曾长期只列 5 个服务而实际远多于此；新增服务请在这里补一行。
> 白模模板（`routes/branchTemplate.routes.js`）与方舟代理（`routes/ark.routes.js`）
> 这一整块的契约以 `ideahub-app/docs/api-contract.md` 为准（三仓共享）。
>
> ★★ 白模化（V2）是**两阶段**的，三个端点缺一不可（2026-08-16）：
> `POST /api/branch/templates/blockoutize` 开炼并落一条取件凭据（`models/BlockoutJob.js`，
> 钱在这一步花掉、TTL **24 小时**＝方舟产物 TOS 地址的寿命）→ 客户端用既有的
> `GET /api/ark/contents/generations/tasks/:id` 自己轮询（不计费）→
> `POST /api/branch/templates/blockoutize/finish` 凭 jobId 取回（服务端**自己向方舟核实**、
> 转存、建模板；幂等；这一步不花钱）。掉线兜底是
> `GET /api/branch/templates/blockoutize/pending`（列出还没取回的凭据）——
> **少了它两阶段就白拆了**：App 进程被回收之后 jobId 也没了，用户手里什么都不剩。
>
> ★★ 「白模化那一步看几帧」的**唯一实现**是 `services/blockoutize.visionFrameTimes`
> （2026-08-15 之前是路由里写死的 `VISION_FRAMES = 3`）。自动模式按时长算 ——
> 每 1.5 秒一帧、**下限 3 上限 8**；用户也可以在编辑页自己标（阶段一 body 的
> 可选 `frameTimes: number[]`，**相对选段起点**的秒数，服务端会再验一遍：
> 越界丢弃 + `console.warn`、去重排序、最多 8 个，全丢光就退回自动）。
> 改帧数上限只准改 `VISION_FRAMES_MAX` 一处（zod schema 的数组上限从那里 import），
> 且 App 侧的报价镜像要同一次改 —— 帧数是报价的输入，两边分叉不报错、只会报价 ≠ 实收。
> 阶段一回执带 `visionFrames`（**实际喂进模型的帧数**）供 App 对账；凡是 `billed:true`
> 的回包都带它，`billed:false` 的一律不带（没花钱就没有账要对）。

---
- `tutorStore.service.js` - 老师人格的「课程上下文」`CourseCtx`：tutor 仓文件版课程工作区（store.js）的 Mongo 版，方法名一一对应（materials / pagesOf / addMaterial / setMaterialLicense / persistDoc / applyAdvance / nextSeq / logTurn / readTurns / revisionStore / summary）；头文档每次改动都过 validateTutorDoc；修订记录经 store（read / append / write）落 TutorRevision。
- `tutorAi.service.js` - 生成作业（受理即按报价扣 tutor_extract × N，`runNextJob` 是 worker 的一步、检查点续跑）、教材直传票（Cloudinary raw，public_id 服务端签死）与验收（Admin API 核对 + 按 sha 去重）、扫描目录 → 阶段提议 → 点头追加；`demoAllowed()` = 生产不许静默走演示。
- `tutorSession.service.js` - 一轮教学 SSE（token / sentence / done / error，与 companion 同一份 openSse）：开流前 preAuthorize 扣 tutor_turn、第一个 token 前失败退（tutor_refund）；提示词拼装一处（buildMessages）；自检（模型判卷形状不对退回确定性判法，今天不计费）；「没懂」「加入必背」不过模型直接成 typed op。
- `tutorDistill.service.js` - 蒸馏：自上次以来的 turns → typed ops → 白名单 → 修订记录；四条触发（手动 / 8 轮 / 阶段完成 / 30 分钟 worker 扫）；chargedCall 扣 tutor_distill（回了正文即受理，形状不对重试一次不再扣）。
- `tutorDoc.service.js` - 导出（按 audience 裁剪 → 标识 → 校验 → 教材泄漏核查 → md/json/zip + TutorExport 留痕）/ 导入（优先 json，.md 按固定标题解析，改过正文整句拒）/ 使用记录（复旦承诺书四项）；核心实现在 src/tutor/core/export。
- `tutorFile.service.js` - 教材原件取回：把 Cloudinary 签名下载（api.cloudinary.com 的 download 端点，raw 公开投递 401）的字节**流式转发**给客户端，不 302（那一跳过不过 CORS 没量过）；Range → 206 原样转、客户端断开就 abort 上游、只对首字节设超时。
- `personaKind.js` - 老师人格与客服人格在 `/api/personas` 列表里的缺省隔离（唯一实现）：缺省 `kind:{$ne:"tutor"}`、`?kind=tutor` 只要老师；`Persona.kind` 判否定、没有 default。
- `tutorPublish.service.js` - 发布（M2）：五道门 `checkGates`（① 教材授权 ≠ unsure ② 泄漏核查 = 导出那份 `buildExport` ③ 成人声明 ④ 主动声明含 AI 生成内容 ⑤ 化名 + tags ≤ 6）**从核心包 `src/tutor/core/publish` 来**（tutor 仓 `src/publish` 的移植件，参考实现同一份；这里不再有手抄的一份）；`publish` 铸 `TutorRelease` + `Persona{kind:tutor, shared:true}`（一门课一条，course 上 partial unique），再发 = v(n+1)；`unpublish` 只翻 shared；`publishState` 给课程 summary；`companionOf`（M4）给 App 上课页 bundle 的 `companion`（这次 run 的老师能不能开口 = `personaAccess.checkPersonaAccess` 同一条判定，不另抄）。
- `tutorMarket.service.js` - 市场（M2）：`GET /api/tutor/market` 的 `parseQuery / marketFilter`（纯函数：scope / sort / q / tag / subject / author + 拉黑 `$nin`）、`rating` 用 aggregate 让票数 < 3 沉底、卡片 `toMarketCard`、详情预览 `previewOf`（核心包 `core/publish`，只给 ① ③ ⑥，不给 ② ④ 正文）、`startLearning`（createFromDoc + writePersona + PersonaInstall 幂等）。
- `tutorRating.service.js` - 评分（M2 后半）：`eligibility`（把 `canRate` 要的几样从库里凑齐：作者 / 拉黑 / 有没有从这位老师开过课 / 那门课通过过一段没有）、`rate`（一人一票可改，第一次评通知作者）、`unrate`、`list`（均分 / 分布 / 我的 / canRate）、`recompute`（aggregate 重算回写）。
- `tutorNotify.service.js` - 老师人格四类通知的**唯一写入口** `notifyTutor`（类型白名单、自己不发、拉黑双向判、同人同事 24 小时去重、失败只记日志）+ `notifyMany`（扇出上限 500 / 并发 8）+ `onPersonaComment`（`persona.routes` 评论钩子，只管 kind:tutor）。
- `tutorMerge.service.js` - 合并新版（M2 后半，docs/03 §6.3）：`merge`（取三份 mine / base / release → `core/publish/merge.mergeRelease` → 落 doc + run.progress + `run.archived`、挪 `sourceRelease / sourceVersion / mergedAt`；409 NOT_FORKED / SOURCE_GONE / UP_TO_DATE）、`sourceState`（课程 summary 的 source 格：latest / updateAvailable / gone）。
- `tutorPurge.service.js` - 删号级联里老师人格那一线（M2 后半，tutor 仓 docs/04 S14）：`purgeTutorForUser` 由 `branchAdmin.controller.purgeUserCascade` ⑩.7 懒 require（开关关着不装、删号不看开关）；两份清单 `PURGE_DELETE` / `PURGE_KEEP` 覆盖全部 `Tutor*` 模型（`tests/tutorPurge.spec.js` 对着模型目录查）；教材原件句柄进 `PendingAssetPurge`（raw）；别人从他老师开的课只标 `sourceOrphanedAt`。
- `tutorClaims.service.js` - 教授认领（instructorClaim）的人工核实队列（M2 后半（三），2026-09-29）：与通用举报队列同一张 `Report` 表、同一份处置正文（`reportResolve.service`），只是单独一条车道 —— `list`（阶段由 status + review.contactedAt 派生，待核实先来先处理，老师那一格现查）、`contact`（举报人收 ADMIN_NOTICE + `review` 留痕）、`verdict`（成立 → registry 下架 + 级联收尾 + 两头通知；不成立 → dismiss + 通知举报人）。
- `tutorMetrics.service.js` - M3 度量（tutor 仓 docs/06 §5.1）：`recordReferral`（白名单归一 → 唯一键 upsert，插进去才算记）、`metrics`（引流按来源聚合 / 跨产品激活 distinct + $in 按人去重 / 反哺 = 装了勾过的老师人格的账号数 / fork 7 天 = 核心包 `forkActivated`）
- `reportResolve.service.js` - 处置一条举报的正文（下架 / 删除 / 驳回 → 状态 / 处理人 → 同一对象其余待处理一起收尾），2026-09-29 从 `report.controller.resolveReport` 抽出：通用队列 PATCH 与人工核实队列裁定共用一份。
- `gameReport.service.js` - **对局 UGC 举报靶子**（2026-11-24：`user` / `game-entry` 两类）：`resolveGameReportTarget` 一处做「靶子存不存在 + 受理时要落哪些冗余上下文」（`user` → users；`game-entry` → 在某个房间文档的 `rounds[].entries[]` 里按 `entryId` 找，上下文 = roomCode / round / entryId / offenderUserId / prompt（截断 200 码点）/ videoUrl，**只从服务端库抄**、不收请求体）；批量现查 `targetPayloadsOfUsers` / `targetPayloadsOfGameEntries` 给管理端队列（一页一次查询，不逐条）；`Report.targetContext` 是这两类唯一的内容快照（房间过期整份删掉后仍答得出报的是哪条投稿）。
- `tutorLedger.service.js` - 订阅 core/ai/client 的 onUsage，每一发模型调用落一行 TutorUsage；`GET /api/tutor/usage-ledger` 用 core/measure 汇总（dogfood / 定价的量具）。

#### `server/src/controllers/scraper.controller.js`
**功能**: 外部内容抓取与批量导入控制器  
**路由**: `POST /api/scraper/fetch`、`POST /api/scraper/import-cover`、`GET /api/scraper/admin/platforms`、`GET /api/scraper/admin/history`、`POST /api/scraper/admin/crawl`  
**依赖**: axios, cheerio, AppError, Idea, ScraperJob

**核心能力**:
1. **Auto Fetch** (`/api/scraper/fetch`)
   - 支持通用网页 OpenGraph/Twitter/JSON-LD 提取（title/content/author/platform）
   - **BiliBili 视频特殊处理**:
     - 视频信息走官方接口 `/x/web-interface/view`（获取标题、描述、作者、封面等）
     - **标签信息走独立 API** `/x/tag/archive/tags`（因视频接口不返回 tags 字段）
     - 合并视频信息 + 标签信息返回完整数据
   - 返回 `coverImageUrl`（视频平台场景）用于新建页自动预填封面
   - 返回 `tags` 数组（包含视频标签 + 分区名 + 平台名）

2. **封面转存** (`/api/scraper/import-cover`)
  - 下载远程封面图片并转存到 Cloudinary（`ideahub/cover-images`）
  - 解决外链图片（如 B站）防盗链与临时文件系统图片丢失问题

3. **管理员批量导入** (`/api/scraper/admin/crawl`)
   - 平台：当前支持 BiliBili
   - 条件：关键词、最小播放量、抓取页数、扫描上限、创建上限
   - 自动创建 Quote External Website 的 Idea（填充 externalSource）
   - **详细日志**: 记录每个步骤的执行状态（用户角色、参数解析、候选获取、创意创建等）

4. **任务历史** (`/api/scraper/admin/history`)
   - 按时间倒序返回批量导入任务
   - 包含参数快照、执行状态、统计结果、错误信息

**错误处理**:
- URL/平台/参数非法 → 400
- 第三方请求失败 → 回退策略 + 错误信息
- 批量导入异常 → 任务状态写入 `failed` 并记录 errorMessage
- **调试支持**: 所有关键步骤输出 `[Admin Crawl]` 前缀日志便于排查

---

#### `server/src/routes/scraper.routes.js`
**功能**: 外部内容抓取与批量导入路由配置  
**端点**:
- `POST /api/scraper/fetch`（需登录）
- `POST /api/scraper/import-cover`（需登录）
- `GET /api/scraper/admin/platforms`（管理员）
- `GET /api/scraper/admin/history`（管理员）
- `POST /api/scraper/admin/crawl`（管理员）
**中间件**: `requireAuth`、`requireRole("admin")`  
**关联文件**: `scraper.controller.js`

---

#### `server/src/routes/workshop.routes.js`
**功能**: Creative Workshop 模板市场、模板编辑与应用路由  
**端点**:
- `GET /api/workshop/templates` - 浏览模板市场
- `GET /api/workshop/templates/mine` - 获取我的模板
- `GET /api/workshop/tag-insights` - 获取热门标签与热力图数据
- `GET /api/workshop/templates/:id` - 获取模板详情
- `GET /api/workshop/templates/:id/comments` - 获取模板评论
- `POST /api/workshop/templates/:id/comments` - 发表评论
- `POST /api/workshop/templates` - 创建模板
- `PUT /api/workshop/templates/:id` - 更新模板
- `POST /api/workshop/templates/:id/like` - 点赞模板
- `POST /api/workshop/templates/:id/bookmark` - 收藏模板
- `POST /api/workshop/templates/:id/apply` - 应用模板
- `POST /api/workshop/ai/edit` - 获取 AI 安全改版草稿
- `POST /api/workshop/ai/site-edit` - 获取全站编辑 AI 操作草案（节点/组件/页面背景）
- `GET /api/workshop/active-template` - 获取当前用户正在使用的模板
**中间件**: `optionalAuth`、`requireAuth`  
**关联文件**: `workshop.controller.js`

---

#### `server/src/models/WorkshopTemplate.js`
**功能**: 工坊模板主模型  
**职责**:
- 存储模板标题、摘要、预览图与 tags
- 存储模板主题配置（颜色、背景、卡片样式、自定义 CSS）
- 存储可拖拽首页布局 JSON（canvas + block items）
- 存储 `siteDraft`（按路由页面分组的节点样式、背景和挂件组件）
- 记录模板统计（浏览、点赞、收藏、评论、应用次数）
- 维护作者更新日志与模板版本兼容信息

---

#### `server/src/models/WorkshopTemplateComment.js`
**功能**: 模板评论模型  
**职责**:
- 记录模板下的评论内容与作者
- 支持模板详情页评论区
- 与模板 `stats.commentCount` 联动

---

#### `server/src/services/workshopAi.service.js`
**功能**: 工坊 AI 改版草稿服务（模板编辑 + 全站编辑）  
**职责**:
- 将模板主题、布局与用户指令组合为 AI 提示
- 对 AI 输出进行白名单解析与清洗
- 返回可预览的安全 draft，而不是直接写库
- 生成全站编辑操作集（`updateNodes`、`createWidgets`、`removeWidgetIds`、`pageBackground`）

---

#### `client/src/pages/WorkshopPage.tsx`
**功能**: Creative Workshop 模板市场页兼组件设置主入口  
**职责**:
- 在页面顶部嵌入 `SettingsComponentsPanel`，作为当前用户级组件设置主入口
- 展示推荐、最新、热门模板列表
- 在搜索框旁展示热门 tags 与最近搜索 tags
- 跳转到 workshop heat map 页面
- 展示“我的模板”和模板市场入口
- 根据 `siteTemplateEditor` 组件状态动态切换“新建模板”、编辑入口和禁用提示
- 监听 `ideahub:components-updated`，让顶部开关与下方模板入口实时联动

---

#### `client/src/pages/WorkshopEditorPage.tsx`
**功能**: 工坊模板编辑器  
**职责**:
- 编辑模板基础信息、tags、主题和分享状态
- 使用 `WorkshopLayoutCanvas` 进行可视化拖拽布局
- 支持 AI 改版草稿预览与应用
- 支持从全站编辑流程接收 `siteDraft` 并与模板一起保存
- 当 `?fromSiteEdit=1` 时提供发布元信息页面（标题/摘要/标签/封面）
- 写入作者更新日志

---

#### `client/src/components/SiteTemplateEditOverlay.tsx`
**功能**: 全站模板编辑覆盖层（挂载于 `App.tsx`）  
**职责**:
- 在任意页面启用节点选中高亮、右键样式编辑
- 支持 `Alt` 拖拽移动与 `Alt+Shift` 调整尺寸
- 维护页面级背景（image/video/gradient）上传与清理
- 管理本地草稿、撤销/重做（按钮 + 快捷键）和退出重置
- 对接全局 AI 助手并将草稿交接到模板发布页
- 启动前校验 `siteTemplateEditor` 组件是否已启用，未启用时拒绝进入全站编辑模式

---

#### `client/src/components/CompanionStage.tsx` / `CompanionChat.tsx` / `SceneBackgroundPicker.tsx`
**功能**: 首页看板娘数字人（会说话的 Live2D 陪聊）。详细说明见 client 仓 `docs/COMPANION.md`。
**职责**:
- `CompanionStage`：按需加载自托管的 Live2D 运行时（`public/live2d/runtime/`：Cubism Core + pixi 7 + pixi-live2d-display lipsync 补丁版），
  把 `public/live2d/mascot/` 的看板娘模型"站"到首页左列的留白区域；画布铺满左列 z-0，内容卡片在 z-10 之上
- `CompanionChat`：调用 `POST /api/companion/chat`（SSE）逐句拿到 `[情绪][face][action]` 标签，按句调 `POST /api/tts` 合成语音，
  串行"演出队列"驱动表情/动作/口型/字幕；未登录只拦发送（弹登录框）；语音开关与场景偏好只存 localStorage
- `SceneBackgroundPicker`：场景背景弹窗（默认深蓝 / 酒馆 / 卧室 / 书房 / 露台 / 咖啡馆 / 画室，`public/backgrounds/`）
- 配套纯逻辑模块在 `client/src/live2d/`（loader、companionModel）与 `client/src/companion/`（protocol、sse、speech、bus、scenes）

**实现备注**:
- 前端 face/action 枚举必须与服务端 `services/companion.service.js` 一字不差；未知值回退 normal/none
- 首页（`/`）上 `SiteLive2D` 主动卸载右下角挂件，避免两个模型同屏
- 模型本身的生成链路（Seedream 立绘 → See-through 拆层 → Cubism 自动脸部变形器 → 4096 贴图 → moc3）记录在 client 仓 `docs/COMPANION.md`

---

#### `client/src/components/SiteLive2D.tsx`
**功能**: 全站 Live2D 看板娘挂载器（挂载于 `App.tsx`）  
**职责**:
- 仅在 SPA 生命周期中初始化一次 Live2D widget，避免路由切换时重复创建节点
- 从 `client/public/live2d-widget/` 加载自托管 `waifu.css`、`waifu-tips.js`、`live2d.min.js` 与 chunk 文件
- 使用 `ideahub-waifu-tips.json` 提供适配 IdeaHub 导航和按钮的自定义提示语
- 启用基础工具按钮（随机一言、切换模型、截图、隐藏）并允许拖拽
- 通过 `SiteLive2D.css` 将看板娘固定到右下角，并在移动端缩放避免过度遮挡页面
- 首页（`/`）不挂载：首页由 `CompanionStage` 展示看板娘舞台，两者不同屏

**实现备注**:
- 按 `live2d-widget-master/README.md` 的自托管思路集成，不直接使用写死 CDN 路径的 `autoload.js`
- 默认模型 = **官方看板娘小梦**（2026-09-18 起）：组件设置里「用官方的」**库里存空串**（与模型市场 `official-mascot` 同一约定），但**回包给根相对路径** `/live2d/mascot/mascot.model3.json`（官网随站点打包了这份文件）——还开着的老版本官网页面会把 modelJsonUrl 原样交给挂件，回空串它就加载失败；写入时发空串或原样发回这个路径都存成空串（`toStoredLive2dSettings`，更新设置与上传模型包两处共用）。此前指向 Live2D 官方示例 Hiyori——示例数据按 Live2D Free Material License 对营收达到 1,000 万日元的运营方只许内部或监修用途，不能放在公开网站上，所以换掉；库里存着旧 Hiyori 默认地址的，读的时候当成空串（`components.controller` 的 `LEGACY_DEFAULT_MODEL_JSON_URL`）

---

#### `client/src/pages/HomePage.tsx`
**新增职责补充**:
- 当用户启用 `tagRank` 组件后，在首页搜索区显示 Tag Rank 搜索模式切换按钮
- 切换后复用原搜索输入框，但把建议来源切换为 Tag Rank 标签建议
- 在 Tag Rank 模式下提交搜索时，跳转到 `TagRankPage` 并通过 `?q=` 传入标签查询

---

#### `client/src/pages/TagRankPage.tsx`
**新增职责补充**:
- 支持读取 URL 查询参数 `q`
- 当从首页 Tag Rank 搜索模式跳转进入时，自动填充标签输入框并执行搜索

---

#### `client/src/components/SiteGlobalAiAssistant.tsx`
**功能**: 全站编辑 AI 助手独立面板  
**职责**:
- 发送自然语言指令到 `/api/workshop/ai/site-edit`
- 预览 AI 返回的多操作差异摘要
- 用户确认后应用操作，支持一次修改多个节点并创建挂件
- 支持挂件类型：`text`、`button`、`badge`、`image`、`card`、`link-list`、`form`

---

#### `client/src/pages/WorkshopTemplateDetailPage.tsx`
**功能**: 工坊模板详情页  
**职责**:
- 展示模板预览图、主题、布局摘要与兼容状态
- 支持点赞、收藏、应用模板
- 展示作者更新日志与评论区

---

#### `client/src/pages/WorkshopTagMapPage.tsx`
**功能**: 工坊模板热力图页  
**职责**:
- 按 tags 聚合共享模板
- 以热力图/聚类形式展示模板分布
- 支持从标签点位跳转模板详情

---

#### `server/src/workers/`
- `aiReview.worker.js` - AI评审轮询 worker（基于 `AiJob` 抢占 pending 任务）

---
- `tutor.worker.js` - 老师人格的长活：生成作业（TutorJob pending → runGenerate，串行）+ 30 分钟无动作的蒸馏（扫 TutorRun.lastTurnAt，`distill.idleFor` 防重复）。只在 0 号实例、开关就是 TUTOR_ENABLED。 M2 后半加回访到期扫表 `sweepReviewDue`（`TutorRun.nextReviewAt ≤ now` 且 `reviewNotifiedAt` 不等 → TUTOR_REVIEW_DUE，同一个到期时间只发一次，每分钟一次）。

## 账号安全联调 Checklist

完整联调清单已独立沉淀到 `server/ACCOUNT_SECURITY_CHECKLIST.md`。

建议在以下场景直接使用独立文档：

- 前后端联调前做逐项勾选
- 上线前做账号安全回归
- 排查 stale token、错误留存登录态、退出所有设备未生效等问题

覆盖范围：

- 改密轮换当前 token
- 退出所有设备使全部现有 token 失效
- 前置检查、操作步骤、成功判定、失败信号、联调结论模板
- 附录记录：黑名单防滥用与互相隐藏真实联调结果

---

## 更新记录

| 日期 | 版本 | 更新内容 |
|------|------|---------|
| 2026-11-30 | — | **注册加固（`POST /api/auth/register`）**：① 第一层（默认生效、不改请求形状）：新 `utils/registerPolicy.js`（开关与参数的唯一实现：`REGISTER_RATE_IP_HOUR=5`、`REGISTER_RATE_IP_DAY=10`、`REGISTER_REQUIRE_OTP=off`）、新 `middleware/registerRateLimit.js`（复用 `rateLimit` 的 Redis / 进程内桶，两道窗口；超限 429 `REGISTER_RATE_LIMITED` + `Retry-After` / `details.retryAfter`），`auth.routes.js` 把原来形同摆设的单道 30/时换成这两道；同邮箱 / 同用户名重复仍 409，回包 code 从误填的 `SERVER_ERROR` 改成 `DUPLICATE`。② 第二层（默认关）：`REGISTER_REQUIRE_OTP=on` 时注册必须带 `code`（`/api/auth/email/register/start` 发码，复用 `otp.service.verifyOtp` 与 `email_register` purpose），缺码 403 `OTP_REQUIRED`，验过建号 `emailVerified=true`；`GET /api/auth/capabilities` 加 `registerRequiresOtp`；`config/preflight.js` 对认不出的开关值报配置错误（不能静默当关）。③ 文档：`docs/api-contract.md`「注册加固（2026-11-30）」、`.env.example`、`SECURITY_HARDENING.md` 的限流阈值。④ 测试：新 `tests/registerRateLimit.spec.js` 7 条（小时 / 天命中、按 IP 分桶、失败请求也计数、Retry-After 形状、默认值与 env 解析）、新 `tests/registerHardening.spec.js` 10 条（默认关老流程不受影响、409 与 code、OTP 缺码 403 / 错码 400 / 带码 201 / 重放 400、能力位、preflight 写错值）。 |
| 2026-11-29 | — | **工坊对局 · 创意对对碰 · 段内桌面快照（`seatTable`，重连恢复摆到一半的牌桌）**（App 侧实现正本 `src/studio/game/duel/tableSnapshot.ts` 的 `DuelSeatSnapshot`；服务端只存**摆上桌的那几张**，`hand` / `trash` 仍是本机事实）。① 模型：`GameRoom.members[].seatTable`（`{ round, roles:[string\|null ×4], scene, items:[{roleCardId,itemCardId}], deckId, deckHash }`；卡组指纹只内部用、不对外下发）。② `config/gameDuel`：`parseSeatTable`（PUT 与交片体共用的**唯一形状入口**；`null` = 清空；6 个 `BAD_SEAT_TABLE` reason；`TABLE_ROLES=4` / `TABLE_ITEMS_MAX=16` 防呆）、`TABLE_ROLES` / `TABLE_ITEMS_MAX`。③ 写入两条路：新端点 `PUT /api/game/rooms/:code/rounds/seat-table`（成员、duel 专属、不广播）与 `POST .../rounds/entries` 可选 `seatTable`（与交片同一次原子写）；段号必须等于当前段 → `409 STALE_TABLE`（PUT 另用 `rounds:{$size}` 防与 `next` 并发；`members.$[m]` 显式 arrayFilters —— 位置 `$` 在两个数组条件时会绑错元素）。④ 读：房间 / 回合快照只给本人，观众 / 他人 `null`；段号不符 / 卡组指纹不符 / 脏数据回 `null` 不报错；经典房连键都不出现、写端点 `409 NOT_DUEL`、交片体整份忽略。⑤ 文档 `docs/api-contract.md`「工坊对局：创意对对碰」新增「段内桌面快照」（贴 App 原文 JSON + 同源同步声明）、端点 / 观众矩阵 / 交片体 / 快照字段 / 测试；过程记 `docs/duel-table-seats-notes.md`。⑥ 测试：新 `tests/gameDuelSeatTable.spec.js` 29 条（三处读回一致、交片内联、两条路旧段 409、翻段后读回 null、成员 / 观众 / 路人隔离、经典房零键、null 清空、14 种坏形状、指纹漂 / 脏数据降级、未开局 404）。 |
| 2026-11-29 | — | **工坊对局 · 创意对对碰（duel，服务端接入）**（App 侧已实现，设计正本 app 仓 `docs/duel-mode.md` §9.8；规则 6 段 × 10 秒、无金币 / 利息 / 商店 / 事件 / 风格、无 HP / 不扣血 / 不淘汰，计分与券与经典**同一套**）。① 新 `config/gameDuel.js`（规则表 + 卡组合法性的唯一实现：6 段、每段 5 张、40~50 张、人物 ≥3、场景 ≥1、8 个 `BAD_DECK` 原因码、`deckHashOf`、累计榜 / 胜者、`GAME_DUEL=off` 急停）。② `config/gameRoom.js`：`MODES` / `QUEUE_MODES` / `MATCH_SEATS` 加 `duel4` / `duel8`（**与 match4 / match8 分池** —— 拿 match4 代跑会让老客户端进错规则且零报错）、`rulesOfMode` / `rulesOf`（房间按哪套规则打，唯一判据）/ `enabledModes`（急停时健康端点不列那两种）。③ 模型：`GameRoom.rules`（classic / duel，建房时由模式钉下）、`members[].deck`（卡组元数据，经典房 null）、结算行 `damage` / `hp` / `eliminated` 改为可空（duel 不写这三格）；`GameQueue.deck`（撮合时搬进成员）。④ 服务：建房 / 进房 / 准备 / 排队收 `deck`（坏卡组 400 `BAD_DECK` + 原因码，落库只留元数据 + 卡种计数）、进房后冻住（409 `DECK_LOCKED`）、开局再判一次全员卡组（400 `BAD_DECK` + `playerId`）、快照加 `rules` / `maxRounds` / `segmentSeconds` / `currentRound` / `roundsPlayed` / `members[].deck`（duel 房 `hp: null`）；回合引擎 `gameOverOf` 的 duel 分支 = 第 6 段打满、胜者 = 累计段分最高，`settle` 不扣血 / 不淘汰 / 榜上无那三格，`eventContextOf` 对 duel 房 404 `NO_EVENT`（跳过事件回合），回合快照加 `deck`（重连重发手牌）。⑤ `/api/ark/health` 加 `gameDuel`（老服务端没有 → App 藏入口）。⑥ 文档 `docs/api-contract.md`「工坊对局：创意对对碰（duel）」+ 房间 / 回合两节的 cross-ref、`.env.example` 的 `GAME_DUEL`。⑦ 测试：新 `tests/gameDuel.spec.js` 25 条（8 个原因码 / duel4·duel8 撮合与分池 / 四道卡组闸 / 打满 6 段不扣血不淘汰 + GAME_OVER 胜者 / 事件 NO_EVENT 与经典对照 / 经典扣血照旧 / 重连三样字段 / 券同一套 / 能力位与急停）；`tests/gameRoom.spec.js` / `tests/gameHistory.spec.js` / `tests/arkProxy.spec.js` 的成员与 health 期望补 duel 的加字段。**没做**：交片收 `deck` 元数据（卡组只在成员上，避免第二处真相）、服务端抽牌 / 手牌 / 废纸篓（本机状态）。 |
| 2026-11-29 | — | **游客账号（真实游客登录，服务端）**：`POST /api/auth/guest`（设备键 → 匿名账号，幂等）+ `POST /api/auth/guest/upgrade/{start,verify}`（验码绑定邮箱/手机号+密码，**同一个 `_id`**）+ 游客写操作闸 + 清理标记脚本。① `models/User.js`：`guest` / `guestKeyHash`（sparse+unique，只存 `sha256(guestKey+GUEST_KEY_PEPPER)`）/ `guestExpiresAt`（90 天滑动）/ `guestLastSeenAt` / `guestUpgradedAt` / `guestExpiredAt` / `guestPurgeMarkedAt`；`username/email` 的 required 改成按 `guest===true` 判断（正式用户语义不变），游客落库前由 `pre("validate")` 填 hash 派生的合成身份（唯一索引照旧，不用改线上索引）。② 新 `utils/guest.js`（设备键归一/hash/合成身份/有效期，一处实现）、`utils/phone.js`（从 authOtp.controller 抽出的手机号归一，两处共用）、`services/guest.service.js`（找/建/续期/过期摘设备键，E11000 回读赢家）、`controllers/guest.controller.js`、`middleware/guest.js`（`guestWriteGate` 拦写 + `guestPlayGate` 整段拦 `/api/game`）、`tokenWallet.service` / `gameTicket.service` 的游客分支（不建钱包 → 全 0 只读快照；不懒发月度券）。③ `app.js` 集中挂闸：**/api/game 全拦**（全部方法；大厅 / 公开房列表 / 房间 / 观战 / 对局 / 券 —— 连 GET 也 403）、**AI 生成拦**（`/api/ark` `/api/tts` `/api/asr` `/api/minimax` `/api/runway` 的非 GET、`/api/companion/chat`、`/api/support/chat`、`/api/arena/suggest`、`/api/chat` 会话写、`/api/tutor` 全部写；health / voices / 任务查询这些读放行）、以及**写操作拦**（ideas/users/messages/groups/workshop/scenarios/personas/bounties/tag-rank/memes/live2d-models/voice-templates/uploads/speaking-style/standpoint/me-wallet/branch/pay）；分支 `/videos/:id/play`、`/assets/:kind/:key/view`、支付回调、举报维权、客服工单放行。④ `serializeAuthUser` 加 `guest` / `guestExpiresAt`（游客 `email` 恒 `""`）；`requireAuth` / `optionalAuth` 的 select 补 `guest`；`GET /api/auth/capabilities` 加 `guestEnabled` / `guestUpgrade` / `guests`（`{ browse:true, play:false, write:false, aiGenerate:false, aiCredits:0, tickets:0 }`）（`GUEST_ACCOUNTS=off` → 503 `GUEST_ACCOUNTS_OFF`）。⑤ 限流：IP 30/h、设备键 10/h、升级发码 10/h、验码 30/h（`GUEST_RATE_*` / `GUEST_UPGRADE_*`）。⑥ `scripts/markInactiveGuests.js`（`npm run mark:inactive-guests`，默认 dry-run，`--mark` 只写 `guestPurgeMarkedAt`，**不删数据**）。⑦ 文档：`docs/api-contract.md`「游客账号（2026-11-29）」、`.env.example`。测试：`tests/guest.spec.js` 26 条（幂等 / 缺设备键 400 / 游戏全拦 / AI 生成拦 / 浏览放行与 `guests` 能力位 / 游客 AI 额度=0 且不建钱包 / 游客券=0 且不懒发 / 升级保持 userId 且旧 token 作废、升级后才发额度与券 / 老正式用户不受影响 / 过期重建）。**没做**：老账号合并（`merge`，App 设计 §D3 情况 B 选「去登录」）、真删游客数据、按设备/IP 去重新人额度。 |
| 2026-11-28 | — | **发布记录 · PR #164（联机计分链的两个计分输入 + 每段 `phaseScores`）已合并并部署**（记在「更新记录」里：本仓没有 CHANGELOG / RELEASES，`docs/api-contract.md` 也没有发布记录段，功能说明见下面那行）。① 合前：`gh pr checks 164` → `jest` 绿（[run 46207914125](https://github.com/TianbinLiu/ideahub-server/actions/runs/46207914125)：116 suites / 2650 tests 全过，含新 `tests/gameScoring.spec.js` 12 条），`mergeable=MERGEABLE`、`mergeStateStatus=CLEAN`。② 合并：仓库习惯是 merge commit（`git log` 里全是 `Merge pull request #…`），`gh pr merge 164 --merge --delete-branch` → merge commit `182bb05`（`182bb051cac2013f5dcd22775e6f29749966e906`，分支已删）。③ 部署：`.github/workflows/deploy.yml` 监听 `push: main` → SSH 到 ECS 跑 `/var/www/ideahub-server/deploy.sh`（`git reset --hard origin/main` → `npm ci` → 配置自检 → 模块加载自检 → pm2 cluster reload → 本机 `/api/health` 探 10 次，任一步失败退出非零）；[Deploy to ECS run 46215268934](https://github.com/TianbinLiu/ideahub-server/actions/runs/46215268934) 成功，run 的 `headSha` = 182bb05，02:19:44Z→02:20:23Z（39s，deploy job 35s）。④ 线上健康：`GET https://api.ideahubs.org/api/health` = **200** `{ok:true,message:"IdeaHub server is running!"}`（02:20:34Z，0.63s）。⑤ 版本对齐：`/api/health` **不回**版本号 / commit（只有 `ok` / `message` / `time`），所以按「部署 run 的 `headSha` = merge commit = origin/main」对齐，线上树由 deploy.sh 的 `git reset --hard origin/main` 钉住；契约自检是静态逐项核对（`config/gameScoring.js` 五个系数 100 / 20 / 6 / 4 / 12 与 `SEGMENT_SECONDS=10`、`models/GameRoom.js` 的 `roles` / `items`（entries 与 settlement.ranking，default 0）、`gameRound.service` 的 `entryInputOf` / `phaseScoresOf`、`docs/api-contract.md`「段分账本 phaseScores」四处一致），未另跑全量 jest（CI 已跑）。⑥ 无异常、无需回滚。 |
| 2026-11-28 | — | **工坊对局 · 联机计分链的两个计分输入 + 每段段分账本 `phaseScores`**（App 侧计分链见 app 仓 `docs/game-scoring.md`、`src/studio/game/scoring.ts`：段分 = 100 + 20×人物卡 + 6×道具卡 + 4×赞 + 12×票，一局 = 6 段 × 10 秒相加；此前服务端 `RemoteSettlement.ranking` 只有 likes / votes / composite，联机实时排行榜不弹）。① 新 `config/gameScoring.js`：五个系数 + `SEGMENT_SECONDS=10` + `segmentScoreOf` / `phaseScoreEntryOf` / `phaseScoreOf`（与 App 逐字一致，文件头写明"改一处要同步"；服务端只此一处）。② `models/GameRoom.js`：`rounds[].entries[]` 与 `settlement.ranking[]` 加 `roles` / `items`（Number、default 0；老数据缺失读作 0）。③ `services/gameRound.service.js`：`entryInputOf` 收两个可选非负整数（缺省 0；坏值 400 `BAD_ENTRY_FIELD`；`config/gameRound.CARD_COUNT_MAX=64` 防呆），覆盖提交逐字段 `$set` 一起换；`settle` 把两个数写进结算榜并下发 `settlement.phaseScores`（**到这一回合为止**每段一条，长度 = 已结算段数；幂等回同一本账），`getHistory` 每个已结算回合带"到那一回合为止"的账本；账本由落库的 `settlement.ranking` **现算**（不另存段分，避免第二处真相）。④ 文档：`docs/api-contract.md`「回合引擎」交片请求体 / 数据落点 / 结算回包 / 新「段分账本 phaseScores」/ 历史回合 / 错误码。⑤ 测试：新 `tests/gameScoring.spec.js` 12 条（公式与坏值 / 交片缺字段·0·正常 / 覆盖 / 坏值 400 / ranking 顺序稳定 / phaseScores 长度与多段 / 老结算行兼容）。**没做**：把每段段分冻结落库（改系数会连历史回合一起重算）、App 端接入（本仓只下发）。 |
| 2026-11-24 | — | **工坊对局 · 公开房列表 + 观战**。① 建房 `POST /api/game/rooms` 接受 `visibility: "public"\\|"private"`（**缺省 private**；老客户端不带这一位 → 还是私人房；别的值 400 `BAD_VISIBILITY`），`models/GameRoom` 加 `visibility`（enum，default private）与 `spectators[{userId, joinedAt}]`（上限 20、与 members 互斥），索引 `{visibility, status, createdAt:-1}`；老房间缺 `visibility` 读时按 private（`visibilityOf` 一处判，不写迁移）。② 新 `GET /api/game/rooms?visibility=public&state=waiting&mode=&page=1&limit=20` → `{ok, visibility, state, mode, page, limit, total, hasMore, rooms:[{code,mode,seats,members(人数),hostName,createdAt,state,joinable}]}`：**只列 public**、`createdAt` 倒序（同秒按 `_id` 兜底）、分页；**过期 / 0 人 / 满员（state=waiting 时）不列**（择一：不列，而不是列出来标 `joinable:false`；显式查 `playing` / `over` 时才列且 `joinable:false`）；`GAME_PUBLIC_ROOMS=off` 急停 → 503 `GAME_PUBLIC_ROOMS_OFF`（只关列表，建房照旧认 visibility）。③ 观战：`POST /api/game/rooms/:code/spectate` → `{ok, spectating, already, code, roomId, joinedAt, spectators:{count}, room(快照)}`，不占座、不写 members，容量（`$size < 20`）+「不是成员 / 不是观众」写进**同一个**原子更新（满员 429 `TOO_MANY_SPECTATORS`；已在席上幂等 `already:true`；已是玩家 409 `ALREADY_IN_ROOM`）；`POST .../spectate/leave` **只拉 spectators、不碰 members**（与玩家 leave 分开；幂等 `left:false`）；`join` 会把同一个人从观众席拉出来。④ 权限：观众可读房间快照 / `rounds/current` / `rounds/history` / SSE；所有玩家写操作（交片 / 点赞 / 投票 / 推进阶段 / 开局 / 踢人 / 准备 / 结算 / next / 选事件）统一 **403 `SPECTATOR_NOT_ALLOWED`** —— 判据只有 `gameRoom.service.spectatorWriteDenial` 一处，所有写端点在读完房间的第一件事就问它（排在 NOT_HOST / 阶段判定之前）。⑤ 观众进席 / 出席 / 读快照 / 读回合 / 连 SSE **都不续命**（不写 `lastSeenAt`）；房间过期懒清理删整份文档 = 观众行一起级联。⑥ `/api/ark/health` 加 `gamePublicRooms` / `gameSpectators`（各自开关）；`GAME_SPECTATORS=off` → 进 / 出观众席 503 `GAME_SPECTATORS_OFF`（已在席上的人读取照旧）。⑦ 文档：`docs/api-contract.md` 新「工坊对局：公开房列表与观战」（端点 / 列表判据 / 权限矩阵 / 数据落点与上限 / 开关与能力位 / 还没做）+ 房间快照 / 端点表 / 错误码 / 能力位 / SSE 同步、`.env.example` 两段开关。⑧ 测试：新 `tests/gameSpectate.spec.js` 24 条（public 缺省 private / 只列 public / 倒序分页 / 满员不列 / 过期不列 / 参数校验 / 观战不占座 / 幂等 / 上限 429 / 与 join 互斥 / leave 分开 / 过期级联 / 读不续命 / 读写权限矩阵 / 观众不阻止开局 / 能力位与两个急停）。**没做**：观众聊天 / 礼物 / 打赏、公开房筛选进阶（人数 / 档位 / 好友 / 游标分页）、观众上限可配、观战回放（依赖历史持久化） |
| 2026-11-24 | — | **工坊对局 · 历史回合 + 战绩读取（App 的「战绩 + 每回合影片回放」）**。① 新端点 `GET /api/game/rooms/:code/rounds/history`（`routes/gameRoom.routes.js`，房间成员、轮询档限流 240）：一次返回 `{room:{code,state,winners,finishedAt}, rounds:[{round, settled, entries:[{entryId,userId,name,prompt,cardNames,videoUrl,posterUrl,placeholder,modelTier,likes,votes}], settlement?}], summary:{roundsPlayed, perPlayer:[{userId,name,hp,wins,likesTotal,votesTotal,bestRound?}]}}` —— **全部回合**（含正在打的，`settled:false`）、**按 round 升序**、不翻页；`settlement` 只在已结算回合出现。② `services/gameRound.service.getHistory`（**唯一实现**）：名字一次查全（投稿 + 结算榜 + 成员），`settlementOf` 加可选 `names` 复用；按座位的投稿排序与「弃权不计给谁」的计数抽成 `orderedEntriesOf` / `countsOf`，回合快照 / 结算 / 历史三处共用（铁律六）；`gameRoom.service` 导出 `stateOf` / `isoOf` 给同一套对外形状用。③ 权限与过期：只有成员能读（**403 `NOT_IN_ROOM`** —— 读接口用 403，回合写接口那条 409 是状态冲突），成员读续命 `lastSeenAt`；房间过期被懒清理 → 404 `ROOM_NOT_FOUND`（历史内嵌在房间文档里，随房间一起没）。④ `config/gameHistory.js`：`GAME_HISTORY=off` 急停 → 只有这个端点 503 `GAME_HISTORY_OFF`；闸注册在 `GAME_ROUNDS` 闸**之后**（回合引擎关掉时先回 `GAME_ROUNDS_OFF`）。⑤ `/api/ark/health` 加 `gameHistory`（`gameRoom && gameRound && gameHistory` 三个开关都开着才 true）。⑥ 文档：`docs/api-contract.md`「工坊对局：回合引擎」加「历史回合与战绩」（含 summary 口径表）+ 端点 / 错误码 / 开关与能力位 / 「还没做」（历史持久化与观战仍未做）、`.env.example`、`docs/ONBOARDING.md`。⑦ 测试：新增 `tests/gameHistory.spec.js` 9 条（形状与升序 / settled 与 settlement 只在已结算回合同 / 两回合 summary 手算口径 / over 的 winners 与 finishedAt / 非成员 403 与未登录 401 / 不存在与过期 404（过期硬删）/ 成员读续命 / 能力位 / `GAME_HISTORY`、`GAME_ROUNDS`、`GAME_ROOMS` 三个闸的先后），`tests/arkProxy.spec.js` 的 health 期望补一位。**没做**：历史另存独立集合（跨房间持久战绩 / 公开回放）、观战、分页（一局最多 8 回合） |
| 2026-11-24 | — | **工坊对局 · 对局里的 UGC 可被举报（App 那格举报键的服务端）**。① `Report.TARGET_TYPES` 加 `user`（玩家本人，targetId = users._id）与 `game-entry`（回合投稿，targetId = entryId）：`POST /api/branch/reports` 接受这两类，且**必须校验靶子存在**（404 `TARGET_NOT_FOUND`，`utils/http.failWith` 自定义码；`game-entry` 在某个 `gamerooms.rounds[].entries[]` 里找得到）；重复举报照旧 409 `DUPLICATE`（**去重预检排在存在性校验之前** —— 靶子后来被删 / 过期也不把"已受理过"说成"没报上"）。② 新 `services/gameReport.service.js`（两类靶子的存在性 + 受理时落的冗余上下文 + 管理端批量现查，**一处判据**）；`Report.targetContext`（`{ offenderUserId, roomCode, round, entryId, prompt（截断 200 码点）, videoUrl }`，只有这两类有，**只从服务端库抄、不收请求体**：房间过期整份删掉后仍答得出报的是哪条投稿）；`report.controller.resolveTargets` 多两种 target 形状（user：userId / username / banned / deactivated；game-entry：entryId / roomCode / round / userId / username / prompt / …，查不到仍 `exists:false`）；`takedown.service` registry 加两项、**两格都空**（处置本轮没做：takedown / delete 如实 400，`user` 的封人走 `POST /api/admin/branch/users/:id/ban`，`game-entry` 没有独立隐藏位，管理员只有 dismiss）；`nciiTakedown.NOT_USER_MEDIA` 登记 `Report.videoUrl`（冗余上下文里那一格是**引用副本**、指向 GameRoom 已登记的那条视频，不算独立的用户影像 —— 模型字段扫描用例要求每一格都有决定）。③ `GameRoom.rounds[].entries[].entryId`（ObjectId，首次交片生成、**覆盖提交不变**；`submitEntry` 覆盖走逐字段 `$set`、`entryId` 只在老投稿没 id 时补）+ 索引 `{ "rounds.entries.entryId": 1 }`；`GET rounds/current` 的 entries 带 `entryId`（老房间存量投稿 null，重交一次就有）。④ `/api/ark/health` 加 `gameReports: true`（App 见不到就不摆那两格键）。⑤ 文档：`docs/api-contract.md`「举报 · 对局里的两类对象」+ target 表 / 交片与回合快照 / 能力位 / 「还没做」。⑥ 测试：新 `tests/gameReport.spec.js` 10 条（两类受理与冗余上下文 / 200 码点截断 / 404 / 409（含靶子已删仍 409）/ 管理端两类 target 与房间清理后 targetContext 还在 / 处置 400 且举报原地 pending / 能力位），`tests/gameRound.spec.js` +1（entryId 覆盖不变 + 快照带它），`tests/takedownRegistry.spec.js` +1，`tests/report.spec.js` 的枚举反例从 "user" 换成 "scenario"，`tests/arkProxy.spec.js` 的 health 期望补一位。**没做**：这两类的后台处置（封人仍走账号治理线、game-entry 无删除 / 下架入口）、对局外（大厅 / 匹配）的玩家举报入口 |
| 2026-11-24 | — | **工坊对局 · SSE 推送改成跨实例（Redis pub/sub，取代原「单实例」语义）**。① `services/gameRoomBus.js`：对外签名 `publish(code)` / `subscribe(code, listener)` 不变（调用方一行没改）；频道仍是 `game-room:<CODE>`，每个实例启动 `PSUBSCRIBE game-room:*` 一次（不做按房订阅：省掉 0→1 / 归零的订阅状态机与竞态，代价只是多收别人房间几十字节）；`publish` **先本进程 emit 再 PUBLISH**（本地延迟不变、返回值仍是本进程人数），消息体 `{instanceId, room: CODE}`，收到自己的回环按 `instanceId` 丢掉 —— 每个实例恰好分发一次；订阅者归零不退订，收到没人听的房号直接丢。② 降级：没有 `REDIS_URL` / redis 加载失败 / 连不上 / 订阅失败 / 断线重连中 → 只本地广播（warn 一次），`/api/ark/health` 新增 `gameRoomStreamShared`（`gameRoom.enabled() && isShared()`；false = 只有本实例能收到，App 不能删轮询）；node-redis 自动重连并重放 PSUBSCRIBE（上限 5 秒一次、不放弃），恢复后能力位自己变回 true。③ 生命周期：订阅 / 发布各一条连接的单例；`index.js` 优雅退出多调一次 `gameRoomBus.close()`（退订 + quit，超时 destroy）。④ 文档：`docs/api-contract.md`「推送」的 ★★、能力位表与「还没做」、`.env.example` 的 `REDIS_URL`、`docs/ONBOARDING.md`。⑤ 测试：新增 `tests/gameRoomBusRedis.spec.js` 6 条（两个独立 bus A→B 投递、A 只收一次、发布方无人订阅也照发、退订/归零、没人订阅丢弃、无 Redis 降级 + 能力位 false + 非法/不可用 REDIS_URL 不崩只 warn 一次），`tests/arkProxy.spec.js` / `tests/gameRoom.spec.js` 的 health 期望补 `gameRoomStreamShared`；`tests/gameRoomStream.spec.js` 16 条照旧全绿。**没做**：多机房 / 跨 Redis、`Last-Event-ID` 续帧、gzip |
| 2026-11-23 | — | **工坊对局 · SSE 推送（G5 联机第四块：把 App 的 2 秒轮询换成服务端推送）**。① 新 `services/gameRoomBus.js`：进程内 `EventEmitter` 按房号广播「这间房变了」（不带数据 —— 快照是看的人视角），每间房 64 listener 上限、退订幂等 / 归零清理；★★ 单实例语义（pm2 cluster 各一份，跨实例靠轮询兜底，换 Redis pub/sub 时接口不变）。② 新 `services/gameRoomStream.service.js`：`GET /api/game/rooms/:code/stream`（`text/event-stream`）建连即 `event: snapshot`（`{room, round}` 与两个 GET 同形；无回合 `round:null`）→ 有变化 `event: update`；`event: ping` 每 20 秒（data 空串）；`GAME_ROOMS_OFF` / `ROOM_NOT_FOUND` / `NOT_IN_ROOM` 等推 `event: error` 后关闭；每用户同时 2 条（超出 HTTP 429 `TOO_MANY_STREAMS`）；连接寿命 30 分钟，到期 `event: end` 再关；`res.close` 统一退订 / 清定时器 / 释放名额；每 60 秒续命 `lastSeenAt`。鉴权 `Authorization: Bearer` 或 `?token=`（同一套 requireAuth，只在这条路由上把 query token 搬进头）。③ `routes/gameRoom.routes.js`：写路由统一 `replyWrite` → `bumpRoom`（**唯一 emit 口**：join / leave / ready / start / kick、rounds start / entries / phase / like / vote / settle / next、events choice；失败不推，`next` 的 `GAME_OVER` 例外因为落了 over）；SSE 路由注册在 `GAME_ROOMS` 闸之前（关着时回 error 帧而不是 JSON 503）。④ `config/gameRoom.js` 加 `STREAM_MAX_PER_USER=2` / `streamHeartbeatMs`（`GAME_STREAM_HEARTBEAT_SEC` 20）/ `streamMaxLifetimeMs`（`GAME_STREAM_MAX_SEC` 1800）；`/api/ark/health` 加 `gameRoomStream`（`GAME_ROOMS=off` 时 false；★ 不代表跨实例实时）。⑤ 文档 `docs/api-contract.md`「工坊对局：推送（SSE）」、`.env.example`、`docs/ONBOARDING.md`。⑥ 测试：新增 `tests/gameRoomStream.spec.js` 16 条（snapshot / 写操作链 update / 失败不推 / 心跳帧 / 寿命 end / 三类 error 后关闭 / ?token= 与 401 / 2 条上限与释放 / 客户端断开·房间被删·建连失败三种清理 / bus 上限与退订 / 帧格式），`tests/gameRoom.spec.js` 与 `tests/arkProxy.spec.js` 的 health 期望补 `gameRoomStream`。**没做**：跨实例广播（Redis pub/sub）、`Last-Event-ID` 续帧、gzip、房间内事件（谁选了什么）入流 |
| 2026-11-23 | — | **工坊对局 · 回合间事件 + 结束状态对外可见（G5 联机第三块）**（设计正本 app 仓 `docs/workshop-game-design.md` §2.3b、`src/studio/game/rules.ts` 的 `GAME_EVENTS` / `EVENT_AFTER_ROUNDS`）。① 新 `config/gameEvent.js`：事件表（`model-arms-race` / `inspiration-burst` / `supply-drop`，id / cost / effects 与 App 逐字一致；`effects` 拆 **server**（只有 `hp`，服务端落）与 **client**（金币 / 模型档位 / 道具上限 / 免费刷新，原样交给 App 本地落））、`EVENT_AFTER_ROUNDS=[2,4,6]`、`SKIP_PICK`、`GAME_EVENTS_API=off` 急停；抽选 `eventFor(roomCode, round)` = `sha256("game-event:<code>:<eventId>")` 排序、按事件回合下标取牌（纯函数：同房间同回合所有人一致；一局三次不重样；不需要在房间上存「已经抽过什么」）。② `models/GameRoom.js`：`rounds[].eventPicks[]`（一人一行、第一选作数、不存事件 id —— 事件是纯函数）、房间 `status` 加 `over`、`winners[]` / `finishedAt`。③ `services/gameRound.service.js`：`getRoundEvent` / `chooseRoundEvent`（前置闸 `eventContextOf` 一处：成员 / 未淘汰 / 当前回合 `settled` / 未 `GAME_OVER` / 是事件回合；选择**幂等 + hp 只落一次** = 同一次原子更新里 `$push` 选择 + `$set` 绝对血量，条件带 `eventPicks.userId:{$ne:me}` 与「下一回合还没建」，没匹配上重读、第一选作数）、`nextRound` 在 `GAME_OVER` 时 `markRoomOver` 落库 `over` + winners + finishedAt（之前 winners 只在房主那一发回包里）。④ 快照 `snapshotOf` 加 `state`（waiting/playing/over，`stateOf` 一处映射）/ `winners`（over 时 userId 数组，**空数组 = 平局**）/ `finishedAt`（未结束是 null），`startBlockedBy` 加 `over`；`over` 房按 30 分钟那档寿命清理、且不算「还在一间房里」（打完一局不挡下一局）。⑤ 路由 `GET / POST /api/game/rooms/:code/rounds/events[/choice]` + `GAME_EVENTS_API=off` 的 503 闸 + `/api/ark/health` 的 `gameEvents`。⑥ 测试 `tests/gameEvent.spec.js`（10 条：确定性 / 可读窗口 / 幂等 / hp 一次 / 效果拆分 / `GAME_OVER` / 开关）+ `tests/gameRound.spec.js`（+3 条：over 落库 / 平局空数组 / 未结束快照） |
| 2026-11-23 | — | **工坊对局 · 回合引擎（GameRound，G5 联机第二块）**（设计正本 app 仓 `docs/workshop-game-design.md` §2.0/§2.5、`docs/game-rules-engine.md` §5-8、`src/studio/game/rules.ts`）。① 数据：回合内嵌在 `models/GameRoom.js` 的 `rounds[]`（`{round, phase, entries[], likes[], votes[], settlement}`；**不另开集合** —— 一桌 ≤8 人 × 几十 KB，删房间 = 回合数据一起没、无需第二处级联；点赞 / 投票状态存**回合上**，因为「一人一条一次」要写进同一次原子更新的条件），成员加 `hp`（开局 100、0 = 淘汰；不另存 eliminated 布尔）。② `config/gameRound.js`：初始 100 血、`DAMAGE_LADDER [20,15,10]` / 其余 5 / 步长 5、`winnerTargetOf = min(2, 开局人数−1)`、提示词 80 字 / 卡名 ≤20×64 / URL ≤2048、`GAME_ROUNDS=off` 总开关。③ `services/gameRound.service.js`（**唯一实现**）：`startRound`（仅房主、`playing`、`rounds:{$size:0}` 原子闸）/ `submitEntry`（一人一条、重复覆盖；替换→追加→再替换的两步原子 upsert）/ `getCurrent`（计数 + `likedByMe`/`votedByMe`，不暴露投票对象；成员读续命）/ `setPhase`（screening 要全员交片 → `NOT_ALL_SUBMITTED` 带 `waitingOn`；voting 从 screening 进）/ `likeEntry`/`voteEntry`（`{rounds:{$elemMatch:{round,phase,"likes.userId":{$ne:uid}}}}` 一次原子更新；幂等；不能给自己；弃权也留一行）/ `settle`（竞赛排名 + 综合名次 `composite` 不并列（composite → voteRank → votes → likes → userId）+ 扣血绝对值先落库、再抢 `voting→settled` 只结算一次；房主可提前、全员投完任何成员可触发）/ `nextRound`（+1、当前回合从空开始、历史保留；`gameOverOf` → `GAME_OVER` + winners）。扣血公式与 App `damageForRank` 逐字一致：4 人 5/10/15/20、8 人 10/10/10/10/10/20/30/40、3 人 5/10/15、2 人 5/10（`winnerTargetOf` 让 2 人局剩 1 人才结束，不照字面「剩 ≤2 人」在开局就收局）。④ 路由 `routes/gameRoom.routes.js` 加 8 条回合端点（`/rooms/:code/rounds/start|entries|current|phase|like|vote|settle|next`）；`GAME_ROUNDS=off` 503 闸只挂 `/rooms/:code/rounds`；`/api/ark/health` 加 `gameRounds`；房间快照 `members[]` 带 `hp`；NCII 副本检索登记表 `MEDIA_SOURCES` 加 `GameRoom.rounds.entries.videoUrl|posterUrl`（回合作的视频 / 封面被别人转贴也搜得到，`tests/nciiTakedown.spec.js` 加一条两层数组检索用例）。⑤ 文档：`docs/api-contract.md`「工坊对局：回合引擎」、`.env.example`、`docs/ONBOARDING.md`。测试：新增 `tests/gameRound.spec.js` 26 条（扣血 2/3/4/8 人与胜者名额 / 开回合三道门 / 重复交片覆盖与字段校验 / 全员交片闸 / 点赞投票的自赞与阶段闸 / 并发点赞幂等 / 弃权 / 房主提前结算与非房主 NOT_HOST / 4 人局 5/10/15/20 + hp / 淘汰与 winners / 2 人局不提前收局 / next 清状态与历史不丢 / 并发 next 只加一回合 / 过期删房间带着回合数据 / GAME_ROUNDS=off），`tests/arkProxy.spec.js` health 补一位，`tests/gameRoom.spec.js` 的成员形状补 hp。**没做**：事件三选一、断线重连 / 超时自动推进、总回合上限（8）、推送、历史回合读取端点 |
| 2026-11-23 | — | **工坊对局 · 房间与匹配（GameRoom / GameQueue，G5 联机第一块，HTTP 轮询版）**（设计正本 app 仓 `docs/workshop-game-design.md` §三「服务端房间协议」+ `docs/g2-game-ui.md` 大厅需求：4 人匹配 / 8 人匹配 / 自定义房间邀请）。① 两张表：`models/GameRoom.js`（`gamerooms`，`code` 唯一 = **建房的并发闸**；`members` 数组顺序就是座位、`seat` 是派生量不落库；`status` waiting/playing/closed；`lastSeenAt` 与 `updatedAt` **分开** —— 前者是「最后一次有人在看」（成员轮询续命，过期判它，续命时 `timestamps:false`）、后者是「最后一次状态变化」（界面上那格）；不设 TTL）+ `models/GameQueue.js`（`gamequeues`，`userId` 唯一 = 一人一个池子；`enqueuedAt` 排队顺序、`lastSeenAt` 心跳、撮合成功后**不删行**而是记 `matched + code`，等本人来读）。② `config/gameRoom.js`：座位数由模式锁死（match4=4 / match8=8 / custom 2~8 且开局只要 2 人）、房号 6 位（去掉 I/O/0/1）、寿命（房间 30 分钟 / playing 120 分钟 / 队列心跳 90 秒 / 撮合行 10 分钟，都是夹了上下界的运维旋钮）、`GAME_ROOMS=off` 总开关。③ `services/gameRoom.service.js`（**唯一实现**）：建房 / 进房 / 退房（**房主自动转移**、最后一人退房当场删房）/ 准备 / 开局（仅房主，人数 + 全员 ready 写进同一个原子条件）/ 踢人 / 快照（座位派生、用户名现拼、`canStart` + `startBlockedBy`）+ 队列 `enqueue` / `queueStatus` / `dequeue` + `tryMatch`（**在进队那次请求里就地撮合**：同模式、心跳没超时的前 N 个，**逐个带条件原子更新占人**，凑不满放回去；够了就建房、房主 = 最早排队、全员 ready、房号写进那 N 行）+ `sweepExpired`（懒清理，进程内节流 30 秒，**没有定时任务**）。④ 路由 `routes/gameRoom.routes.js` 挂 `/api/game`：10 个端点（rooms 七条 + queue 三条）；`GAME_ROOMS=off` 的 503 闸**只挂 `/rooms` 与 `/queue` 两个前缀**（不然会把同前缀的 `GET /api/game/tickets` 一起关掉）；错误码 `BAD_MODE` / `BAD_SEATS` / `SEATS_LOCKED` / `BAD_READY` / `BAD_USER` / `ROOM_NOT_FOUND` / `MEMBER_NOT_FOUND` / `NOT_HOST` / `ROOM_FULL` / `ROOM_ALREADY_STARTED` / `ALREADY_IN_ROOM` / `NOT_IN_ROOM` / `NOT_ENOUGH_PLAYERS` / `NOT_ALL_READY` / `CANNOT_KICK_SELF` / `QUEUE_MODE_CONFLICT` / `GAME_ROOMS_OFF`。⑤ `/api/ark/health` 加 `gameRooms` / `gameRoomModes` / `gameRoomMaxSeats`；删号级联 ⑨.7（排队行整行删、房间只拔成员并删掉空掉的那几间，房主悬空由 `hostIdOf` 兜底自愈）。⑥ 文档：`docs/api-contract.md`「工坊对局：房间与匹配」一节、`.env.example`、`docs/ONBOARDING.md`。测试：新增 `tests/gameRoom.spec.js` 45 条（建房座位锁死 / 房号 / 一人一间 / 进房五种拒法 / 并发抢最后一个空位 / ready / 开局四道门 / 房主转移 / 最后一人退房 / 踢人 / 懒清理与续命与两种寿命 / 撮合 3 人不成 4 人成 / 8 人池互不干扰 / 心跳过期不参与 / 房没了重新排 / 并发进队不超员 / 能力位与总开关），`tests/arkProxy.spec.js` 的 health 期望补三位。**没做**：WebSocket 推送、回合引擎（playing 之后不推进任何东西）、跨服、房间里的人的断线重连 / 僵尸成员清理、房主转让给别人（只有自动转移给最早进房的人） |
| 2026-11-23 | — | **工坊对局 · 服务端游戏券（GameTicket）**（设计正本 app 仓 `docs/g2-game-ui.md` §7 九条 + `docs/g4-ui-revamp-spec.md` §0：免费套餐每月 6 张、券只用于游戏内出片、不扣 token）。① 两张表：`models/GameTicket.js`（`gametickets`，`(userId, cycle)` 唯一；`balance` 是唯一作数的余额，`granted` / `earned` 分开计「发了多少」，`spent` / `refunded` 两个**单调**计数器 —— 退款可能落到下个月，`$inc used:-1` 会让新月变负数）+ `models/GameTicketGrant.js`（`gameticketgrants`，`(userId, source, refId)` 唯一 = 幂等的实现；`monthly` / `share` / `invite` / `admin` / `refund` 五种来源，没有 TTL）。② `config/gameTicket.js`（每月 6 / 每发 1 / 任务加券每天 5 张 / 单次最多 10 / `GAME_TICKETS=off` 总开关）+ `services/gameTicket.service.js`（`ensureTickets` 跨月懒发、`balance`、`grant`、`spend`（条件原子 `$inc`）、`refund`、`payWithTicketOf` / `currencyOf`）+ `middleware/gameTicket.js`（收标记、**删掉**请求体里的同名键，别让它发给上游）。③ 路由 `routes/gameTicket.routes.js` 挂 `/api/game`：`GET /tickets`（余额 / 本月已用 / 上限 6 / `nextResetAt`）+ `POST /tickets/grant`（**仅管理员**，留 TODO：分享 / 邀请的事件源与全站熔断）。④ **出片按券结算**：`billing.preAuthorize` 收 `currency`（`preAuthorizeTicket`：管理员免单优先 → 冻结 → 套餐门禁 → 扣券；日上限不套在券上），`arkGateway.chargedArkCall` 收 `currency` 并把 `ticket` 交给 `videoPlanDenial`，三条出片路由（`/api/ark/contents/generations/tasks`、`/api/minimax/video`、`/api/minimax/v2/video`）都认券标记。⑤ **免费账号带图**：`tokens.freeTextOnlyDenial(kind, media, ticket)` 只放行「带券 + H3」这一条（四条安全理由写在注释与契约里），档位门禁照旧（券 ≠ 会员）。⑥ **失败退券**：`GenTaskCharge.currency`；`billing.refundUnaccepted` 的券分支（没受理当场退）+ `taskRefund.payRefund` 的券分支（受理后 failed 按 `provider:taskId` 幂等退，**不进** TokenLedger）。⑦ `/api/ark/health` 加 `gameTickets` / `gameTicketMonthly` / `gameTicketPerGeneration` / `gameTicketUnlocksMedia`；删号级联 ⑨.6 清两张表。⑧ 文档：`docs/api-contract.md`「工坊游戏券」一节 + 「失败退款」补券那一段、`.env.example`、`docs/ONBOARDING.md`。测试：`tests/gameTicket.spec.js` 34 条（懒发 / 幂等 / 并发抢券 / 日上限 / 扣券不扣 token / NO_GAME_TICKET / 免费带图 / 两种退券 / 管理员免单优先 / 出图带标记拒），`tests/arkProxy.spec.js` 的 health 期望补四位。**没做**：分享 / 邀请的服务端事件源（券的来源今天只有月度 + 管理员）、全站熔断与告警信、券能不能滚存 / 付费套餐要不要多发（等主人拍板） |
| 2026-10-30 | — | **模板作者奖励（`template_reward`）**：别人套用你的模板出片、公开发布满 24 小时还公开着 → 平台印 10k token 给模板作者（主人 10-30 拍板；设计正本 app 仓 `docs/template-author-reward-design.md`，契约 `docs/api-contract.md`「模板作者奖励」）。**照抄同款奖励**：新 `config/templateReward.js`（10k / 每位作者每天 20 / 每个模板 200 / 每个使用者每天 3 / 保险丝 `TEMPLATE_REWARD_GLOBAL_PER_DAY` 缺省 200 / 开关 `TEMPLATE_REWARD_ENABLED`）、`models/TemplateReward.js`（`{ video, template }` 唯一索引：一条作品 × 一个模板恰好一次）、`services/templateReward.service.js`（R1~R4 原样；差别：主键是 (作品, 模板)、作品上的 pending 等每一对都办完才摘、两人之间有拉黑**不发**而不是匿名通知、回炉重报已判过的对记 `done` 不算发了）、清扫器挂进 `index.js`（0 号实例、10 分钟一轮）。`BranchVideo` 多 `templateIds` + `templateReward.pending/at`（判否定，partial 索引 `template_reward_pending`）；发布体 / 回炉体多 `templateIds?`（zod ≤ 20 × 24-hex，controller `resolveTemplateIds` 只收存在的、不排除自己的、不看状态 —— 都是判定那一刻的事）；`GET /api/branch/template-reward`（branchTemplate.routes，`{ reward: { enabled, tokens, perAuthorPerDay, perTemplate, perUserPerDay, holdMs }, mine? }`）；健康端点 `templateReward: true`；通知 `BRANCH_TEMPLATE_REWARD`；账本 `template_reward`；删号 ⑦.9b 只删「他是模板作者」的行。`tests/templateReward.spec.js` 19 条 |
| 2026-10-29 | — | **白模化：点名清单里有人戴眼镜 / 帽子等头上配饰时，多加一句「配饰去掉、侧脸也整颗头换掉」**（`blockoutize.blockoutPrompt` 的 `HEADWEAR_RE` / `HEADWEAR_LINE`）。付费对照（2.5 edit，同一段二次元素材，约 ¥26）：现行原文两发（10-26、10-29）都把戴黑框眼镜的侧脸男孩**整颗头原样留着**，加这一句的两发五帧全换干净；副作用是漏出来的张嘴表情也没了（本来就是「没有表情」要的，神态由套用侧的神态句补）。只在有配饰时加：一律加的话 9 人模板顶过 605 字那条线（两条长度预算用例会红）；别的模板逐字节不变 |
| 2026-10-26 | — | **白模保留神态 · 服务端上 D：看帧那一发顺带记神态，存成模板的 `markExprs`**（2026-10-26 付费小验后定：上 D、不上 A 雕塑脸）。① `blockoutize.service`：`visionPrompt` 格式行末尾接一列 `神态：…`、外观那句之后加一句说明（与付费小验那句逐字相同，「16 字内」从新常量 `EXPR_MAX` 插值），**前四列那几句一个字没动**；新 `takeExprColumn`（先去**行尾空列** —— 实测模型常在神态列后多写一个「\|」，不去就一个都认不出 —— 再按「神态：」前缀从行尾摘；漏写前缀只在「认出横向位置 + 恰好 3 列 + 末列不像外观」时摘；末列之外一列描述都不剩时不摘，免得整行消失、序数挪位；这三条认法 ⑥ 又改过）与 `sanitizeExpr`（去括号 / = / @ / 换行，；与顿号换逗号，按分句丢掉说外观 / 看不清的，「无 / NONE」记空串，截到 16 字、落在分句中间退到上一个逗号，幂等；⑥ 补了引号、「表情：」与误伤）；`parseRoles` 返回值形状不变，神态从回填口 `meta.exprs` 交出（与返回的 roles 同序：截断、按左右排序之后）；`blockoutPrompt` 不动。② `models/BlockoutJob` 与 `models/BranchTemplate` 加 `markExprs: [String]`（与 markSlots 下标对齐、`default: undefined`、判存在性）；阶段一只在长度对得上且至少一个非空时写，finish 只在序数方案且长度相等时搬。③ `branchTemplate.routes`：新 `markExprsPayload`（同 markDescsPayload：真有才出、长度等于 markSlots、全空不出），只进 `toTemplatePayload`（作者与别人都看得到），受理回执与待取回列表**不出**（App 读凭据的那一份不认它）；`PATCH /roles` 让神态**跟着人走**：新 static `BranchTemplate.markExprsAfterRolesEdit` 按 `roles[].desc` 认人、搬到新 label 的下标上，desc 改写过 / 重复 / 为空 / label 不在 markSlots 里的格子清空，没有这一位就不凭空造（审核高危那条：对调或删位左移之后神态零报错地挂到别人身上）；`detect-roles` 认出来写库时**无条件 `$unset markExprs`**（人数一样时新旧 markSlots 逐字相同，长度闸拦不住）。④ 测试：`branchTemplate.spec` 234 → 263 → 271（复核修正那 8 条见 ⑥）（单元：真实回话带行尾「\|」、前四列与老形状逐字段相等、截断排序后神态跟着本人、漏前缀三种、看不清 / 无 / NONE、只剩神态列不丢行、清洗与截断与幂等、看帧提示词前四列逐字、白模化提示词逐字不变、`markExprsAfterRolesEdit` 五组；HTTP：凭据与模板都带、受理回执不带、白模化提示词里没有神态、核对发布后别人读得到、老回话一切照旧、全看不清不写、在途老凭据与长度坏了不搬、对调跟着走、删位左移 + 改写清空、detect-roles 清掉；出口：长度不等 / 全空不出、不凭空造、客户端塞不进来）；撤掉行尾去空列、按解析原序取神态、PATCH 不搬、detect-roles 不清、漏前缀规则，各自都有用例红过。⑤ 文档：`docs/api-contract.md` 白模模板那几节写 `markExprs`。没做：受理回执 / 待取回列表出它（App 侧要一起接）、白模化请求补 `generate_audio:false`、白模化与看帧的地区闸、给已有模板补神态的入口（都是别的步骤）。⑥ **复核修正（同日，两轮复核列的 10 条逐条实跑，全部成立）**：`sanitizeExpr` 原来误伤常见神态（「一直发呆」中「直发」、「吓得脸色煞白发抖」中「白发」、「脸红发烫」中「红发」、「吹胡子瞪眼」中「胡子」，整句被清空）→ 发色组两头加闸（前一个字是 一 / 脸 / 煞 / 得 / 眼、后一个字是 呆 / 抖 / 烫 / 愣… 都不算外观，两道闸各有一句只有它挡得住的用例）、「胡子」前是「吹」不算；前缀冒号改成必须有（「神态自若」原来被剥成「自若」，再洗一遍又变 —— 幂等是破的），并认「表情：」、可叠写、分句开头也剥；「看不见 / 看不出 / 无法看到 / 被…遮住 / 不可见」与「看不清」同等记空（「背对镜头」留着）；只剩「—」这类符号记空；**引号连同里面的话一起去掉**（App 里引号是台词判据，白模套用不出声，话只能变成画面上的字；口型靠引号外的动词留着；整句被一对引号包着时只拆那一对），用例拿 App 的 hasDialogue 正则逐条核对一条不命中。`takeExprColumn`：带前缀的列**在哪一列都摘**（原来只看末列，`…|神态：大笑|多写一列` 整行进了 desc）；漏写前缀的兜底加正向判据 `EXPR_FACE_RE`（`1|30|左侧|白发少年|手里拿伞`、`…|身材高大` 原来被当神态摘走，`EXPR_LOOK_RE` 也补了身材 / 肤色词）；只剩神态列的行 desc 记占位 `EXPR_ONLY_DESC`（原来 desc 是「神态：笑」，点名清单里出现「1. 神态：笑」）—— 契约那句「神态不进白模化提示词」于是对认出来的神态列成立，边界（认不出的文字与老回话一样进 desc）写明了。新 `visionReply`：两条看帧路共用的回包读法，带 `finish_reason`；`parseRoles` 第三参 `{ truncated }` —— 被截断的最后一行神态记空、行尾半截列名（「神」「神态」）不进 desc，认人照旧（不拒、不丢行）、`console.warn` 一笔（max_tokens 仍是 1200，没调）。`markExprsAfterRolesEdit` 补了旧侧重复 desc 那道闸的用例（复核实测撤掉它原来全绿）。测试 263 → 271，`-t 神态` 那一组下 20 个变异各自至少一条红；`arkProxy.spec` 232、`branchRecipe.spec` 26 全绿。文档：`docs/api-contract.md` 的 `markExprs` 第 1、2 条与阶段一第 6 步。 |
| 2026-10-26 | — | **H3 出片路由的终审修正（六条，接在下一行之后）**。① **超长提示词卡事件循环**：`schemas/minimaxV2` 原来按 `[...text].length` 数字数 —— 4000 万字的提示词要先摊成数组（实测卡约 1.6 秒、多占约 1GB），而且在扣费与并发闸之前；改成先看 UTF-16 长度（超过 2 × 上限直接拒）、再逐字数到上限 + 1 就停（`textTooLong`），`text` 另加 `.max(4000)`；`app.js` 给 `/api/minimax/v2` 挂 1MB 的解析器（排在 `/api/minimax` 那 50MB 的大 body 之前，`bigJson.smallJson` 导出）。② **H3 查询的归属**：`GET /v2/video/:taskId` 原来没有账就放行 —— 删号级联把账与登记都删掉之后，那个人的任务在上游还查得到 7 天，挨个猜号就拿得到成片地址；现在账上没有 H3 那一行时看取回登记（`arkVideoTask.ownsMinimaxV2Task`），登记是这个人的才放行，两样都没有 → 404（管理员例外）。`taskRefund.recordCharge` 撞上唯一索引时分「重放」与「撞号」（`sameCharge`：人 / 接口版本 / 站），撞号吼「撞上了另一笔账」。③ **免费版在 H3 上只能纯文字出片**（`tokens.MINIMAX_V2_FREE_TEXT_ONLY`，代码常量）：H3 收不收真人照片没验过、服务端分不出图里是不是真人 —— 服务端先上的话任何登录的免费用户都能拿图出免费的 H3-Lite；判据在 `videoPlanDenial` 新的 `media`（`chargedArkCall` 从要转发的那一份请求体现算 `minimaxV2HasMedia`，路由不传；不传 = 只问档位开不开），拒绝回 403 `PLAN_REQUIRED` + `freeTextOnly: true`、不带 `allowed`；不跟着 `FREE_VIDEO_GATE` 走；`/api/ark/health` 加 `minimaxV2FreeTextOnly`。契约「等主人拍板」第 9 条只留一句，做法与取舍挪去运维的私有笔记。④ **开关关着时问到的失败，打开之后直接退**：`taskRefund.reconcile` 认行上记着的 `upstreamStatus`（`knownFailureOf`，只在开关开着时认）、不再回去问 —— H3 只查得到 7 天内的任务，原来第 8 天只会查无此任务、记成 lost；契约与 `.env.example` 的「8 天之内」按两种失败分开写。⑤ 测试里付费小验的真实任务号与成片地址换成编的（公开仓）。⑥ `/api/ark/asset` 的 H3 那一支改用 `config/minimax.isMinimaxV2VideoUrl`（带端口 / 账号密码的写法原来这边放、转存那边拒）。测试：`tests/minimaxV2.spec.js` 新增 8 条、改写 1 条（超长提示词两条、免费带图两条、归属三条（「没有账就放行」那一条改写）、撞号、清扫器认记下的失败），产物代理那一条补 4 个反例；`tests/minimaxV2Price.spec.js` 新增 7 条；`tests/arkProxy.spec.js` 健康端点多一位。 |
| 2026-10-26 | — | **H3 文档审核六条的修正（三处行为 + 文档）**。① **`MINIMAX_FAIL_REFUND=off` 时用户问到的失败不再占 H3 的并发闸**：`taskRefund.settleTask` 关着的那一支原来一个字都不写，失败的那几发照样 open、照样被两道闸数进去 —— 4 发审核没过的失败就把一个人关在门外半小时（「等其中一段出来再点」，而那几段永远出不来），25 发就是海外所有人都 `UPSTREAM_BUSY`；现在那一支把上游的话记进 `upstreamStatus` / `upstreamCode`（state 仍 open、钱不动，开关打开后照常退），两道闸的计数改问新的 `taskRefund.v2RunningFilter`（open 且上游没明说过 failed / cancelled，一处判据）。没人来问的照旧占到 30 分钟窗口结束（清扫器在开关关着时不问 MiniMax）。② **v1 的查询（`GET /api/minimax/video/:taskId`，不查归属）拒账上记着是 H3 的任务号** → 404 `TASK_NOT_FOUND`、不出网：两版任务号在 MiniMax 是同一个命名空间，v1 认不认 H3 的号没验过，按认处理，不然那里就是 H3 成片的另一条不看归属的路；没有账的号照旧放行；`/file/:fileId` 不查归属这件事写进注释与契约（真人档取件的归属跟着 P3 的取回登记做）。③ **H3 取回登记的 `costTokens` 记实扣**（`out.free ? 0 : out.cost`，与方舟那张登记表同一条）：原来记报价，管理员免单的那一发在取回列表里也是「花了 56,000」。④ 文档：`api-contract` 的「并发」改口（关着时问到的失败不占位）、「查询」补 v1 两条的范围、取回登记补 `costTokens` = 实扣、「失败退款」的上线前对账补两个前提（只看 `region: "intl"` 的行、账单上是按量付费扣的；凑不齐 = 没有结论，先付费小验一发、来不及就在 off 下发版；开关真人档与 H3 共用）、「定价表两边都有」补「MiniMax H3 每秒价」一行与免费档那一行的 H3-Lite、并写明比的是服务端测试里的抄本（App 带 H3 三档的那一版还没合进去）、「老 App」补 v1 多拒一种号；`.env.example` 的 `MINIMAX_FAIL_REFUND` 与 H3 对账两段同步改；路由里 V2 那一节的头与本文件 `minimax.routes.js` / `arkGateway.service.js` 两条改成效果上的先后（在册 → 出片地区门禁 → 冻结 / 套餐 / 日上限 → …；原来写成「套餐门禁 → 地区」），`arkGateway` 那一条补上 H3。⑤ 测试（`tests/minimaxV2.spec.js` +3）：开关 off 时问到的 failed / cancelled 不算在跑、开关打开后照常退；v1 查询拒 H3 的号（主人与别人都是 404、不出网），真人档的号与没有账的号照旧问 v1；管理员免单登记 `costTokens` 0。6 个变异全被抓到。 |
| 2026-10-26 | — | **文档：`docs/api-contract.md`「MiniMax H3（V2）出片」一节写全（只动文档，行为不变）**。先照代码逐条核过，再按九件事分小节：能力位、请求体白名单、**被拒的先后**（新：401 / 429 `RATE_LIMIT_EXCEEDED` → 501 `MINIMAX_V2_OFF` → 400 `VIDEO_PARAMS_NOT_ALLOWED` → 403 `REGION_UNAVAILABLE` → 429 `IN_FLIGHT_LIMIT` → 503 `UPSTREAM_BUSY` → 冻结 / 套餐 / 日上限 / 余额，App 按 `code` 分 —— 光 429 就有三种）、**钱**（新：4 / 5 / 10 / 15 秒的价表与同为 5 秒的 Seedance 对照；序列改写成效果上的先后 —— 原文「在册 → 套餐门禁 → 出片地区门禁」读起来像套餐先拦，实际是地区先拦）、免费档、**并发**（新：官方每分钟 300 次我们没有全站限、查询算不算没写，App 轮询别短于真人档的 8 秒；清扫器受理 10 分钟后才第一次问，没人问的任务这之前一直占着位）、受理与上游没受理、查询（补：任务号形状不对 400、V2 没开 501）、**成片地址与转存**（新：过期了再查一次换新地址、`wait:false` 受理式转存、查询端点不替你转存、发布时兜底、8 bit H.264 + AAC 不转码、实际比请求长 0.2~0.5 秒）、**失败退款**（新：H3 那一段的小结 + 上线前不花钱的对账 —— MiniMax 对按量付费的失败任务收不收钱没有书面说法，2026-10-26 还没做）、取回登记、**老 App 会怎样**（新：老 App 在这一版服务端上什么都不变的逐条核对、新 App 碰上老服务端、上线顺序）。`.env.example`：免费档那段写明「草稿」两家都有、关闸时 H3 三档也放开；供应商那一节的头与价目改口；`MINIMAX_FAIL_REFUND` 写明 H3 同归它管、关着时没人问的 H3 任务占着并发闸；H3 那一段补「要 H3 就得走国际站」、价目与两道并发闸是常量、成片主机、上线前的对账、自检。`README.md` 环境变量那一块补 MiniMax 两行，`CLAUDE.md`「容易踩的坑」加一行（配了 MiniMax 却没有 H3），`docs/ONBOARDING.md` 补 MiniMax 三个变量、`MINIMAX_FAIL_REFUND` 改口。 |
| 2026-10-26 | — | **出片地区接上 H3（V2）**（接在下面几行 H3 路由之后；地区那一半的判据是同一批里先改的，这一行把它们记全）。① `config/videoRegion.gatedProviderOf`：`minimax_v2` 与真人档 `minimax_video` 同一个判法 —— 按这台服务器走的 MiniMax 站判（`minimax:<站>`，没配 MiniMax 回 null），V2 并进「minimax」这一家、不另起一个供应商名；政策表 `ZONE_UPSTREAMS` 不变（境内 Seedance + MiniMax 两站、海外只准国际站、受全面制裁的四国一家都不给）。② 拒绝话挑「换 MiniMax」还是「MiniMax 要付费套餐」改问新的 `videoRegion.minimaxOpenTo`：真人档 + V2 开着时价目表 `MINIMAX_SEC_COST` 的每一格，判据仍是 `tokens.videoPlanDenial` —— H3-Lite · 480P 进了免费档，国际站上海外的免费用户听到的是「换 MiniMax」，「要付费」只剩 V2 没开时的兜底。③ 「换 MiniMax」那一句的更新提示改成「没有**能用的**就先更新 App」（en `update the app if none is usable`）：这句话只有老 App 原样显示，老 App 的 MiniMax 只有真人档，免费用户看得见它、却是灰的「会员档」—— 原来说「没有的话」，他们不会去更新、只会以为要付钱；整句 199 字（上限 200）。④ `/api/video/zone` 的契约写明：`minimax` 管真人档与 H3 三档，App 摆 H3 三档 = `providers` 有 `minimax` 且 `/api/ark/health` 的 `minimaxV2` 为真（V2 开没开是能力，在 health；地区会中途变，在这里；不在 zone 回包里另报一位）—— `routes/videoZone.routes` 文件头、`config/videoRegion` 的 `UPSTREAMS` 注释、`docs/api-contract.md`「出片地区」→「H3 三档摆不摆」；「老 App 会怎样」「切 on 之前」第 5 步、「等主人拍板」第 8 条改口（海外免费用户留的是 H3-Lite，前提是 V2 在国际站上开着、带 H3 的 App 铺开），`.env.example` / `docs/ONBOARDING.md` 同改。⑤ 测试：`tests/minimaxV2.spec.js` 新一组「App 照 zone.providers + health.minimaxV2 摆 H3 三档」—— 4 种站配置 × 3 档门禁 × 4 个地区 × 价目表每一格，经真的路由核「两位都真 ⇔ `POST /api/minimax/v2/video` 真受理并按秒扣钱」、不真时 403 `REGION_UNAVAILABLE` / 501 `MINIMAX_V2_OFF` 且不出网不扣钱，摆出 / 没摆的格数写死（两个变异 —— `gatedProviderOf` 漏掉 minimax_v2、health 的 minimaxV2 报成「配没配 MiniMax」—— 都被抓到）；`tests/videoZone.spec.js` 的一致性那条改成逐个型号核、免费用户那条钉住新的更新提示与「付费 / 不知道套餐听到同一句」；`regionGate.spec` 的免费用户 → 换 MiniMax 经 `chargedArkCall` 真扣 H3-Lite。 |
| 2026-10-26 | — | **H3 出片路由的审核修正（六条，接在下一行之后）**。① **回炉工程 / 公开配方那两道门认 H3 的成片**：`schemas/branchProject.NO_LOCAL` 加 `video-product.cdn.minimax.io`（主机片段只在 `config/minimax.MINIMAX_V2_VIDEO_HOST_FRAGMENT` 一处，`MINIMAX_V2_VIDEO_HOST_RE` 也由它派生；后面要求主机名到此结束，`…minimax.io.example.com` 不算）—— 之前只认方舟，揣着 H3 链接的工程 / 配方照样落库、过期后回炉拿回来的是死链。真人档（v1）的 `aliyuncs` 成片**没**加：它今天出片后与发布时都没有转存路，先拦会让带真人档段的作品整份存不上工程（缺口记在 schema 注释与契约里）。② **H3 的取回登记**：`models/ArkVideoTask` 加 `provider`（`"minimax"`，没有 = 方舟，判否定）与 `api`（`"v2"`）；`POST /v2/video` 受理后 `arkVideoTask.recordMinimaxV2Task`（只吼不抛）；新 `GET /api/minimax/video-tasks`（`listMinimaxVideoTasks`：24 小时、50 条、已退款的不列，V2 没开回空表）；`GET /api/ark/video-tasks` 改成只列**没有 provider 的行**（老 App 会拿列出来的号去问方舟）。两张表的窗口 / 条数 / 退款过滤收成 `arkVideoTask.recentUnrefunded` 一处。③ **按人的并发闸**：同一个人 30 分钟内还 open 的 H3 行（`taskRefund.minimaxV2InFlightOfUser`，不数管理员免单）+ 本进程在建的 ≥ 4 → 429 `IN_FLIGHT_LIMIT`（`Retry-After: 30`、扣费之前），排在全站那一道之前；两个数并成一个 `await`，之后到占位为止全是同步代码。④ **H3 上的真人照片**（免费 H3-Lite 可能等于免费真人出片）：要付费小验、是产品与合规的决定 —— 只写进契约「等主人拍板」第 9 条，代码没改。⑤ 测试补两处漏测：`tests/branchVideoPublishShape.spec.js` 新增「发布时的兜底转存」（段的 videoUrl 是 H3 / 方舟的临时成片 → 下载 + 转存，图床上的不碰；把 controller 改回 `isArkVideoUrl` 会红）；`tests/minimaxV2.spec.js` 新增两条同一进程里的竞态（全站只剩一个位 / 同一个人只剩一个位：用屏障让两发拿着同一个数一起往下走，数完到占位之间插一个 await 就红）、按人闸 5 条、取回登记 6 条；`branchProject.spec` / `branchRecipe.spec` 各补 H3 反例。⑥ `tests/taskRefund.spec.js`「清扫跨过月初」：上游只对目标那一行说 failed（原来对谁都说 failed，同文件前面留下的 open 行在每个月最后约 8 天里会被一起退款，用例只在月末那几天红）。11 个变异全被抓到。 |
| 2026-10-26 | — | **MiniMax H3（V2）出片路由（出片地区 P2b 的服务端那一半；价目 `MINIMAX_SEC_COST` / `minimaxV2Tokens` / 免费档那一行是前一步）**。① `POST /api/minimax/v2/video` + `GET /api/minimax/v2/video/:taskId`（`routes/minimax.routes.js` 末尾一节）：只在国际站开（`config/minimax.minimaxV2Enabled`，否则两条都 501 `MINIMAX_V2_OFF`、扣费之前）；上游根地址新 `config/minimax.V2_BASES`（`HOSTS` 不带版本号，`BASES` 改由它派生、值不变 —— 拿 BASES 拼会成 `/v1/v2/…`）。② 请求体白名单新 `schemas/minimaxV2.schemas.js`（zod strictObject，形状照 `tokens.MINIMAX_V2_*_KEYS` 建、加载时核对）：model 三选一、resolution 对得上 model（大写）、duration 4~15 整数、content 恰好一条非空文字（≤ 2000 字，按字符数）+ 至多 5 张图、role 只收 first_frame / last_frame / reference_image、首尾帧与参考图互斥、图片只收**我们自己 cloud** 的 `res.cloudinary.com/<cloud>/image/upload/…`（data: / 别人的 cloud / 方舟链接都拒）、首尾帧时 ratio 只能 adaptive（不写就补上）、参考图与纯文字必须写具体画幅；名单外的键整句 400 `VIDEO_PARAMS_NOT_ALLOWED`。路由拿**重建**的那一份再问 `minimaxV2Tokens`（报不出价 = 两处对不上，拒）、扣费、转发。③ 钱走 `chargedArkCall`（kind `minimax_v2`、带 `req` 过地区门禁），受理判据 = 2xx 且有能用的 `task_id`（数字也认），受理后 `taskRefund.recordCharge({ provider:"minimax", api:"v2", kind:"video", region })`；上游拒绝**不原样透传**：400 → 400 `UPSTREAM_PARAMS`、422 → 422 `UPSTREAM_SENSITIVE`、429 → 503 `UPSTREAM_BUSY`、超时 → 504 `UPSTREAM_TIMEOUT`、其余（含上游 401 / 402）→ 502 `UPSTREAM_ERROR`（App 认 401 = 登录过期、402 = 余额不足，原样回去就是两句错话）。④ 全站并发闸（扣费之前）：`taskRefund.minimaxV2InFlight`（库里 30 分钟内受理、还 open 或免单的 H3 行）+ 本进程在建的 ≥ 25（官方 30）→ 503 `UPSTREAM_BUSY` + `Retry-After: 30`；数库不数进程（pm2 两个实例、不再轮询的任务会让进程内计数一直漏）。⑤ 查询：上游 `GET /v2/query/video_generation/{id}`，回包换成 `{ ok, taskId, status, url?, usage?, duration?, ratio?, resolution?, error?, refund? }`；**只给任务的主人**（账是别人的 / 不是 H3 的 → 404 `TASK_NOT_FOUND`，管理员例外；没有账的照常查并吼一次）—— H3 任务号几乎连号；上游 400（查无此任务）→ 404，429 → 503，其余 → 502，都不是结局；第一次看见成片时拿 `usage.total_seconds × 每秒价` 对一下实扣（只吼不拦）。⑥ 失败退款接上 V2（2026-10-26 设计审核头一条）：`GenTaskCharge.api`（`"v2"`，没有 = v1，判否定）、`taskRefund.verdictOf(provider, status, api)`（V2 认 succeeded / failed / cancelled，与 v1 的 Success / Fail 互不相认；V2 没有 expired）、`settleTask` 按 `api` 只结同一版接口建的账、清扫器 `queryUpstream` 对 V2 行问 `/v2/query/video_generation/{id}`；开关仍是 `MINIMAX_FAIL_REFUND`。⑦ 成片主机 `video-product.cdn.minimax.io`（`config/minimax.MINIMAX_V2_VIDEO_HOST_RE` 一处）进产物代理（`/api/ark/asset`）与转存：新 `videoAsset.isUpstreamTempVideoUrl`（方舟 ∪ H3）给 `/api/ark/transfer-video`、`arkTransfer.runTransfer`、发布时的 `transferVideo` 三处用（只认方舟的话 H3 成片原样发布、链接过期作品就黑了）。⑧ `/api/ark/health` 加 `minimaxV2`（= `minimaxV2Enabled()`）。⑨ 测试：新 `tests/minimaxV2.spec.js`（90 条：开关 / 401、白名单拒 40 种、受理转发逐字段 + 按秒扣钱 + 账、首尾帧补 adaptive、只给尾帧、5 张参考图、数字任务号、免费版 Lite 能出 Highspeed 403、地区门禁 on、上游 8 种拒绝换码且退钱、并发闸 25 / 24 / 不算的几种 / 免单算、查询 running / succeeded / 对账吼 / failed + cancelled 退一次 / 开关 off / 别人 404 / 管理员 / v1 任务 404 / 没账吼一次 / 上游 5 种非结局、verdictOf / settleTask 跨版不结 / recordCharge 落 api、清扫器问 V2 端点退钱 / 400 与 running 退避 / 切站不问、主机判据 / 产物代理 / 转存）；`arkProxy.spec` 的 health 期望加 `minimaxV2:false`（并删掉 MiniMax 的 env，不吃开发机环境的运气）。20 个变异全被抓到。⑩ **没做**：V2 不接参考视频 / 参考音频 / 2K / H3-Max；没有 `GET /api/minimax/video-tasks`（App 重启后的取回登记是 P3 —— 审核后已补上 H3 那一半，见上一行）；V2 轮询不带 `?transfer=1` 的顺手转存（App 走 `/api/ark/transfer-video`）。 |
| 2026-10-26 | — | **出片地区的最终审核修正（五条）**。① **拒绝话只在 MiniMax 真做得了这一发时才指人去换 MiniMax**：`config/videoRegion.regionDenial` 新收 `r2v` / `draftFinal` / `paid`（只挑句子、不改拦不拦），`swapVariant` 一处判四种 —— 换 MiniMax / MiniMax 要付费套餐（免费档门禁开着时真人档只给付费用户，判据同 `tokens.videoPlanDenial`，管理员算开着）/ 没有可换的（带参考视频：白模化、模板段、重拍、延长、素材参考；样片第二步）/ 一家都没有；`arkGateway.regionGate` 把 `r2v` / `draftFinal` / 钱包交进去，白模化预检带 `r2v: { kind: "blockout" }`。② 白模化看帧之后才被拦的窄窗口（两次之间门禁从 observe 拨到 on）：回包照样 `REGION_UNAVAILABLE`，`billed:true` + `visionFrames`，拒绝话两半各补一句看帧的钱（新 `videoRegion.withDenialNote`，格式只在那一处），不再接出「。。」；其余拒绝理由先摘句末标点再接。③ `utils/geo` 注释 + `docs/api-contract.md`「切 on 之前」第 3 步：切 on 之前还要做一道源站加固（细节在运维的私有笔记）。④「切 on 之前」第 5 步 + 「等主人拍板」第 8 条：切 on 之后海外免费用户一档视频都没有；`docs/ONBOARDING.md` 列全五步并指向完整清单，`.env.example` 与 `videoRegion.js` 文件头同改。⑤ `tests/regionGate.spec` 扫源码前先剥注释（小词法器 + `vm.compileFunction` 自检），并拦「传变量 / .call / .apply」这类扫不进去的调用写法。测试：`videoZone.spec`、`regionGate.spec`、`branchTemplate.spec`。 |
| 2026-10-26 | — | **出片地区文档的审核修正（七条，只动文档 / 注释 / 一句运维提示，行为不变）**。`docs/api-contract.md`「出片地区」：① 伪造 `cf-ipcountry` 只能拿 curl 当面核（境外非数据中心网络带 `cf-ipcountry: CN` 问 `/api/video/zone`，不许回 CN），would-deny 日志只记该拦的、只核得了「拦多了」，写进「判据」与「切 on 之前」第 3 步；② 已经付过钱的片子上的后续出片（样片第二步、片段重拍、往后延长）是新的 Seedance 出视频、切 on 之后海外照拦 —— 补进「不拦」的 ⚠、「切 on 之前」第 4 步、「老 App」与「等主人拍板」第 7 条；③ 白付多少按 App 版本说（2.62 起补画的帧随失败留下、每段白付一轮；2.61 及更早每次重试都重画），`.env.example` 与 `config/videoRegion.js` 文件头 ③ 同改；④ 手动拨 `VIDEO_REGION_GATE` 的三步（改 .env → `NODE_ENV=production npm run check:config` 通过 → deploy 用户 `pm2 reload ecosystem.config.js --update-env`，不 restart、不用 root）写进「环境变量」与 `.env.example`，`scripts/checkConfig.js` 失败提示从 `pm2 restart` 改成同一套；⑤「方舟根本不会被调用 / 不出网」改准：创建任务那一发不发、不扣钱，样片第二步先向方舟查状态、带参考视频的先问 Cloudinary（都不收钱，在 403 之前）；⑥ 白模化失败形状补 `code: "REGION_UNAVAILABLE"` 与 `billed:false` 那一行；⑦「切 off 立刻全摆」改成服务端当场不拦、App 下一次探时摆回，「新版 App 该做的」补什么时候重探。 |
| 2026-10-26 | — | **出片地区第三步：门禁接到钱上（`arkGateway.regionGate`）**。① 新 `services/arkGateway.regionGate({ req, user, kind, model, at })` = 门禁的**唯一执行**：`VIDEO_REGION_GATE` off 什么都不做（连 req 都不看，急停开关能把整道闸摘掉）；observe（缺省）判了只记一行 `[region] would-deny at= … zone= country= source= user=`、照常放行；on 记 `[region] deny` 并回 `{ status: 403, body: { ok:false, code:'REGION_UNAVAILABLE', reason:'region', zone, providers, message, billed:false } }`。判定仍只问 `config/videoRegion.regionDenial`，地区从 req 现算（`requestZone`），同一个请求按 `WeakMap` 记着结论与「记过没有」—— 白模化一个请求过两次门结论相同、would-deny 只记一行。管理员不豁免。② `chargedArkCall` 新收 `req`（不收算好的 zone：地区只在 requestZone 一处合）；挂点在「免费档门禁判定之后、`billing.chargedCall`（扣钱）之前」，被拦回 `reason:'region'`、`wallet:null`（不写钱包头）；效果上**先于**套餐门禁（套餐那道在 billing 里与扣费同一拍拒）—— 地区不给时付钱也没用，别让「去升级」盖住真正的原因。归门禁管的调用（Seedance 出视频、真人档）不带 req 直接抛（扣钱之前）；所有路由调用点都带（`/api/ark` 的 billedForward、`POST /api/minimax/video`、白模化的看帧 / r2v、detect-roles 的看帧）。只读的轮询 / 取件 / 查询 / 转存不经过 chargedArkCall，一律不拦。③ 白模化（`POST /api/branch/templates/blockoutize`）在套餐预检**之前**、看帧（豆包 chat）**之前**用同一个 `regionGate` 预检：被拦时一发都不出网（不看帧、不预热、不问 Cloudinary）、回同样的 403 + `billed:false`。核实并改注释：这条路上 Seedance 只有 r2v 那一发（BLOCKOUT_MODEL = 2.5）；看帧与 detect-roles 都是豆包 chat。④ 白模化的 r2v 请求体显式 `generate_audio: false`（与 App 的 `BLOCKOUT_TASK` 同一个值；线上 7 个已发布模板实测都没有音轨，钉死隐含行为；不进价）。⑤ 测试：新 `tests/regionGate.spec.js`（25 条：on 海外 403 + 余额 / 流水 / 任务登记 / 退款底账不动 + 不出网 + 不写钱包头、境内放行、港澳台 / XX / 本机 IP 判境外、海外免费用户听到的是地区不是去升级、管理员不豁免、出图 / 对话不拦、FORCE；observe 放行 + 恰好一行 would-deny；off 不算地区不记；轮询 / 待取回列表 / 扣费记录 / 真人档轮询不拦；真人档中国站拦、国际站放、IR 拦；直接调：没带 req 抛且余额不动、off 不看 req、出图对话不要 req、同一请求只记一行、日志过 logSafe；扫源码：每处 chargedArkCall / regionGate 都带 req）；`branchTemplate.spec` 加 4 条（on 海外不发看帧 / 不问 Cloudinary / 不扣钱 / 不留取件单、CN 放行、observe 只记一行、off 不记）与 r2v 请求体 `generate_audio === false`。9 个变异（不调门禁、门禁挪到扣钱之后、observe 当 on、off 也要 req、不去重、真人档不传 req、白模化不预检、不显式关声音、管理员豁免）全被抓到。`tests/taskRefund.spec.js`「清扫跨过月初」那一条在未改动的 origin/main 上同样红（与本次无关）。**等主人拍板**照旧：拦不拦出图 / 对话 / TTS / Seed3D / 肖像邀约、港澳台、什么时候切 on、测试账号要不要例外。 |
| 2026-10-26 | — | **出片地区第二步的审核修正（六条）**。① **blocked 真拦**：`gatedProviderOf` 加真人档（kind `minimax_video` → `minimax:<这台服务器走的站>`，没配 MiniMax 回 null —— 那一发扣费之前就 501 了），受全面制裁的四国在门禁 on 时 Seedance 与 MiniMax 出视频都拦（原来只认 Seedance，`/api/video/zone` 说「一家都不给」而出片那一发照收照转）。② **MiniMax 连站一起判**：政策表改成上游粒度 `ZONE_UPSTREAMS = { cn: [ark, minimax:cn, minimax:intl], intl: [minimax:intl], blocked: [] }`，「接没接着」只转问 `arkConfigured` / `config/minimax.minimaxRegion`；对外仍只报 `ark` / `minimax`（`zoneProviders` 政策视图、`allowedProviders` = 政策 ∩ 接着的上游）。只配中国站的服务器对海外不再说 `minimax`、海外的真人档也拦（主人原话「海外只能用 MiniMax 国际版」）。③ **`regionDenial` 先问归不归闸管、再查 zone**：出图 / 对话 / 没配 MiniMax 的真人档漏传 zone 不再抛（门禁要挂在 `chargedArkCall` 上，那里有不带 req 的调用）；归它管的照旧漏传就抛。④ **`/api/video/zone` 的 providers 跟着 gate 走**（`offeredProviders(zone, gate)`）：on 按地区收紧，off / observe 报配了的全部几家 —— off 是真急停，不靠 App 自己看 gate。⑤ **拒绝话英文在前、整句 ≤ 200 字、英文半句 ≤ 150 字**（老 App 段卡截 240、步骤日志截 160；原来中文在前 289 字，英文界面恰好看不到「先更新 App」）。⑥ `gatedProviderOf` 注释写明：有付费步骤排在出视频之前的路由（白模化先看帧再 r2v）要在第一笔付费调用之前自己预检，下一步接门禁时照做。文档：`.env.example` / `docs/ONBOARDING.md` 写明「不给」只在 on 时生效，切 on 之前先用 `--min-version-code` 抬老 App 的强制更新门槛、确认 MiniMax 走国际站。测试：`tests/videoZone.spec.js` 88 → 106 条（站 × 地区 × gate 的交集表、真人档拦 / 放、门禁与端点一致性、不归闸管的漏传不抛、长度与语序）；8 个变异（assertZone 排回前面、MiniMax 不分站、intl 准中国站、providers 不跟 gate、只在 off 放开、真人档不归闸管、中文在前、拒绝话的 providers 跟 gate）全被抓到。 |
| 2026-10-26 | — | **出片地区：`config/videoRegion.js` + `GET /api/video/zone`（出片按地区下发模型的第二步）**。① 新 `config/videoRegion.js`：`ZONE_PROVIDERS = { cn: [ark, minimax], intl: [minimax], blocked: [] }`（冻结常量，不做环境变量）；`offeredProviders(zone)` = 政策 ∩ 配置（方舟问 `arkGateway.arkConfigured`、MiniMax 问 `config/minimax.minimaxConfigured`，每次现读）；`gateMode()` 读 `VIDEO_REGION_GATE`（off / observe / on，缺省 observe，认不出按 observe）；`requestZone(req)` 是把 `utils/geo` 的结论与开发用的 `VIDEO_ZONE_FORCE` 合起来的**唯一**一处（生产不认 FORCE，生效 / 认不出 / 生产不认各吼一次）；`regionDenial({ kind, model, zone })` 纯判定、不看 gate、不看配置：只拦 Seedance 出视频（`kind === 'task' && tokens.isVideoGeneration`），回 `{ code: 'REGION_UNAVAILABLE', reason: 'region', zone, providers, message }`，message 中英一行、不含 ASCII 双引号 / 反斜杠 / 换行（老 App 用正则从原始回包抠这句），有 MiniMax 可换才指人去换；zone 漏传 / 认不出直接抛。顶层只 require 纯配置（`check:config` 不许装业务模块；arkGateway 下一步要 require 本文件），geo 与 arkGateway 用到才 require。② `config/preflight`：`VIDEO_REGION_GATE` 认不出、生产配了 `VIDEO_ZONE_FORCE`（不管写什么）都进 problems = 生产拒绝启动；开发配了认不出的 FORCE 只告警。③ 新 `routes/videoZone.routes.js`（挂 `/api/video`）与 `/api/ark/health` 的 `videoZone: true`。④ **还没做**：出片那一发上的门禁（`chargedArkCall` 必填 zone、白模化前置预检）是下一步；**等主人拍板**：海外拦不拦出图 / 对话 / TTS / Seed3D / 肖像邀约、港澳台算不算境内、什么时候切 on、blocked 区的真人档（MiniMax）拦不拦（今天这道闸只认 Seedance，所以不拦）。⑤ 测试：新 `tests/videoZone.spec.js`（88 条：交集 ×5、gate 解析、四档 Seedance 境外拦 / 境内放、blocked、出图 / 对话 / Seed3D / 真人档 / Runway 不管、zone 漏传抛、拒绝话双语 + 老 App 正则抠得全、FORCE 生效 / 认不出 / 生产不认 + 只吼一次、自检、端点回包 / no-store / 交集 / gate / 自报头不认、限流 61 次 429 + CGNAT 登录各一桶）；`arkProxy.spec` 的 health 期望加 `videoZone`。⑥ 文档：本表、`.env.example`、`docs/ONBOARDING.md`。 |
| 2026-10-26 | — | **地区判定收成一处：新增 `utils/geo.js`（出片按地区下发模型的第一步）**。主人原话：美国境内不能用 Seedance、只能用 MiniMax 国际版；中国境内可以选；海外由于政策原因只能用 MiniMax。① `countryOf(req) → { country, source }`：先认 `cf-ipcountry`（可信只因源站 443/80 只对 Cloudflare 网段开放；CF 的 IP Geolocation 开着、客户端自带的同名头会被覆盖这两点**未在生产核实**），读不到再用 geoip-lite 查 `rateLimit.clientIp(req)`（不再用 req.ip）；XX / 形状不对 → 回落 geoip，T1（Tor）→ 国家为空且**不**拿出口节点去查；不再认 `x-vercel-ip-country` / `x-country-code` / `x-appengine-country`（我们的链路上没有一跳会覆盖它们，全是客户端自报）；geoip 抛错回空但 `console.warn`。② `videoZoneOf(country) → 'cn' | 'intl' | 'blocked'`：只有 CN 是境内（港澳台 / 未知 / Tor 判境外，**等主人拍板**）；IR / CU / KP / SY（MiniMax 国际站协议的出口管制条款，国家码认得出的四个）→ blocked = 没有可用供应商；两份名单是代码里的冻结常量，不做环境变量（拦人的边界，放宽要过评审；「政策原因」的出处还没落进文档，注释里不写成法规要求）。③ 两处老实现改成调它，对外形状不变：`auth.controller.detectRegion`（登录能力探测的 region / country；只在不带 cf 头或 Tor 的请求上结果可能不同，见函数注释）、`chatSafety.countryOf`（仍回国家码字符串；没有 cf 头时多了 geoip 兜底）。出片地区门禁、`/api/video/zone`、`VIDEO_ZONE_FORCE` 都还没做（后续步骤）。测试：新增 `tests/geo.spec.js`（54 条；8 个变异 —— 认自报头、Tor 回落 geoip、改用 req.ip、HK 算境内、吞掉报错、日志不过 logSafe、未知判境内、去掉 blocked —— 全被抓到）。 |
| 2026-10-20 | — | **客服跟进的复核修正（同一分支 claude/support-followup-1020，对抗式复核后补的一个提交）**。① 回复语言：`isEnglishAsk` 数词之前把链接、邮箱、带数字的串（方舟任务号 `cgt-…-abx9z`、十六进制 id、版本号、1080p）整块去掉，笑声变体（hhhh / hahaha / hehe / emmm）不算词 —— 中文用户只贴一个任务号 / 邮箱 / 链接（客服让报的正是这些）原来照样凑出两个「词」、提示词说死英文（main 上也一样）。② 新 `replyInEnglish(userTurns)`，路由改调它：这一问没汉字、自己又判不了（「Why?」「Refund」「ok」、任务号、👍）时跟着上一问走 —— 只看这一问的话，英文用户的短追问在收紧之后退成了软话（main 上是说死英文，软话下真模型一问短英文 6 发有 1 发回中文）；中文会话里上一问是中文、恒为否，「中文对话里追问 ok / QQ 不说死」那条逐字节不变。③ `SECTION_VETOES` 的「不拦」也认英文 segment / clip / draft / node：中文问完注销、接着用英文问「how do I undo deleting a segment」，原来 §3.6 一节都不喂（main 上第 1），现在与 main 逐字节相同。④ 检索评测（只调 `selectKnowledge`；origin/main 对本分支，fixture 35 + 题面探针 33 + 复核自写中文 84 句 + 两轮组合 48 = 200 条，带汉字 178 条）：喂的正文变了的 16 条全是 I1 / I4 的目标问法、或注销同义词放宽（账号删了 / 账号被删除 / 删掉账号…）带来的。记下没改的：「怎么删掉账号绑定的QQ」「删了账号绑定的手机号还能登录吗」因同义词放宽多喂了 §2.6（「账号绑定」不是注销，§2.6 本身无害，影响小）。⑤ 转人工：照路由的真实管线（攒前缀 → 切句 → parseTags → parseHandoff → 清理）把 18 种写法在每个两段切点上回放，冒号写法行为不变、新写法都发 handoff 事件且正文 / 历史不留标记；这条流里只有模型的输出，用户输入进不来。没改的老问题（main 上就有）：句首演出标签之后的裸 `[handoff]` 会被 parseTags 当情绪吃掉、`[handoff billing]`（空格分隔）只剥不认、全角方括号 `【handoff：billing】` 会上字幕。⑥ 测试：`support.spec` 87 → 91 条，三处修正各自撤掉都红过。 |
| 2026-10-20 | — | **客服检索 / 回复语言 / 转人工标记的四处跟进（#120 上线后的生产只读核对；分支 claude/support-followup-1020）**。① 问注销 / 删号 / 找回账号不喂 §3.6「删掉一段与撤销」：`support.service` 新 `SECTION_VETOES`（[判据, 标题里的一段字, 整份查询里出现就不拦]），判据 = `ACCOUNT_DELETE_RE`（注销 / 删号 / 销号 / 删除账号 / 账号被删…）+ 找回账号，查询（上一轮 + 这一轮）里提到段 / 草稿就不拦；「注销 → 软删除 恢复」那条同义词改用同一个 `ACCOUNT_DELETE_RE`（多认销号 / 账号删了：「我要销号」原来一节都没喂）。原来「注销了还能找回吗」§3.6 排第 2、「我想删号」第 3、「注销之后还能恢复吗」第 4、「注销账号之后还能恢复吗」第 5；只拿掉扩展词里的「恢复」挡不住（量过：仍排第 3 / 第 5）。② 回复语言：`isEnglishAsk` 收紧成「没汉字 + 至少两个实词（两个字母以上、不全大写、不是 ok / thx / token / app 这类）」，中文对话里追问一句「ok」「QQ」「UID」「token」「HD」不再让提示词说死「这一轮就用英文回答」、不再带英文界面叫法表；检索改用原来的判据 `latinLine`（逐字节不变，「HD」这种一个词的行照旧走英文表）；请求带 `lang` 的那一支不动。③ 转人工标记：`HANDOFF_RE` 与 `companion.parseTags` 同一个口径，`:` `：` `=` 都认、两边与方括号里可以有空格 —— 原来 `[handoff=billing]` / `[handoff：billing]` 被路由的清理正则剥掉、却认不出，没有 handoff 事件、用户等不到「转人工」；新 `stripHandoffTags` 替掉 `support.routes` 里两处手写的清理正则，路由开头攒前缀时 `[ handoff` 也算。④ §2.10 补一条同义词：Google / GitHub 页面上点了取消 / 拒绝授权（整行带订阅 / 续费 / 商店 / Play / 下载 / 安装 / 更新的让开），「我在谷歌登录页点了取消，现在怎么办」「谷歌登录取消了」§2.10 第 4 → 第 1；「取消订阅 / 取消合成 / 怎么取消关注」不变。⑤ 检索评测（只调 `selectKnowledge`，不调模型）：fixture 35 条（按路由的拼法）+ 266 条探针在 origin/main 与本分支逐字节比，喂的正文变了的 28 条全是 ①④ 的目标问法（fixture 只有「注销之后还能恢复吗？」一条），另 20 条只是英文判定由真变假；带汉字的 206 句 × 插英文词 13,802 个变体与清空英文表的结果逐字节相同（#120 的说法复跑仍成立）。⑥ 测试：`support.spec` 58 → 87 条（注销 12 问不喂 §3.6、§2.6 第 1、删段 / 删草稿照旧、多轮不挡、取消 5 问进前 3、无关的取消 / 买东西 / 装包让开、`isEnglishAsk` 正反例、短拉丁追问走真路由不说死英文、五种转人工写法走真路由、按会话不进历史原文）。知识库正文一个字没动。 |
| 2026-10-20 | — | **#119 上线后生产验证发现的两件小事（都是低风险、都不是回归；分支 claude/oauth-followup-1020）**。① **GitHub 坏 code 不再刷堆栈**：GitHub 对坏的 / 用过的 code 回 HTTP 200 + `{"error":"bad_verification_code"}`，node-oauth 照成功交出 `access_token = undefined`，passport-oauth2 1.8.0（`lib/strategy.js` 第 178 行）于是交出一个**裸** `new Error('Failed to obtain access token')`，落进 `oauthCallback` 的「意外错误」那一支、每次往 pm2 错误日志写一整份堆栈 —— 不用登录就打得出来（起跳签一张新 state + 瞎编一个 code）。现在 `isNoAccessTokenError` 只认这**一个**（构造器恰是 `Error`、name `"Error"`、message 逐字相等），与 AuthorizationError / TokenError / InternalOAuthError 一样只记一行 `Error no_access_token -`；别的裸 Error、同一句话的 TypeError / 子类 / 多一个空格，照旧整份带堆栈（★★「500 必须落堆栈」）。顺手：那一行没有码 / 状态的格子写 `-`（原来码是空的那几种会少一格）。回程一个字没变。② **state 认「签给哪一家」**（纵深防御）：起跳与绑定签 state 时都写了 `provider`，两个回调原来从不看它 —— Google 起跳签的 state 拿到 GitHub 回调上照样认（失败回 App、带 code 照常登录 / 绑定）。新 `stateFromOtherProvider`（一处）：`failBack` 里对不上 → 当「不是我们的」走 onWeb、一个字不回带；两个登录回调的成功那一支对不上 → 与验签失败同一句（`redirectStateFail`），不登录、不建号、不绑定。没写 provider 的照旧认（2026-02-13 起每处签发都写、10 分钟过期，按说一张都没有了；收紧买不到什么）。`failBack` / `redirectStateFail` 多收一个 provider 参数；回调里写 `res.locals.oauthAppState` 挪到闸**之后**，`failBack` 走网页那一支前再清一次 —— 「不回带」不靠调用顺序。绑定入口 `/oauth/*/link` 没加同一道（票从那里出去还得回到同一家的回调、在回调上被拒；早拒只省一趟 provider 往返）。③ 测试：`tests/oauthFailBack.spec.js` 加两组 18 条（63 → 81；I：GitHub App / 网页 / Google 三条 = 回程不变 + 恰好一次 warn、一行、无堆栈、`console.error` 零次 + 日志里没有 provider 原话 / code / state，四条反例照旧落堆栈；J：两家互换的取消 ×2、server_error 与换 token 失败、过期 state、带 code 互换 ×2 不建号、绑定票换家不绑、同一家 ×2 与没写 provider ×2 照旧）；try red：撤 F1 → I 组 3 败，撤 failBack 那道 → J 组 6 败，撤回调那道 → J 组 3 败（含绑定票），两处「不回带」保证同时撤 → 2 败（回带了 App 的 state）。④ 没做：回调端点限流（谁都能打，每发一次我们对外换一次 token）—— 留作后续。⑤ 文档：本表、上面 `oauth.routes.js` 那一条、`SECURITY_HARDENING.md` A2。 |
| 2026-10-20 | — | **客服关思考 + 演出标签认等号（分支 claude/kb-2.63-fixes，与知识库那批同一个分支）**。① `aiClient.aiChatStream` 加 `opts.thinking`：只认 `false`，这一发带 `{"thinking":{"type":"disabled"}}`（盖过 `AI_EXTRA_BODY` 的同名字段）；端点 400 且点名 thinking 时去掉再发一次并 warn（与 stream_options / max_tokens 两种退让同一个套路，最多发四次）。不传 = 老样子。② `support.routes` 的客服那一发传 `thinking: false`，并在 `finish_reason=length` 时记一条 `[support] reply cut by max_tokens`。理由：生产走 DeepSeek 官方 `deepseek-v4-flash`（现由 V4.1-Flash-1017 提供），思考默认开，而它的 `max_tokens` 连思维链一起算 —— 生产接口实测 max_tokens 8 → reasoning 8、finish=length、正文为空；方舟上同家族模型带真客服提示词的 88 发里思维链 + 回答超过 700 的有 38 发、光思维链就 ≥ 700 的 28 发，放到生产上就是回答被截断或一个字都没有；首句 p50 5.0 秒 → 1.8 秒。只关客服这一条，陪聊 / 人格试聊 / 老师 / 工单归纳 / 记忆整理不变（所以不用全站 `AI_EXTRA_BODY`）。③ `companion.parseTags` 的句首标签与清理正则都认 `=`：模型会写 `[action=explain]` / `[face=normal]`，原来整段方括号上字幕、被 TTS 念出来（107 条真模型回复里 19 条、41 句；改后 0 句，其余 88 条逐句逐字段不变），陪聊 / 人格试聊 / 客服三条链路共用。④ 测试：`aiClientUsage.spec`（带不带 thinking、盖过 AI_EXTRA_BODY、退让叠加、运维配错照抛）、`companion.spec`（等号写法、陪聊那一发不带 thinking）、`support.spec`（客服那一发带 thinking:false、等号标签跨 chunk）；`tutorFlagOff.spec` 的 D1 清单补上 `support.service.js`（知识库那批改动的英文用词表里有 tutor / QiMeng Tutor，不补这条那套测试会红）。 |
| 2026-10-19 | — | **OAuth 失败也回到 App（2.63 发版后验证 oauth-4b；分支 claude/oauth-fail-back-to-app）**。① 原来 Google / GitHub 回调的 `failureRedirect` 是写死的 `/api/auth/oauth/fail?provider=…`，passport 走到它时不看 state：App 发起的取消授权 / state 过期一律落官网错误页，原生 App 的用户停在系统浏览器里、App 什么都收不到（10-15 那一行写的「`failureRedirect` 那一跳带不了（App 按「不是我发起的」丢）」不对 —— 那一跳根本到不了 App）；provider 回 access_denied 以外的错（`AuthorizationError`）还进全局错误处理回一段 JSON 的 5xx。现在两个回调改用 passport 自定义回调 `oauthCallback`（成功 = `req.user = user; next()`，与 `session: false` 时 passport 自己做的一样），失败 / 出错与两处「我们的 state 验不过」（`redirectStateFail`）统一走 `failBack`：`decodeStateForFail` 认得出签名（过期的也算 —— 靠 jsonwebtoken「先验签、再看 exp」的顺序认，另补 purpose 判断；只用来认送回哪儿，从不拿它登录 / 绑定）且 `safeNextPath(st.next)` 恰是 App 深链 → `buildRedirect` 拼 `ideahub://oauth?error=oauth_failed&message=<固定文案>&state=<app>`（`appStateOf` 第二遍不过就不带）；其余（网页发起、签名不对、根本不是 JWT）走改之前那一跳，逐字节不变。message 只用固定文案，provider 的 error_description 不进 URL；出错那一支记一行只有类型 / 码 / 状态的日志。② `safeNextPath` 正则里的字面 NUL / 0x1F / 0x7F 改成 `\u0000-\u001f\u007f` 转义（语义不变）：原来 git / GitHub 把整份 `oauth.routes.js` 当二进制，#116 起的改动在 PR 里一行看不到。③ 测试：新 `tests/oauthFailBack.spec.js`（62 条，真 passport + `config/passport` 真注册的两个策略，只把换 token / 取资料换成桩：App 发起取消 / 过期回 App 带 state、十种坏 state 不回带落官网、网页发起逐字节同旧、外域与近似深链的 next 不跟、五种非 access_denied 错误与换 token / 取资料失败不 5xx 且原话不进 URL、成功与起跳不变、控制字符闸语义不变；同一份跑在 58b934c 上 18 败 44 过）；`tests/oauthAppState.spec.js`（17 条）的 mock 支持自定义回调、⑤ 改成新行为。④ 行为变化：≤2.62 的老 App 取消授权后回到 App（不带 state，老 App 本来也不认）而不是停在官网；网页流程上非 access_denied 的 provider 错误 / 换 token 失败从 JSON 5xx 改成官网错误页。⑤ 文档：本表与上面 `oauth.routes.js` 那一条、`SECURITY_HARDENING.md` A2；契约由 app 仓 `docs/api-contract.md`「第三方登录深链的 state 绑定」同步（本仓副本没有这一节）。 |
| 2026-10-15 | — | **教材人格评审那一批的服务端一半（三条；分支 claude/oauth-state-client-events-live2d-refs）**。① **OAuth 深链回程回带 App 的 state**（owasp-security-1）：`/oauth/google|github?state=` 合形状（`/^[A-Za-z0-9_-]{8,128}$/`，`appStateOf` 一处）的签进 OAuth state 的 `app` 字段、不合的静默当没带（老 App 不带，不能 400）；两个登录回调解开 state 后写 `res.locals.oauthAppState`，`redirectSuccess` / `redirectFail` / `redirectLinkSuccess` 都把它当 `state=` 回带（网页 `/oauth/callback?…` 与深链 `ideahub://oauth?…` 两种落点、成功与失败都带；验签失败的一个字不带；绑定流没有它 = 不变）。手机上任何 App 都发得出 `ideahub://oauth?token=…`，不回带就是登录 CSRF；passport 的 `failureRedirect` 那一跳带不了（App 按「不是我发起的」丢）。② **`POST /api/client-events`**（humble-delivery-4）：新 `routes/clientEvents.routes.js` + `schemas/clientEvents.schemas.js`，`{ kind: render-error|unhandled-rejection|update-failed|idb-dataloss|boot-blocked, version(≤40), where?(≤64, 路径字符), name?(≤40, 标识符字符) }` → 204；免登录、按 IP 10 次/分钟（429）、**只写一行 `[client-event]` 日志**（version 的控制字符剥成 `?`），不落库不读账号不做判断 —— 2.51～2.55 的白屏发了五天服务端零痕迹；`/api/ark/health` 加能力位 `clientEvents: true`。③ **社区 Live2D 包的引用只许指向包内**（owasp-security-6）：`live2dBundle.service.inspectModel3Json` 的 `resolveRef` 加带协议（`data:` / `https:` / 盘符）、`//`、`/`、`\` 开头四道拒，并把 Physics / Pose / DisplayInfo / UserData / Expressions[].File / Motions[组][].File / .Sound 全部过它、要求文件真在包里（Sound 只查指向：白名单不收 .wav，查存在 = 拒掉所有带声音的包）；引用条数上限 5000。App 的 prefetch 与 pixi 舞台按 `new URL(ref, base)` 逐条 fetch，外链 = 追踪像素。④ 测试：新 `tests/oauthAppState.spec.js`（mock passport：发起签进 / 不合形状不签 ×6、成功失败 × 网页深链回带、验签失败不带、没带不多出空的、绑定流不变、fail 带不了）、`tests/clientEvents.spec.js`（204 + 日志一行 / 可选字段 / 换行剥掉 / 400 ×9 / 能力位 / 第 11 次 429 + 另一个 IP 不受影响）、`tests/live2dModel.spec.js` 加一组（全种类都在 → 201 + 能力档案；外链 / `//` / `data:` / `../` / 绝对 / UNC / 外链表情 ×7 → 400 点名；缺物理 / 动作 / 表情 ×3 → 400）；`arkProxy.spec` 的 health 期望加 `clientEvents`。⑤ 文档：本表、`SECURITY_HARDENING.md` A2；契约 `docs/api-contract.md` 由 app 仓那一侧同步（本仓副本这次没动）。 |
| 2026-10-10 | — | **方舟第十批下线（2026-11-24 14:00 停服）的出图接班 + App 版本头（主人 2026-10-10 拍板；分支 claude/seedream-retire-alias）**。① `config/tokens.js`：`IMAGE_TOKENS_BY_MODEL` 改成 App 2.63 的两档（速写 `doubao-seedream-4-0-20260415` 13,333、精绘 5.0 pro 40,000），老 4.0（250828，13,333）与 4.5（251128，16,667）挪进 `LEGACY_IMAGE_TOKENS`（仍在册、按老包报价收）；`GROUP_IMAGE_MODELS` 加 4.0 新版本（老 id 留着）；新 `IMAGE_MODEL_SUCCESSORS` + `upstreamImageModel(model, { group, now })` + 总开关 `ARK_IMAGE_ALIAS=off`：老 4.0 → 4.0 新版本**部署即切**，4.5 → 5.0 pro（组图 → 4.0 新版本）与 5.0 lite → 4.0 新版本在 2026-11-24 13:00 +08:00 切。② `services/arkGateway`：`withUpstreamImageModel` / `imageMemoModel` / `noteImageAlias`；`chargedArkCall` 在在册、计价、门禁**之后**只换转发的那一份，memo 写 `image <发来的>→<真发的>`，回包多一个 `upstreamModel`，收可注入的 `now`。③ `services/arkImageGroup`：计价之后按 `group: true` 换型号，`ArkImageGroup.upstreamModel` 记真发的型号（不回给客户端），受理 / 结算 / 懒回收三笔 memo 按它写。视频一个字没动（1.0 是停用，不是接班）。④ 新 `middleware/appVersion.js`（`X-App-Version` → `req.appVersion`，只进日志）；`app.js` 的 `cors()` 注释写明为什么不写 `allowedHeaders`（反射预检要的头 = 天然放行这个头），并加 `maxAge: 7200`（预检回包带 `Access-Control-Max-Age`：不带的话 Chromium 只记 5 秒，带上版本头的 GET —— 没登录刷首页、探能力 —— 几乎每一发都多一趟预检往返；7200 是 Chromium 的上限）。⑤ 测试：新增 `tests/arkImageAlias.spec.js`（25 条：切换前后、北京时间、两个出口、价钱按发来的 id、退款 memo、开关、组图接 4.0 新版本、在册排在接班前、视频与对话不碰、版本日志）与 `tests/appVersion.spec.js`（10 条：解析、真 app.js 的预检放行 `x-app-version`、预检带 `Access-Control-Max-Age: 7200`、白名单外的源照旧不放）；`arkProxy.spec` 的跨仓出图价目抄成 2.63 那一版（是抄来的一份，App 的 PR 先合后合都是绿的）、老包三个 id 双向比对；`arkImageGroups.spec` 发出去的型号改成 4.0 新版本；`tokenWallet.spec` 定价用例加新 id。⑥ 文档：`docs/api-contract.md`（出图档位、新「出图模型接班」一节、组图、扣费、客户端接入约定的版本头、旧版 App 那一节）、`.env.example`。 |
| 2026-10-08 | — | **剪辑页配音免费 + 限量（分支 claude/narration-free-cap）**。主人 2026-09-30 定「配音免费 + 限量」，App 2.58 起剪辑页写着「现在免费」，而 `/api/tts` 2026-09-25 起已经按字扣钱 —— 界面说不要钱、实际扣了。① `POST /api/tts` 认 `purpose:"cut-narration"`：不扣钱、不占每日用量上限，每个账号每个 UTC 日最多 `NARRATION_FREE_DAILY_CHARS`（1,000）个字（截断后的 `text.length`，与计价同一把尺）；先占额度再合成、没出声（502 / 504 / 中途断开）就还；用完 429 `NARRATION_DAILY_LIMIT`（`{limit, used, need}`），**不转成扣钱**；只收「只念字」（混音 / 表现力 / 语调指令 / 情绪 → 400 `NARRATION_SHAPE`），认不出的 purpose → 400 `TTS_PURPOSE`。② 新 `models/NarrationFreeUsage` + `services/narrationFree`（`{userId, day}` 唯一索引上的条件 upsert，并发冲不破）；`TokenLedger` 加 `narration_free`（delta 0、`costTokens` 照价，唯一写入方 `tokenWallet.noteNarrationFree`；不进 SPEND_REASONS / REPAY_REASONS）。③ `GET /api/tts/voices` 带能力位 `narrationFree: { dailyChars }`（App 只有看见它才说「免费」）。④ 删号级联 ⑨.5 带走计数器。⑤ `docs/api-contract.md` 语音合成一节补计费、purpose、状态码。⑥ 测试：新增 `tests/narrationFree.spec.js`（19 条：免费不扣、不带 purpose 照扣、截断计字、刚好到上限 / 超一个字、并发、跨 UTC 日、各账号各算、三种没出声都还、四种形状拒、未知 purpose、账本 enum、删号）。⚠ 老 App（≤ 2.62）不带标记，照旧按字扣，界面仍写「现在免费」。 |
| 2026-10-08 | — | **样片定稿的 1080p 转存时转成 H.264（分支 claude/free-tier-refund-draft，接在下面那行之后）**。付费实测（¥19.71：草稿两发、样片两步、两发故意失败）：定稿出来的 1080p 是 **HEVC Main 10**（1080×1920、yuv420p10le、约 12 Mbit/s），App 的 WebView 在模拟器上只有声音、一帧画面都解不出（`canPlayType` 对 Main 10 回空），截帧与合并读的是同一种解码能力 —— 没有 10 bit 解码器的手机上，最贵的那一发是黑的。`videoAsset.uploadVideoBuffer` 现在认 `stsd` 里的 `hvc1` / `hev1`（`isHevcMp4`），带入站变换 `vc_h264,q_auto:good` 上传（与合并同一种做法），那一发失败就按原样再存一次（转存不丢、不比改之前坏）；新增 `tests/videoAssetHevc.spec.js`。同一次实测的另外三件事记进契约：方舟按**实际帧数**计用量（4 秒 97 帧，比按秒算多约 1%，在系数余量里）；两发故意失败（2.5 首帧图 + 9:16、取不到的参考图）方舟都是**提交时同步 400**、我们当场原路退 —— 「受理之后失败」那条退款路这次没触发到，仍只有单元测试覆盖；样片第一步 4 秒约 9 分钟、定稿约 4.4 分钟、草稿约 2 分钟。 |
| 2026-10-07 | — | **免费档 / 失败退款这一支的第二轮评审修正（分支 claude/free-tier-refund-draft，接在下面四行之后）**。① **清扫器跨月会把付费钱包刷回上个月**（造钱）：`taskRefund.reconcile` / `resumeClaimed` 原来整轮共用开轮那一拍的 `now`，一路传进 `ensureWallet` —— 跨月那一夜开轮、半夜之后退到已经刷到新月的人头上，钱包被归位回上个月（新月里花掉的全吐回来），下一次请求再刷新月（退回去的那一笔被抹掉）。两处都改：结账（动钱、claimedAt / settledAt）用这一行办的那一刻，开轮的 `now` 只管挑行；`ensureWallet` 的付费套餐只在 `cycle` 落后时才刷（YYYY-MM 字符串比较）。② 方舟轮询端点结账时带上方舟的失败原话（`detail`）：App 取白模化结果是先轮询、看见 failed 才调 finish，退款落在轮询那一拍，不带的话取件单的 failMessage 没有原因。③ `pinPlainVideoTask`：720p 只放不比 1280×720 大的画幅（`tokens.VIDEO_720P_RATIOS`：1.0 只收 16:9 / 9:16 / 1:1、不写画幅的图生视频也拒；2.0 mini / 2.5 另放 adaptive，落到 4:3 少收 ≤0.63% 写明接受）—— 原来手搓一个 21:9 的极速请求就让我们倒贴 4.4%；提示词弱校验参数粘在前一个词上（`cat--rs 720p`）也拒。④ 文档：组图「一张没拿到」按原桶退（契约与本文件原来还写着全退进 addon）、钱包月份只往前刷、720p 画幅与粘连写法。⑤ 测试：`taskRefund.spec`（清扫跨过月初，钱包不往回刷、动钱用的是这一行的时刻）、`freeQuota.spec`（旧 now 不往回刷）、`branchTemplate.spec`（按 App 的顺序先轮询再取回，失败原因照样说出来）、`arkProxy.spec`（720p 画幅 6 拒 4 放、粘连写法 3 条）。3D 建模退款的通知渠道（第一轮 ⑧）不动：App 那边 e8c3ddb 已改成只对没退的那几种说轻提示，契约两份一致。 |
| 2026-10-07 | — | **免费档 / 失败退款这一支的评审修正（分支 claude/free-tier-refund-draft，接在下面三行之后）**。① `ark.routes.pinPlainVideoTask`：提示词里的方舟「弱校验」参数（`--rs` / `--rt` / `--dur` / `--frames` / `--fps` / `--seed` / `--cf` / `--wm` 及长写法）整句 400 `VIDEO_PARAMS_NOT_ALLOWED`（r2v 也过这一道，Seed3D 不归它管）—— 门禁与计价都钉在请求体上，提示词里夹一句 `--rs 720p --dur 15` 就能让免费版按草稿价拿高清。② `resolveDraftFinal`：样片登记的时长与方舟回的时长都认得出时必须相等，对不上 / 只回 `frames` 都不转（原来只信登记）。③ `withServerTaskFields` 再剥 `tools`（联网搜索另外计费）与 `priority`（同一接入点上插队）。④ `/api/ark/health` 加 `freeVideoGate` / `minimaxFailRefund`（两个运维开关的现状；`failRefund` 只说方舟）。⑤ PLAN_REQUIRED / MODEL_RETIRED 的句子补「看不到草稿就先更新 App」（旧版 App ≤ 2.61 原样显示服务端的句子，却没有草稿这一档）。⑥ **「付过钱」改按还作数的订单算**（`tokenWallet.hasLivePayment` / `refreshPaidEver`）：Play 退款回收之后重算（原来「从不置回」：买一包、退款，付费档与付费档日上限就永远开着）；Play 测试购买不算（`credit` 的 `test` 选项）；老钱包回填不再按账本（账本记不了退款，老的模拟充值也留过 `recharge`）。⑦ `taskRefund.settleTask` 收 `region`（MiniMax 必填）：轮询端点只结此刻配的那个站建的账（切过站之后另一个站同号的任务不是这一发）。⑧ 3D 建模（`kind: "3d"`）本人轮询退的钱也发 `GEN_TASK_REFUND`（App 的建模路不读 `refund`）。⑨ 文档：契约里免费档总开关只放开服务端这一点说清（App 要读 `freeVideoGate`）、新增「旧版 App（≤ 2.61）在这一版服务端上会怎样」一节（四件事 + 三个待主人定的缓解）、`.env.example` 两个开关、客服标准答法（段时长按档位、11-24 之后免费版只剩草稿）、知识库 §3.4 / §4.6、`support-eval.json` 的「最长多少秒」改成 30 秒。⑩ 测试：`arkProxy.spec`（弱校验参数 13 拒 4 放 + r2v + Seed3D、样片时长对不上 / 只回帧数、剥 tools / priority、健康端点两个开关、拒绝句的更新提示）、`freeQuota.spec`（按订单回填、测试购买、`refreshPaidEver` 含部分退款）、`playBilling.spec`（测试购买不算、退款后不算、另一笔没退的照算、部分退款）、`taskRefund.spec`（MiniMax 跨站不结、3D 本人轮询也发通知）。⚠ 「样片第一步请求体与提示词冲突时方舟听谁的」没有付费探测过（钉子现在两头都拒，不依赖这个答案）。 |
| 2026-10-07 | — | **免费档 / 失败退款这一支的收尾核对（分支 claude/free-tier-refund-draft，接在下面两行之后）**。① `arkGateway.withServerTaskFields`：剥 `callback_url` / `service_tier` 对**每一发**任务都做（含 Seed3D：同一个端点、同一个口子），`execution_expires_after` 仍只套 Seedance（Seed3D 收不收没核实）。② `taskRefund.recordCharge`：重复任务号那条分支的回读也兜住异常（约定是「永不抛」：这一拍钱已扣、任务已受理）。③ 测试：凡是拿真钟发 1.0 请求、或写死免费档清单「极速」「草稿」的用例（`arkProxy` / `tokenWallet` / `branchTemplate` / `realPersonProxy`）改成按「此刻」断言 —— 不改的话 2026-11-24 13:00（北京时间）1.0 停用那一刻它们集体变红；`arkProxy` 两条 r2v 计价用例原来断言「没受理退回进 addon」（改版前的口径，只因 plan 恰好是 0 才绿），改成两桶各自复原；`taskRefund.spec` 加到 32 条（记账永不抛）、`arkProxy.spec` 加到 186 条（Seed3D 也剥）。④ `knowledge/support-kb.md` §4.4 钱包两笔账的说法跟上免费额度与按原桶退款。 |
| 2026-10-07 | — | **免费额度改形状 + 付过钱标记 + 套餐额度 + 受理之后失败退钱（主人 2026-10-07 拍板；分支 claude/free-tier-refund-draft，接在上一行之后）**。① `config/tokens.PLANS`：免费版 `{ monthlyTokens 0, welcomeTokens 170,000, dailyTokens 2,000, dailyCapTokens 14,000 }`、标准 ¥30 → 1,660,000、专业 ¥98 → 5,800,000（`tests/payOrder.spec.js` 钉住）。② `tokenWallet`：新钱包 = addon 170,000（一次性）+ plan 2,000，免费版按 UTC 日往 plan 补 2,000、补到 14,000、只补不削（`day` 字段抢占，`daily_grant` 流水），付费套餐照旧按月刷新，已有钱包不补发新人额度；`paidEver`（`credit("recharge")` / `buyPlan` 同一次原子更新置真，老钱包按账本回填一次；`User.tokenWallet` 声明 `day` / `paidEver`）；`debitSplit` / `refundSplit`（扣前快照算两桶、按原桶退）。③ `billing`：`preAuthorize` / `chargedCall` / `chargedArkCall` 交出 `took`（后者另交 `memo`），**没受理退款也按原桶**（此前一律进 addon = 把当月额度洗成永久余额的路）；聊天 / 客服 / 人格试聊 / 老师一轮 / 组图都把 `took` 传回（组图记在 `ArkImageGroup.took`）；日上限按 `isPaidUser` 分档（充过钱的免费版用户吃付费档上限，否则门禁放他用电影级、日上限当天就把他挡住）。④ **失败退款**：新 `models/GenTaskCharge.js` + `services/taskRefund.service.js`；`ark.routes` 的 `billedForward` 受理即记账（视频 / 样片两步 / Seed3D），轮询端点在 failed / cancelled / expired 上结账（只退给账的主人，`refund` 字段与余额头只给主人，出错只吼不挡）；新 `GET /api/ark/task-charges/:taskId`；`GET /api/ark/video-tasks` 不列已退款的；白模化受理即记账、取回时方舟失败按原桶退 r2v 那一笔（`BlockoutJob.failedMessage` 一处措辞，`lost` 跟着退款走，`fetchTaskState` 把 expired 也算失败）；MiniMax 受理记账（带区域）、轮询 Fail 结账（开关 `MINIMAX_FAIL_REFUND`）；`src/index.js` 0 号实例每 5 分钟清扫一轮；新通知类型 `GEN_TASK_REFUND`；`TokenLedger` 的 `provider_failed` 有了写入方并进 `SPEND_REASONS`。⑤ 删号级联（`purgeUserCascade` ⑨.5）：`GenTaskCharge` + 三张带 TTL 的生成登记（`ArkVideoTask` / `BlockoutJob` / `ArkImageGroup`，此前两份清单里都没有它们）。⑥ 「受理之后失败不退」的说法全仓改掉：billing / tokenWallet / TokenLedger / BlockoutJob / blockoutize / branchTemplate 的注释与文案、`knowledge/support-kb.md`、`support.service` 的标准答法、`tests/fixtures/support-eval.json`、`docs/api-contract.md`（扣费、新「失败退款」一节、白模化、钱包、通知）。⚠ **老 App 还会说「受理之后的失败不退款」**（写死在包里）—— 钱照退，那句话过时了；老 App 也收不到 `GEN_TASK_REFUND`。⑦ 测试：新增 `tests/taskRefund.spec.js`（31 条：按原桶退一次、cancelled / expired、并发轮询 + 清扫器只退一次、别人轮询退给主人且看不到余额、管理员 / 老任务不退、404 / 504 / 读不懂 / 还在跑不退、结账出错照回原话、清扫器、不重入、8 天 lost、崩溃续办、通知补发、日上限抵扣、不抵欠额、账本对得上、task-charges、video-tasks、MiniMax 三条）与 `tests/freeQuota.spec.js`（19 条）；`branchTemplate.spec` 的「受理后 failed」改成退回 r2v 那一笔 + 清扫器退款钉取件单；`tokenWallet` / `payOrder` / `billing` / `walletDebt` / `playBilling` / `remixReward` / `arkProxy` 跟着新额度改数。 |
| 2026-10-07 | — | **免费档出片限制 + 草稿档（2.0 mini · 480p）+ 电影级样片两步 + 1.0 停用（主人 2026-10-07 拍板；分支 claude/free-tier-refund-draft）**。① `config/tokens.js`：`PAID_ONLY_MODELS` / `paidOnlyDenial` 删掉，换成 `videoPlanDenial`（只管出视频；没付过钱只能用 `FREE_VIDEO_ALLOW` 里的「极速」720p / 「草稿」480p 出普通片，按 **(模型, 分辨率)** 认；403 回包带 `allowed`）+ `isPaidUser`（付费套餐或 `paidEver`）+ 总开关 `FREE_VIDEO_GATE=off`；官方像素表 `VIDEO_PIXELS` + `perSecTokens`，`segTokens` 加带缺省值的 `resolution` / `ratio`（720p 价目不变）；样片第二步 `draftFinalTokens`（77/15）；`RETIRED_MODELS_AT`（1.0 两档 2026-11-24 13:00 北京时间）。② `routes/ark.routes.js`：`pinPlainVideoTask` 缺省补齐（5 秒 / 720p）、分辨率按模型放、`draft` 只给 2.5 + 480p、content 条目白名单、停用拒单（`MODEL_RETIRED`）；新增 `resolveDraftFinal`（样片第二步：只认本人的样片、7 天差 1 小时、向方舟确认 succeeded、按登记时长 × 1080p 计价）；`/health` 加 `res480` / `draftMode` / `failRefund` / `freeVideo`。③ `services/arkGateway.chargedArkCall`：门禁改调 `videoPlanDenial`；`withServerTaskFields` 给每一发 Seedance 任务钉 `execution_expires_after: 86400`、剥 `callback_url` / `service_tier`。④ `billing.preAuthorize` 收 `denyExtra`；`runway.routes` 补门禁；`arkImageGroup` 删掉恒放行的门禁调用；白模化预检改走同一判据。⑤ `models/ArkVideoTask`：加 `draft` / `draftOf` / `costTokens`，TTL 改成每行 `expireAt`（普通 48 小时、样片 8 天）；`arkVideoTask.service` 加 `findOwnDraft` 与 `migrateExpiry`（`src/index.js` 0 号实例启动时删老的 `createdAt_1` TTL 索引、回填老行）。⑥ 测试：`arkProxy.spec`（门禁、跨仓表按 (模型, 分辨率)、像素表与价目、钉子补齐、样片两步、停用）、`arkVideoTasks.spec`（样片登记、迁移幂等）；`tokenWallet` / `realPersonProxy` / `billing` / `branchTemplate` 里免费账号测付费档的用例改成付费账号。 |
| 2026-10-05 | — | **组图（App「跟着做 C · 九宫格分镜」的服务端）+ 堵上「一张的钱换十几张」**。① 新增 `models/ArkImageGroup.js`、`services/arkImageGroup.service.js`、`POST /api/ark/image-groups`（202 + 任务号，按「单价 × max_images」预扣）、`GET /api/ark/image-groups/:id`（短轮询，画好一张就多一张；结束后带余额头）、`GET /api/ark/image-groups`（最近 24 小时的 5 组，App 丢了任务号时接回来）；`GET /api/ark/health` 多一位 `imageGroups: true`。② `arkGateway.openArkStream`（流式出口，key 仍只在那个文件里）。③ **单张出图那条路（`POST /api/ark/images/generations`）只出一张**：`sequential_image_generation` 非 disabled / `layer_decomposition` / `stream` / `n≠1` / 非空 `tools` 一律 400 `IMAGE_PARAMS_NOT_ALLOWED`（此前请求体原样转发、按一张收：带上组图开关就能用一张的钱换十五张，零症状）；`config/tokens.priceOf("image")` 改成乘 `imageCountCap(body)`（第二道保险）。④ 能出组图的只有 4.0 / 4.5（`GROUP_IMAGE_MODELS`；老客户端那一档按老价亏 10%，不放进来乘十几张）。⑤ 下架通道的登记表（`nciiTakedown.MEDIA_SOURCES`）加了 `ArkImageGroup.images.url`（与转存记录里的方舟源地址同一类）。测试：新增 `tests/arkImageGroups.spec.js`（22 条：计价、闸、白名单 + 流式请求体、部分没过审核、整发拒、只有顶层 error、中途断开、并发 409、余额不够、懒回收只结一次、SSE 切分）；`tests/arkProxy.spec.js` 的健康端点那条加上能力位。契约见 `docs/api-contract.md`「组图」。 |
| 2026-10-05 | — | **参考视频的第四条来源：本人自己出的成片（App「修这一段」：返修 / 片段重拍 / 延长）**。`ark.routes.resolveR2v` 加分支四：URL 是出片即转存的 `ideahub/branch-videos/<userId>-<毫秒>-<后缀>`，归属用 `utils/videoCompose.parseOwnBranchVideoUrl`（与服务端合并认段落同一个判据）；计价输入时长由服务端向 Cloudinary Admin API 查、记进新表 `models/SegmentRefVideo.js`（TTL 一天，`ownSegmentMeta`），过 `templateRefIssue` 窗口；只收 `edit`（`r2vTokens` 输入 × 2，钉子与白模复刻同一套）与 `extend`（新钉子：窗口内整数时长、不收 -1、ratio 只收 adaptive、720p；`config/tokens.priceOf` 让 `ownExtend` 走 `materialRefTokens` 输入 + 输出）；流水 memo ` r2v edit own:` / ` r2v extend own:`（`arkGateway`）；`limitUnregisteredR2v` 的预筛把成片地址也算进 6 次/分那道桶。⚠ 修掉一个线上问题：App 的「返修」（2026-09-06）发的就是本段成片，此前三条分支都不认 —— **正式包里一直被 400**（不扣钱），只在 dev 直连方舟时能跑。高清档（2.0 mini）官方也支持编辑 / 延长，但没进 `VIDEO_MULT_R2V`，等付费探测与账单核对。契约「r2v 的服务端规则」改写成四条来源 + 三套子任务钉子。测试：`tests/arkProxy.spec.js` 加 19 条。 |
| 2026-09-28 | — | **老师人格（tutor）整体移植进 server（tutor 仓 docs/04 §5 S23–S27；分支 claude/sleepy-edison-fha1q8）**。① `src/tutor/core/`：tutor 仓的格式 / typed ops / 切块与锚点 / 生成流水线 / 会话规则 / 导出 / 量具 / 泄漏核查用 esbuild 转成 CJS 的**生成物**（那边 `npm run port:server` 同步，这里不手改），手写四份适配（`ai/client.js` 套 services/aiClient、`ai/prompts.js`、`ops/revision.js` 改 store、`materials/index.js` 只留纯函数）。② 十张模型 `Tutor*`、`tutor.schemas.js`、`tutor.controller.js`、`tutor.routes.js`（`/api/tutor`，**只在 `TUTOR_ENABLED=true` 时挂**，为假不 require）、五个 `tutor*.service.js`、`tutor.worker.js`（0 号实例）。③ 钱：`config/tokens.js` 加 `TUTOR_PRICES`（tutor_turn=CHAT_TURN_TOKENS、tutor_distill 600、tutor_extract 400，建议值）与 `priceOf` 三个 kind；`TokenLedger` / `SPEND_REASONS` 加 `tutor_refund`；教学轮开流前 `preAuthorize`、第一个 token 前失败退，生成受理即扣整份报价，蒸馏走 `chargedCall`。④ `aiClient.aiComplete / aiChatStream` 加 `opts.model / messages / temperature / responseFormat / onFinish`（老调用点行为不变），`bigJson.jsonGateWith(limit)` 工厂（老 `jsonGate` 逐字不变），`preflight` 加「TUTOR_ENABLED=true 但没配模型 / Cloudinary」，`User.tutorAdultDeclaredAt`。⑤ 测试：`tutorCore.spec.js`（核心包装载 + 演示模式全链 + 价目同源）、`tutorAiClient.spec.js`（适配层，mock openai）、`tutor.spec.js`（端到端：建课 → 直传票 / 验收 → 生成 → 上课 → 自检 → 蒸馏 → 点头 → 导出 → 导入 → 使用记录）、`tutorBilling.spec.js`（扣 / 退 / 402）。⚠ 后两条要 mongodb-memory-server 下得到二进制（本次开发容器被网络策略挡在 fastdl.mongodb.org 外，**只跑过前两条**）。⚠ 治理那几件（Persona.kind、举报 / 下架 registry、删号级联、通知类型）是 M2 市场的事，这次没动。 |
| 2026-09-28 | — | **老师人格 M2 第一刀：发布 / 市场 / 举报下架（tutor 仓 docs/06 §4.1；分支 claude/sleepy-edison-fha1q8）**。① `Persona` 加 `currentDoc(→TutorRelease) / releaseVersion / subject / aigcDeclaredAt / license / policy / takenDownAt / takenDownReason / takenDownBy / stats.ratingAvg / ratingCount` 与四个 `{kind, shared, …}` 索引、`course` partial unique；新表 `TutorRelease`（发布版快照，不可变）；`TutorCourse` 加 `sourcePersona / sourceRelease / sourceVersion`。② `tutorPublish.service`（五道门一处，422 `GATE` + `gate` 指明哪一道）、`tutorMarket.service`（列表 / 详情 / 开始学），端点 `POST/DELETE /api/tutor/personas/:id/publish`、`GET /api/tutor/market(/:id)`（游客可逛、不借 `/api/personas?kind=`）、`POST /api/tutor/runs`；课程 summary 多 `published / source`。③ 治理 P5：`Report.TARGET_TYPES` 加 `persona`、`REASONS` 加 `instructorClaim`（人工核实）；`takedown.service` 从 if-chain 改成 registry，persona 只有下架没有硬删；`resolveTargets` 认 persona；被下架的人格作者不能再 `shared:true`。④ spec（不碰 Mongo）：`tutorPublish.spec`（五道门逐道 + 顺序）、`takedownRegistry.spec`（registry 与枚举逐字相等、persona 下架写了什么、评论 / 弹幕 / 未知类型 400）、`tutorMarket.spec`（参数归一化、过滤形状、拉黑 `$nin`、卡片 / 预览形状）。**没做**：`TutorRating`、通知四类、`purgeUserCascade`、合并新版、「另存为我的人格」（M2 后半）。 |
| 2026-09-28 | — | **老师人格 M2：五道门与详情预览改用核心包 `core/publish`**（tutor 仓 `src/publish`，`npm run port:server -- <server 路径>` 转出 `src/tutor/core/publish/index.js`）：`tutorPublish.service` 与 `tutorMarket.service` 里那两份手抄的 `checkGates` / `previewOf` 删掉，改 require 核心包 —— 参考实现（tutor 仓 devServer）跑的是同一个函数，e2e 在那边验过的门这里一道不差。spec 全绿（tutorPublish / tutorMarket / tutorCore / tutorFlagOff / tutorFlagOn / takedownRegistry，29 条）。 |
| 2026-09-29 | — | **老师人格 M2 后半：评分 + 通知四类 + 合并新版（tutor 仓 docs/06 §4.1；分支 claude/sleepy-edison-fha1q8）**。① 评分：`TutorRating`（{user, persona} 唯一）、`tutorRating.service`、`GET /api/tutor/market/:id/ratings`、`PUT/DELETE /api/tutor/market/:id/rating`（前置「从这位老师开出的课至少一个阶段 passed 或整门 done」= 核心包 `core/publish/rating.canRate` 一处，403 `NOT_ELIGIBLE` + reason；均分 aggregate 重算回写不 $inc；`RATING_MIN_VOTES` 与市场排序同源）。② 通知：`Notification.type` 加 `TUTOR_RATING / TUTOR_COMMENT / TUTOR_REVIEW_DUE / TUTOR_DOC_UPDATED`，写入只在 `tutorNotify.service`（拉黑双向判、同人同事 24 小时去重、扇出上限 500）；`arenaComment.controller.makeCommentHandlers` 加可选 `onCreated` 钩子，`persona.routes` 挂 → 老师人格的留言提醒；`tutorPublish.publish` v(n+1) 扇出给学习者；worker 加 `sweepReviewDue`（`TutorRun.nextReviewAt` 由 `applyAdvance` 用核心包 `nextReviewAt` 写，`reviewNotifiedAt` 防重）。③ 合并新版：`tutorMerge.service` + `POST /api/tutor/courses/:id/merge-release`（核心包 `core/publish/merge` 三方合并；`run.archived` 归档；`TutorCourse.mergedAt`；课程 summary 的 `source` 多 `latest / updateAvailable / gone`）。④ spec（不碰 Mongo）：`tutorRating.spec`（凑判据 → 403 / 400 / 201 / 200、重算回写、只通知一次）、`tutorNotify.spec`（白名单 / 自己 / 拉黑 / 去重 / 扇出上限 / 钩子只管 tutor / 枚举含四类 / 写入只一处）、`tutorMerge.spec`（核心包合并一遍 + 模型形状）；D1 allowlist 加 `models/Notification.js`、`routes/persona.routes.js`。契约「老师人格」四行 + 「通知」一节（老 App 白名单**收不到**）。**没做**：`purgeUserCascade`、「另存为我的人格」、个人页页签、管理后台人工队列；老 run 没 `nextReviewAt` 的要等下一次 advance 才进扫表。 |
| 2026-09-29 | — | **老师人格 M2 后半（二）：删号级联 + 「另存为我的人格」+ 个人页页签**。① `tutorPurge.service.purgeTutorForUser`（`purgeUserCascade` ⑩.7 懒 require）：十二张 `Tutor*` 表 + 他发布的老师人格及其发布版 / 评分（他给别人的删了重算别人）/ 安装 / 评论 / 举报（csae 留下）；`PendingAssetPurge.resourceType` 加 `raw`；别人从他老师开的课标 `TutorCourse.sourceOrphanedAt` 不删（summary `source.orphaned`）。② 复刻件：`tutorPublish.publish` 对从市场开出来的课走核心包 `checkGates` 的 fork 支路（没有自己的教材时 ① ② 沿用 `sourceRelease` 那一版；`id` = `forkIdOf(courseId)`、版次从 1 起、`fork_of`、`Persona.remixOf`）；市场卡片 / 详情 / 发布状态多 `remixOf { id, name }`。③ 个人页页签在 client（`/users/:id` 「老师人格」= `market?author=`、「在学」= 自己带 source 的课），server 没动。spec：`tutorPurge.spec`（两份清单覆盖全部模型、句柄 raw、逐表删、重算、orphan）；D1 allowlist 加 `controllers/branchAdmin.controller.js`。 |
| 2026-09-29 | — | **老师人格 M2 后半（三）：管理后台人工核实队列（教授认领）**。① `report.controller.resolveReport` 的处置正文抽成 `services/reportResolve.service.resolveReportRecord`（行为一个字没变，501 探针留在 controller）；② `Report.review { contactedAt, contactCount, log[] }`（不新增 status 取值）；③ `tutorClaims.service` + `GET /api/tutor/admin/claims`、`POST …/:id/contact`、`POST …/:id/verdict`（`requireRole(ADMIN_ROLE)`，与通用队列同一把）：先来先处理、联系举报人发 ADMIN_NOTICE（平台口径无 actorId，不回 email）、裁定成立走 registry 下架 + 级联收尾 + 作者与举报人各一条通知、不成立只通知举报人；④ spec `tutorClaims.spec`（阶段派生 / 车道过滤 / 联系留痕 / 成立与不成立 / 409 / reportResolve 共用）。官网 `/admin/tutor-claims` 页在 client 仓。 |
| 2026-09-29 | — | **老师人格 M3：与启梦互通（tutor 仓 docs/06 §5；分支 claude/sleepy-edison-fha1q8）**。① 反向勾选「同时发布为启梦人格 / 可装进看板娘」：`publishBody.alsoCompanion`（只认显式 true，核心包 `core/publish/companion.companionOptIn`）→ `Persona.companion { enabled, at }` + 由 ① 教学面生成 `Persona.style`（`companionStyleOf`，只带说话风格）；`personaKind.personaKindFilter` 缺省改成单个 `$nor`（放行勾了的老师）、`personaAccess.checkPersonaAccess` 对没勾的老师回 `not_companion`（列表看得见 ⇔ 能装，同一条规则的两半）。② 引流度量：`TutorReferral`（{day, from, subject} 唯一、90 天 TTL、游客只存 IP 指纹）+ `POST /api/tutor/referral`（optionalAuth、按 IP 限流、白名单在核心包 `core/publish/referral`）+ `GET /api/tutor/admin/metrics`（引流 / 跨产品激活 / 反哺 + fork 7 天，`tutorMetrics.service`）。③ 客服知识库加「启梦老师」一节（app 源文件同步）。④ spec：`tutorMetrics`、`personaCompanionGate`、`personaKind` 改期望、`tutorPublish` 加 companion。顺带修回三处被早先 `$1` 替换吃掉的文档行（本表 tutorMerge / tutorPurge 两行、M2 后半与（二）两条日志、契约的 publish 与 merge-release 两行）。 |
| 2026-09-29 | — | **老师人格 M4：在 App 里上课（tutor 仓 docs/06 §6；分支 claude/sleepy-edison-fha1q8）**。server 只多一格：`GET /api/tutor/runs/:id` bundle 加 `companion { personaId, name, enabled, reason? } \| null`（`tutorPublish.companionOf`：run 对应的人格 = 从市场开的课的 `sourcePersona`，否则这门课发布出的那条；`enabled` 只转述 `personaAccess.checkPersonaAccess` —— App 里「老师会说话」⇔ 看板娘里「能装」，同一条规则不另抄；controller `getRun` 与 `readTurns` 并发取）。spec：`tutorCompanionOf`（找对人格 + 勾了 / 没勾 / 取消分享 / 没发布四种结局）、`tutorPrices`（抄 app `src/data/economy.ts` 的 `TUTOR_PRICES` 对着 `config/tokens.js` 钉，与 `arkProxy.spec` 的 chat 定额同一做法 —— 两仓价目各写各的那格坑）。知识库「启梦老师」一节改口（App 内能做什么 / 只能去官网做什么 / 老师什么时候开口；app 源文件同步）。App 侧（路由 / md·txt 建课 / 上课 / 说话 / 通知落点 / 离线降级）在 app 仓同名分支。顺带：`tutorPurge.service` 两份清单补 `TutorReferral`（M3 加表时漏了，`tutorPurge.spec` 红着；删号删他的 `u:<id>` 行，游客 `ip:` 行不动）。 |
| 2026-09-29 | — | **老师人格 M1 收尾：三条删账号入口都接老师那一线**。`users.controller.deleteAccount`（自助硬删）与 `admin.controller.adminDeleteUser`（老管理后台）此前只删 chat 数据 + User 本体，老师的课 / 教材句柄 / 发布的老师会原样留下（`tutorPurge` 只挂在 `branchAdmin.purgeUserCascade` ⑩.7 上）；现在两处都懒 require `purgeTutorForUser`、都在删 User 之前，与 `chatMemory.purgeUserChatData` 同一条纪律。spec `tutorPurgeEntries`（三个入口各跑一遍：调了、在删 User 之前）；D1 allowlist 加两个 controller。⚠ 自助硬删仍不走整条 `purgeUserCascade`（SECURITY_HARDENING 遗留项 5，待拍板）。另：能不碰 Mongo 的 25 份 spec 在云容器里全绿（182 条），59 份要 mongodb-memory-server 的在容器里跑不了（网络策略拒连 fastdl.mongodb.org），合并前在能跑 `npm test` 的机器上补跑。 |
| 2026-09-26 | — | **真人档换 2.3-Fast + 价表改成按 model 挂价 + 修一处锚偏移**。① `MINIMAX_FLAT_COST` 从「只按时长」改成 **{model: {秒: token}}** —— 原来路由把模型写死成常量，多一个模型就是「两种单价按同一个数收费」，与本文件 `IMAGE_TOKENS` 那次事故（priceOf 拿到请求体却不读 model ⇒ 顶档按最低档收费）同形。② 新增 `MiniMax-Hailuo-2.3-Fast`（官方 $0.19/发 768P·6s、$0.32/10s ⇒ **85,000 / 143,200**，比 2.3 便宜 37%）；裸 API 实测：它**只支持图生视频**（纯文生视频回 `2013 does not support Text-to-Video mode`），而真人档首帧恒为真人照片，天然就是图生视频。③ **修正锚偏移**：2.3 的 135,000/270,000 是按**汇率 7.2 的旧锚**（隐含 482,142 token/$）折的，而全仓 9/24 已改成 447,563 token/$ ⇒ 真人档每发多收 **7.7%**，零症状。现改为 **125,300 / 250,600**，两处同源。⚠ 2.3 那一行**不能删**：已发布的 App（≤2.52）发的就是它。④ 路由的校验收敛成**一条判据**（`minimaxFlatCost(...) === null` 管「模型不在册」与「时长表外」两件事）——原本写成两个 if 是同一条规则的两份实现，实测删掉其中一份全绿（没有任何测试能证明它还活着）。⑤ 表外兜底改成 `Object.values(表).flatMap(...)` 取全表最贵格：表变两层后 `Math.max(...Object.values(表))` 是**对一堆对象取 max = NaN**，而 NaN 流进扣费的结果是**不扣钱**，正好是「报价宁高不低」的反面。测试：`realPersonProxy.spec.js` 加 5 条并把跨仓钉子改挂到 2.3-Fast 那一行，**4 个变异全被抓到**；该组补了每条用例回填余额（免费档 300k 不够连发几笔真扣费）。⚠ **必须与 app 同一批发**：app `economy.ts` 的 real 档已改 model 与 flatCost；老客户端（≤2.52）仍发 2.3，会按 125,300 实扣而界面报 135,000 —— 报价偏高、方向安全，更新后即一致。 |
| 2026-09-26 | — | **MiniMax 区域分流**：新增 `config/minimax.js` —— 中国站与国际站是**两套账号、两把 key、两个域名**（`MINIMAX_API_KEY`→`api.minimaxi.com/v1`、`MINIMAX_INTL_API_KEY`→`api.minimax.io/v1`，路径形状两边逐字相同，2026-09-26 核过官方 API 文档）。`minimax.routes.js` 里写死的 base 与 `process.env.MINIMAX_API_KEY` 全部改走这一处判据（★ base 与 key **必须同区域**：配错站的症状只是一路 401，而那时扣费与退款各已走过一遍，没有任何东西会说是配错了）。判据顺序：显式 `MINIMAX_REGION`（cn/intl，且那侧确实有 key）→ 谁有 key 走谁 → 都没有则 501；两把都配又没写 `MINIMAX_REGION` 时**生产自检拒绝启动**（不让默认值替人决定钱从哪边出）。`/api/minimax/health` 多回一个 `region`（只回区域名，不回 key 与完整 base）。⚠ **任务绑区域**：在哪个站建的只能在同一个站查询与取件，切区域会让在途任务查不到而钱已扣 —— 要切等在途任务跑完。测试 `tests/minimaxRegion.spec.js`（12），3 个变异全被抓到；`realPersonProxy.spec.js` 的 beforeAll 补删国际站那把 key（它自己写着「测试不吃环境的运气」，漏一把就会在配了 key 的机器上真出网）。顺带更正 `.env.example` 一段**过期的话**：「生产配了 `RUNWAY_API_KEY` 启动自检会拒绝启动」那道硬闸在 #78 里已按约定撤掉。⚠ 海螺 3 的**模型 id 与价格还没进表**：那要拿国际站的真实价目核过才能加（照 `MINIMAX_FLAT_COST` 的纪律，不查到价就不放行）。 |
| 2026-09-25 | — | **新增 `tests/chatCharge.spec.js`（12）：四条聊天链路「真的扣钱」的断言**。起因是 #78（陪聊/客服/试聊接进钱包）与 #76（自伤危机协议）改的是 `companion.routes.js` **同一个 `finish` 回调**，合并时取错一侧会得到一段语法完全正确、看起来就是原作者写法的代码，只是 `produced` 永远 false ⇒ **每轮扣 400 再退 400、陪聊静默回到不计费**；而合并前唯一相关的断言是 `billing.spec.js` 那条登记册自检，它只 grep 源码里有没有 `require`——把三处 `produced = Boolean(text)` 全删掉它照样绿（实测）。新套件按链路 × 三种结局钉死账本：成功一轮 = `ark_spend` 一条且**没有退款**；上游一个字都没吐 = `ark_spend` + `ark_refund` 成对、余额归位；危机那一轮 = 账本一条都不写（这条同时钉住「危机 early-return 必须排在 `preAuthorize` 之前」的顺序）。4 个变异全被抓到（三处 `produced` 赋值各一个 + 把 `preAuthorize` 挪到危机闸之前）。⚠ 陪聊与试聊的退款发生在 `res.end()` **之后**，断言前必须等账本读数稳定，否则「该退没退」与「不该退却退了」两种错都测不出来。 |
| 2026-09-24 | — | **陪聊的自伤危机协议 + AI 身份告知 + 首次同意**（加州 SB 243 §22602/§22603/§22604、纽约 GBL §1701/§1702；方案见私密文档《区域分流与供应商方案》§8）：新增 `services/chatSafety.service.js` 与 `models/SafetyReferralStat.js`；`/api/companion/chat` 输入命中 → **不调模型**（0 token）、求助卡进历史（`ChatMessage.kind='safety'`）、发 `safety` 事件（老客户端退化成一句 `sentence`）；`streamCompanionReply` 的**输出侧守卫默认开**（`guard: false` 才关，目前没有该关的链路）：逐句检查，命中即不发该句、abort 上游、改发求助卡、记一次匿名计数，被拦内容不进历史，开守卫时不再发未经检查的 `token` 事件 —— 检测与计数都落在这一处，**新增聊天链路无需改动即受保护**（自审时发现旧写法 `{messages[]}` 与人格试聊两条链路原本一道闸都没有，靠调用方自己记得传必然会漏）；输入侧检测覆盖 `/api/companion/chat` 的两种请求体与 `/api/personas/preview-chat`；求助卡的事件形态（新客户端 `safety` / 老客户端退化成同形 `sentence`）与 SSE 响应头各只有一处实现（`companion.crisisCardEvents` / `companion.openSse`）；系统提示词加两条不可覆盖的安全底线（承认自己是 AI、不谈自伤细节）并在 few-shot 后重发一次，小梦人设从「16 岁左右」改为成年；AI 身份告知 `notice`（新会话 / 空闲 30 分钟 / 每 3 小时，记在 `ChatThread.safety.lastDisclosureAt`）；首次同意（`CompanionSetting.consent` + `PUT /api/companion/consent` + `config.safety`，`COMPANION_REQUIRE_CONSENT=1` 时未同意返回 428）；危机内容不进上下文（换固定占位句）、不进提纯、不进记忆卡。测试 `tests/chatSafety.spec.js`（14），8 个变异全被抓到。 |
| 2026-09-24 | — | **NCII 移除通道（TAKE IT DOWN Act §3，2026-05-19 起 FTC 执法、无小企业豁免）**：新增 `models/TakedownRequest.js`、`services/nciiTakedown.service.js`、`routes/takedown.routes.js`；`POST /api/takedown` **免登录**（受害者通常不是我们的用户），按 §3(b)(1)(A) 校验四个要件（电子签名 / 内容位置 / 好意相信未经同意 / 联系方式），缺一不成立；`dueAt` 由 `receivedAt + 48h` 推导且不接受传值；收到即发邮件给管理员（`TAKEDOWN_NOTIFY_EMAIL`），剩 12 小时与逾期各再发一封（0 号实例、15 分钟一轮）；管理端 `scan` 检索已知相同副本（22 张表的登记表 + 作品页链接展开 + Cloudinary 变换地址按文件名匹配），处置留痕 `removed[]`。站内举报加 `ncii` 理由并进 `URGENT_REASONS`（插队 + 不随删号级联清掉），⚠ 它**不是**法定通道、不产生 48 小时计时。官网 `/takedown` 公示流程，页脚与首页都有入口。⚠ **上线前必须填 `TAKEDOWN_NOTIFY_EMAIL`**：没有收件人时请求只会在日志里留一行 error。测试 `tests/nciiTakedown.spec.js`（19），8 个变异全被抓到。 |
| 2026-09-24 | — | **Google Play 结算（服务端）**（方案 §12 / §15.5）：新增 `config/play.js`（商品表；★ sku 必须与 Play Console 逐字相同）、`services/payment/play.service.js`、`POST /api/pay/play/redeem`（幂等，靠 `TokenOrder.playPurchaseToken` 唯一索引兜底）、`POST /api/pay/play/rtdn?key=…`（Pub/Sub 推送；密钥不对**一律 404**，任何错误都回 200 否则会被无限重推）、每小时拉一次 voidedpurchases（0 号实例，RTDN 的兜底）。`TokenOrder` 加 `playPurchaseToken`(unique partial) / `playOrderId` / `quantity` / `isTest` / `grantedAt` / `consumedAt` / `revokedAt` / `clawbackTokens` / `shortfall` / `voidedQuantity` / `refundType` 与 `refunded` 状态，`user` 改为可空（退款先于兑换到达时要先占位）；`User` 加 `playAccountId` / `playRefundCount`。测试 `tests/playBilling.spec.js`（22），10 个变异全被抓到。⚠ **香港源站到 androidpublisher/pubsub/oauth2 的连通性已实测**（2026-09-24 在生产机上 curl：discovery 200、productsv2 401 鉴权缺失 —— 说明路由通、TLS 通、API 可达）。 |
| 2026-09-24 | — | **四条不计费链路接进钱包 + 退款欠额**（方案 9.1 的 R1.5 与 §15.4）：① 抽出 `services/billing.service.js` —— 钱的序列此前只长在 `chargedArkCall` 里，于是「不走方舟就不扣费」；② `priceOf` 补 **`tts`（33 token/字符）/ `asr`（5,000 token/分钟，按字节上界预扣、按上游真实时长多退）/ `runway`（按秒，单价回溯 Runway 自己的 credit 价目页）** 三种 kind；③ `tts.routes` / `asr.routes` / `runway.routes` / 陪聊 / 客服 / **人格试聊**全部接进钱包（此前这几处 `priceOf`/`charge`/`wallet` 零命中，单账号理论日上限 $1,250/日 + ¥2,160/日）；④ **每日 token 上限**（`DAILY_LIMITS`：免费 150k、付费硬线 3M），判据是「**已花 ≥ 上限**」而不是「已花 + 本次 > 上限」—— 后者会让一段 30 秒的 seedance-2.5（3,045,600）永远点不动，正是 §14.10 自己点名的死配置形状；⑤ Runway 查不到价**一律 501，绝不降级成免费**；⑥ 退款欠额 `tokenWallet.debt` 与冻结（403 `WALLET_FROZEN`）。测试 `tests/billing.spec.js`（23，含一条**扫路由与控制器**的登记册自检 —— 这次真的靠它逮到漏接的人格试聊）+ `tests/walletDebt.spec.js`（21）；16 个变异全被抓到。⚠ 连带改了四个既有套件的夹具：它们用同一个账号连发几十发贵调用，会撞新的日上限，每条用例先清当天流水。 |
| 2026-09-18 | — | **数字人对话记忆 L1+L2（服务器）**（设计见 app 仓 `docs/character-art-privacy-context.md` §B / §C）：新增 `ChatThread` / `ChatMessage` / `ChatMemory` / `ChatUsageLog` / `DeletionLog` 五个模型、`services/chatMemory.service.js`、`routes/chatThreads.routes.js`（`/api/chat`）；`/api/companion/chat` 与 `/api/support/chat` 加 `{ message, threadId? }` 按会话写法（历史服务端持有、`thread` 事件、`done` 带 `threadId` + `context`、回复后按用量自动提纯），旧 `{ messages[] }` 写法原样保留；`aiClient.aiChatStream` 带 `stream_options.include_usage` 并以 `opts.onUsage` 交出用量（端点不认就去掉重发，可与 max_completion_tokens 换名叠加），`aiComplete` 多返回 `usage`、收 `opts.maxTokens`，新增 `normalizeUsage`（DeepSeek / OpenAI 两种 usage 字段）；`streamCompanionReply` 加 `thread` / `finish` 两个可选钩子，并修两处老毛病（两条聊天链路都修）：客户端在开流前就断开时直接 abort（此前 `close` 已错过，上游照跑完、token 照扣）；上游半路出错时把缓冲里的半句静默收进正文。删账号的三条入口（`branchAdmin.purgeUserCascade` ⑩.5，回执多 `chatThreads` / `chatMemories`；`users.deleteAccount`；admin 删用户）连带硬删对话数据。切句器收尾丢掉被截断的半个标签。请求体的 `threadId` 可为 null（等同不给）。`.env.example` 加 `COMPANION_CTX_BUDGET` / `SUPPORT_CTX_BUDGET`。测试：新增 `tests/chatMemory.spec.js`（49）、`tests/aiClientUsage.spec.js`（8）。 |
| 2026-09-08 | — | **修：回炉的三条不可逆路径**（#62 合并前的聚焦复核挖出，三位评委一致 do-not-merge；三条都只在回炉链路上，而回炉要客户端带 segments/branchTree/deck 才触发 ⇒ App 未发版时线上够不到）。① `transferAssetsFor` 现在把转存账目回给调用方，回炉在写库**之前**判 `failed > 0` 就整句拒（502 `REVISE_TRANSFER_FAILED`）—— 此前失败被静默降级成方舟临时链接或空串，而 ⑤ 的差量回收随后把**旧的那条永久资产**当 gone 删掉，接口还回 200、弹幕已清、版次已涨、通知已发。② 409 分支的孤儿回收把 in-use 方向用反了：`assetInUseByOthers` 用 `_id: {$ne: 本条}` 排除自己，而 409 的成因恰恰是「另一发已经把这批新地址写进了同一条作品」⇒ 会把**赢家刚上线的成片**当孤儿 destroy。新增 `keepUrlsOf(before, now)`（keep 集的唯一实现）把库里当下那份 assetUrls 并进来。③ `scripts/backfillAssetUrls.js` 的 bulkWrite 只按 `_id` 定位：这个脚本按设计是**服务端在线时**跑的，读与写之间运行时写过的 assetUrls 会被旧正文整份覆盖，而覆盖之后 `$exists` 判据照样是 0（**假的全绿**）。更新条件补上 `assetUrls: {$exists:false}`，新增 `--verify` 模式（比对 stored 与按正文现算的集合），`buildOp` 提成可导出的唯一判据。测试：新增 `tests/backfillAssetUrls.spec.js`（4 条）与 R10 / R11a / R11b，三条都做过**负向验证**（退回旧写法必红）。 |
| 2026-09-07 | — | **门禁收口（铁律六）**：上一行那次改动里 `branchVideo.controller.js` 与 `branchProject.controller.js` 各写了一份逐字相同的 `failWith(status, code, message, details)`（带**自定义 code + 整句中文**的 4xx，`utils/http` 里那几个的 code 是 `errorCodes` 固定枚举、兜不住 `REVISE_*` / `PROJECT_*`）。合并进 `utils/http.js` 并导出，两个控制器改成 import；随之两边的 `require("../utils/AppError")` 都成了死 import，一并删掉。行为零变化（`branchRevise` / `branchProject` / `branchVideoVisibility` / `branchDelete` / `branchDanmaku` / `report` / `security` 全绿）。 |
| 2026-09-07 | — | **已发布作品的「回炉重做」（服务端）**（设计见 app 仓的特性 B 规格）：新增 `models/BranchProject.js`（画布快照，独立集合、按 `video` 唯一、不加 TTL）、`schemas/branchProject.schemas.js`（`NO_LOCAL` 不变量 + 2MB/100 条/50MB 三个**拍出来的**阈值）、`routes/branchProject.routes.js`、`controllers/branchProject.controller.js`、`scripts/backfillAssetUrls.js`（`npm run backfill:asset-urls`）。`BranchVideo` 加 `revision` / `revisedAt` / `assetUrls`（必须进 schema：mongoose strict 会把 `$inc` 静默丢掉）。`PATCH /api/branch/videos/:id` 扩成**唯一的内容写入通道**：`updateBody` 加 `segments` / `branchTree` / `deck` / `baseRevision`（**仍然绝不 `.loose()`**，takedown 那道安全门不动），带了内容字段即回炉——四道 400（`REVISE_PAID` / `REVISE_TAKEN_DOWN` / `REVISE_LOCKED` / `REVISE_NO_BASE`）、乐观并发 409（`REVISE_CONFLICT` + `details.currentRevision`）、资产差量回收（新增 `assetInUseByOthers` **唯一实现**，`purgeVideo` 与回炉共用——此前 `purgeVideo` 一道 in-use 判定都没有，回炉之后新旧两版共享资产会变成常态，删一条打死另一条）、清空该作品弹幕、`BRANCH_REVISED` 通知收藏者（并发 8、上限 500、进 `NOTIF_DEDUP_KEYS` 去重）。`transferDraftAssets` 重构成 `transferAssetsFor`（**只处理真的带了的键**，顺带修掉无条件读 `draft.segments.length` 的 500）；`toVideoPayload` 加 `revision` / `revisedAt`；`purgeVideo` 与 `purgeUserCascade` 双双级联删 `BranchProject`；PATCH 挂上限流 `branch:revise` 6/分钟（此前一条限流都没有）；举报复核的作品对象带上 `revision` / `revisedAt`（**不是**内容快照）。⚠ **上线顺序**：服务端上线 → 立刻跑 `backfillAssetUrls` 并确认 `countDocuments({ assetUrls: { $exists: false } }) === 0` → 才发 App（漏了这一步，删一条新作品会 destroy 掉老互动作品分支段还在用的资产，老作品当场黑屏、零报错）。⚠ 老 App（≤v2.45）**收不到** `BRANCH_REVISED`（它的 `BRANCH_NOTIFICATION_TYPES` 是请求层白名单）——对未升级用户观众知情为零，不是"降级显示"。测试：新增 `tests/branchProject.spec.js`、`tests/branchRevise.spec.js`；`tests/branchVideoVisibility.spec.js` 里那条「片段与卡组改不动」改写成四条（非作者 / 付费 / 已下架 / **takedown 仍被 strip**）并留在原 describe 里。 |
| 2026-09-07 | — | **修：直传的 raw 包取不回来**（合并 #60 后第一次真机跑直传就撞上）。`downloadDirectBundle` 原来走公开投递地址，而本账号对 raw 的**公开投递是关的**：实测公开地址 401、带签名的投递地址 401、Admin API 回的 secure_url 也 401，只有 `private_download_url` 生成的 `api.cloudinary.com/v1_1/<cloud>/raw/download?...signature` 回 200（822,693 字节，与设备上传的原文件逐字节相等）。改走签名下载地址（public_id 必须带扩展名、format 传空串 —— 拆成 base+"zip" 实测 404）。★ 这一条 jest 抓不到：spec 里 axios 是 mock 的，契约全绿也证明不了投递域名放不放行。 |
| 2026-09-07 | — | **Live2D 模型包签名直传**（创作中心 P3 的服务端前置）：抽出 `services/directUpload.service.js` 作为签名直传票的唯一实现，模板视频 / 发布成片两处逐字重复的签名代码收敛到它（行为不变，`tests/uploadsMediaDirect.spec.js` 与 `tests/branchTemplate.spec.js` 钉住）；`utils/templateVideoAsset.js` 加 `LIVE2D_BUNDLE_FOLDER` / `ownLive2dBundlePublicId`（**回带 .zip** —— raw 资产的 public_id 含扩展名，destroy 与投递地址都要用它）；`POST /api/live2d-models/bundle/sign` 出票，`/inspect` 与 `POST /api/live2d-models` 收 `bundleRef`（+ `bundleName`），取回走公开投递地址而非 Admin API，体积闸在服务层补回（直传路上 multer 不在链上），create 在 finally 里回收那份 raw 资产。测试：新增 `tests/live2dBundleSign.spec.js`。⚠ 已知：`tests/uploadsMediaDirect.spec.js` 在本机（Windows）beforeAll 注册用户时报 MongoNotConnectedError 全挂，在 origin/main 的干净工作树上同样复现，与本次改动无关。 |
| 2026-09-05 | — | **数字人创作中心 P1（服务器）**（设计见 app 仓 `docs/digital-human-creator-center.md`）：① 人物模型——新增 `services/live2dCapabilities.service.js`（能力档案提取 / 自动映射 / 映射校验），`Live2dModel` 加 `capabilities` / `mapping` / `license` / `takenDown`，`POST /api/live2d-models/inspect`（只看不存），上传 / 修改收 `mapping`（写成包内 `companion.json`，运行时按相对路径读；老包没有此文件行为不变）/ `entry` / `selfMade`，`inspectModel3Json` 加 moc3 文件头校验，`findModelEntryFile` 优先 model3.json 并支持指定入口；下架过滤进列表 / 详情 / `loadUsableModel`。② 人物人格——`Persona.style` 加 `tone` / `addressUser` / `greeting` / `examples` / `boundaries`（`styleDescriptorOf` 一并拼进，上限 900），`Persona` 加 `takenDown`；`POST /api/personas/analyze`（素材分析）、`POST /generate` 扩参（basics / questionnaire / analysis / only+draft，向后兼容 chatText）、`POST /preview-chat`（草稿试聊 SSE）；`listPersonas` 改数据库分页 / 搜索 / 排序（此前全量 find 再 JS 过滤）；`companion.service` 抽出 `streamCompanionReply` 与 `personaExampleMessages`，首页看板娘与客服聊天都把人格示例对话当 few-shot 注入；`persona.controller.computeStyleDescriptor` 改为 `personaAccess.styleDescriptorOf` 的别名（此前两份实现）。测试：新增 `tests/live2dCapabilities.spec.js`、`tests/personaWizard.spec.js`；`tests/live2dModel.spec.js` 的假 moc3 补 `MOC3` 头。 |
| 2026-09-04 | — | **声音市场（豆包 1.0 混音模板）**：`config/voices.js` 加 `MIXABLE_VOICES`（23 个 2026-09-04 逐个验证过能出声的 1.0 音色，分性别）/ `isMixableVoice` / `MAX_MIX_VOICES`，2.0 目录每条带 `generation` / `mixable`；`utils/voiceSettings.js` 的 VoiceSettings 加 `mix`（1～3 味 1.0 音色，权重归一到和 = 1、三位小数，2.0 进来 400 且 message 说明只能混 1.0）与 `templateId`，合并改为「声音身份整体取自第一个带身份的层」；`CompanionSetting.voiceSettingsSchema` 子文档同步加 `mix` / `templateId`（Persona / Live2dModel 复用）；新增 `VoiceTemplate` + `VoiceTemplateLike` 与 `/api/voice-templates`（列表 / 详情 / 创建 10 次/分钟 / 改 / 删 / like / use）、`services/voiceTemplate.service.js`（`{ templateId }` → 快照展开，数字人设置 / 人格 / 模型三个写入口共用；删模板只把引用方的 `templateId` 置 null）；`GET /api/tts/voices` 多出 `mixable` / `maxMixVoices`，`POST /api/tts` 的 `mix` 同时收 `{ id, w }` 与 `{ voiceId, weight }`（≤3 味）；`middleware/error.js` 对 ZodError 改读 zod 4 的 `issues`（此前 `details` 一直是 undefined）并把 superRefine 的 custom 人话当 message。测试：新增 `tests/voiceTemplate.spec.js`、`tests/tts.spec.js`（mock fetch），`tests/companionSetting.spec.js` / `tests/live2dModel.spec.js` 补混音合并与模板展开。 |
| 2026-09-04 | — | **数字人的人格 / 音频 / Live2D 模型市场**：`Persona` 加「音频」板块 `voice`（豆包音色/语速/音高/语调指令，`utils/voiceSettings.js` 统一形状）；新增 `CompanionSetting`（用户给数字人选的人格 / 模型 / 音频覆盖，`GET|PUT /api/companion/settings`）；`/api/companion/config` 与 `/api/support/config` 带解析后的 `persona` / `model` / `voiceSettings`，两条聊天链路按人格注入【人设】段、每句 `tts.instruct` 前置人设语调；新增 **Live2D 模型市场** `/api/live2d-models`（`Live2dModel` + Install/Like，上传 = 模型包 + 推荐人格 + 推荐嗓子三板块，产物在 `uploads/live2d-market/`），zip 解压逻辑从 `components.controller.js` 抽到 `services/live2dBundle.service.js` 并补了 model3.json 校验；`GET /api/tts/voices` 音色目录（`config/voices.js`）。测试：`tests/live2dModel.spec.js`、`tests/companionSetting.spec.js`。 |
| 2026-09-04 | — | **App「AI 客服」服务端**：新增 `SupportTicket` 模型、`/api/support`（SSE 问答 + 转人工工单）与 `/api/admin/support`（工单队列/回复/改状态）、`services/support.service.js`（知识检索 + 提示词 + 归纳）、`src/knowledge/support-kb.md`；`Notification` 枚举加 SUPPORT_TICKET / SUPPORT_REPLY；`email.service` 抽出通用 `sendEmail`；`.env.example` 加 `SUPPORT_AGENT_NAME`、`SUPPORT_NOTIFY_EMAIL`；评测脚本 `scripts/evalSupport.js`。 |
| 2026-04-21 | 4.58 | **补充前端开发代理**：`client/vite.config.ts` 新增 `/api` 开发代理，默认转发到 `http://localhost:4000`，如显式设置 `VITE_API_BASE` 则改用对应目标；`client/src/config.ts` 改为开发环境优先使用同源相对路径，OAuth 跳转也统一复用同一 API 基址策略，减少本地联调时跨域和绝对地址心智负担。 |
| 2026-04-21 | 4.57 | **修正前端本地开发 API 默认指向**：`client/src/config.ts` 在开发环境未显式配置 `VITE_API_BASE` 时，默认回落到当前主机的 `:4000`，避免本地联调误连线上 API；`client/.env.example` 同步改为本地开发默认值，并明确生产/预发需显式覆盖。 |
| 2026-04-21 | 4.56 | **补充 Group 社交生态与动态发布链路**：新增 `/api/groups`、`Group` 模型、用户 `joinedGroupSlugs` 与 Idea `groupSlug/groupName`；前端新增 `/groups` 页面、首页 group 过滤、新建想法 group 选择与 `dynamic` 发布类型；Profile 页新增 `home / ideas / dynamics` 视图并支持总览预览入口。 |
| 2026-02-27 | 1.0 | 初始版本 |
| 2026-02-27 | 1.1 | 添加国际化模块说明 |
| 2026-02-27 | 1.2 | 添加所有页面必备功能章节 |
| 2026-02-27 | 2.0 | **重构精简版**：核心到边缘，文件详解，关联关系 |
| 2026-02-27 | 2.1 | **添加AI开发工作流程**：创建.ai-instructions.md，在关键文件添加规范注释 |
| 2026-02-27 | 2.2 | 修复管理端文档读取：兼容不同部署目录结构 |
| 2026-02-27 | 2.3 | 启动时自动同步 PROJECT_STRUCTURE.md 到 server 根目录 |
| 2026-02-27 | 2.4 | 构建时自动复制文档到 server 根目录，修复登录表单提示 |
| 2026-02-27 | 2.5 | 文档读取支持远程URL，Docs页面支持配置GitHub链接 |
| 2026-02-27 | 2.6 | 设置默认GitHub仓库与文档URL（server仓库） |
| 2026-02-28 | 2.7 | **私信系统**：新增MessagesPage、MessageRequestsPage，3个后端模型(UserReputation/MessageRequest/DirectMessage)，2个控制器(messages/reputation)，1个路由(messages) |
| 2026-02-28 | 2.8 | **黑名单管理系统**：新增BlacklistPage，新增DmRequestBlock后端模型，新增/修改4个后端API (blockDmUser/unblockDmUser/listDmBlacklist/getDmBlockStatus)，修改NotificationsPage支持私信对话删除+可选黑名单，修改UserHoverCard支持黑名单切换，前端新增15个i18n键（messages模块），更新翻译资源从355/353键→370/368键 |
| 2026-03-01 | 2.9 | **关注列表搜索和共同关注功能**：修改UserProfilePage，在关注/粉丝列表添加搜索栏，支持按用户名搜索；查看他人关注/粉丝时标注"共同关注"并显示在列表前列；新增5个i18n键，更新翻译资源从370/368键→375/373键 |
| 2026-03-01 | 3.0 | **全局用户搜索功能**：在UserProfilePage顶部添加全局用户搜索栏，支持按用户名搜索全平台用户；实时显示搜索结果（头像、昵称、用户名），点击跳转到用户主页；新增2个i18n键，更新翻译资源从375/373键→377/375键 |
| 2026-03-05 | 3.1 | **评论回复嵌套系统和通知优化**：修改Comment模型添加parentCommentId和replyCount字段；IdeaDetailPage支持评论回复（展开/收起、自动展开、嵌套显示）；NotificationsPage添加Replies tab分离回复通知；NotificationsDropdown菜单项添加Replies选项，修正System/Replies的计数逻辑；后端API新增POST /ideas/:id/comments支持parentCommentId、GET /ideas/:id/comments/:commentId/replies；验证模式添加parentCommentId字段；新增i18n键（tabReplies、reply），翻译资源保持377/375键 |
| 2026-03-05 | 3.2 | **账号注销功能**：在UserProfilePage添加"Delete Account"按钮（仅自己的资料页显示）；确认对话框警示操作不可撤销；后端新增DELETE /api/users/:id接口，删除用户及关联数据；删除成功后清除token并重定向登录页；新增4个i18n键（deleteAccount、deleteAccountConfirm、deleteAccountWarning、deleteAccountButton、accountDeleted），更新翻译资源从377/375键→381/379键 |
| 2026-03-06 | 3.3 | **外部来源导入功能**：支持从其他平台（贴吧、知乎、Twitter等）导入创意；新增Idea.externalSource字段（platform/url/originalAuthor/sourceCreatedAt）；新增platformConfig.ts工具（12个预设平台+图标+URL自动检测）；NewIdeaPage/EditIdeaPage添加外部来源表单（平台下拉选择、URL自动检测、平台图标）；IdeaDetailPage/HomePage显示外部来源标签并支持跳转原帖；后端新增scraper.controller.js+scraper.routes.js，使用axios+cheerio实现智能内容抓取（OpenGraph/Twitter Cards/多重选择器）；新增POST /api/scraper/fetch API（需登录）；安装axios+cheerio依赖；新增14个i18n键（selectPlatform/platformDetected/autoFetch/autoFetchSuccess等），更新翻译资源从381/379键→391/389键 |
| 2026-03-07 | 3.4 | **外部链接备注窗口（Linked Content Window）**：支持在创意的外部链接中添加位置备注和评价；在IdeaDetailPage添加链接小窗口（iframe嵌入预览+全屏模式）；仅在全屏模式下允许查看和添加位置备注（最小化响应式布局影响）；位置备注使用百分比坐标（x/y 0-100%）；备注自动同步到评论区并附带跳转链接；评论中点击"跳转到备注"自动进入全屏并闪烁高亮标记（1.6秒动画）；后端新增Idea.externalSource.linkNotes数组（externalLinkNoteSchema含x/y/content/user/timestamps）；Comment模型添加externalLinkNote元数据（noteId/x/y）实现双向关联；新增GET/POST /api/ideas/:id/link-notes API（optionalAuth/requireAuth）；ideas.controller.js新增listExternalLinkNotes和addExternalLinkNote函数（自动创建关联评论+通知）；client/src/api.ts添加ExternalLinkNote类型；client/src/pages/IdeaDetailPage.tsx新增完整链接小窗口UI（iframe、标记覆盖层、备注表单、备注列表、全屏状态管理、闪烁动画逻辑）；新增19个i18n键（linkWidgetTitle/linkWidgetSubtitle/linkWidgetFullscreenRequired等），更新翻译资源从391/389键→410/408键 |
| 2026-03-07 | 3.5 | **新建创意流程拆分与模式化表单**：新增`NewIdeaTypePage`作为`/ideas/new`入口，先选择创建类型（business/feedback/external/daily）再进入`/ideas/new/:mode`；`NewIdeaPage`改为按模式控制字段显示与提交逻辑，避免互斥功能冲突（如Request AI review与Submit As Feedback）；feedback模式隐藏tags输入并固定标签为“反馈bug/网站建议”；external模式支持“Other/其他”双语选项，选择后可填写具体平台名，提交时具体平台名写入`externalSource.platform`并自动加入tags（不使用“其他”tag）；新增顶部“当前模式徽章 + 一键切换模式”条；同步更新中英翻译键。 |
| 2026-03-07 | 3.6 | **截图标注与统一图片上传系统**：外链标注升级为“截图+备注”流程（全屏下先捕获屏幕再保存标注），标注数据新增`screenshotUrl`和`panelY`；全屏标注列表精简为“仅右侧半透明面板展示”，支持拖拽并通过`PATCH /api/ideas/:id/link-notes/:noteId/position`持久化位置；标注保存后继续同步到评论区，评论可展示截图。新增统一内容图片上传接口`POST /api/uploads/image`（`uploads.routes.js`），上传中间件重构为头像/内容双通道并统一5MB限制（`middleware/upload.js`）。`Idea/Comment/LeaderboardPost`新增`imageUrls`字段，创意创建/编辑、评论/回复、排行榜提名均支持图片上传与渲染；`api.ts`新增`apiUploadImage`封装；`IdeaDetailPage/NewIdeaPage/LeaderboardDetailPage`补齐前端上传交互与预览；中英文翻译资源新增截图标注文案，键总数更新到540/540。 |
| 2026-03-08 | 3.7 | **下线 annotation 功能并清理后端**：`IdeaDetailPage`移除截图标注/跳转备注 UI，外链区域简化为来源卡片 + Open Website。后端删除 `GET/POST /api/ideas/:id/link-notes` 与 `PATCH /api/ideas/:id/link-notes/:noteId/position` 路由；`ideas.controller.js` 移除 link-note 相关控制器与输入校验；`Idea.externalSource` 删除 `linkNotes` 子结构；`Comment` 删除 `externalLinkNote` 字段；`client/src/api.ts` 删除 `ExternalLinkNote` 类型并移除 `apiUploadImage` 的 `annotation` scope。同步更新文档章节描述。 |
| 2026-03-10 | 3.8 | **外部导入与封面能力增强**：新增 `TagMapPage` 与 `AdminScraperPage` 路由（`/tag-map`, `/admin/scraper`）；`scraper.controller.js` 扩展 BiliBili 批量导入、任务历史、封面转存与 Auto Fetch 平台/作者/封面返回；新增 `ScraperJob` 模型记录导入历史；`scraper.routes.js` 新增 `import-cover` 与 admin crawler/history API；`Idea` 新增 `coverImageUrl` 字段并在 `NewIdeaPage` 支持封面上传、Auto Fetch 预填与平台不在列表时自动切换 Other；`HomePage` 卡片支持半透明封面背景显示。 |
| 2026-03-10 | 3.9 | **BiliBili 标签抓取修复与 UI 层级优化**：修复 BiliBili 标签抓取功能，使用独立标签 API (`/x/tag/archive/tags`) 替代不返回标签的视频信息 API，解决标签自动填充失败问题；创建 `test-tags-api.js` 测试脚本验证 API 可用性；UserHoverCard 组件重构为 React Portal 渲染模式（`createPortal`），添加智能边界检测（防止超出视口），提升 z-index 至 99999，彻底解决被其他元素遮挡问题；IdeaDetailPage iframe 安全权限优化，移除 `allow-top-navigation` 防止自动劫持父窗口导航，保留 `allow-top-navigation-by-user-activation` 支持用户点击跳转；为 scraper 和 auth 中间件添加详细调试日志便于排查 412 错误；前端 AdminScraperPage 添加针对性错误提示（412/401/403）。 |
| 2026-03-10 | 4.0 | **Cloudinary 持久化与 TagMap 交互升级**：后端图片链路统一迁移到 Cloudinary（`config/cloudinary.js` + `middleware/upload.js`），`me.routes.js`、`uploads.routes.js`、`ideas.controller.js`、`scraper.controller.js` 的头像/内容图/封面转存改为云端持久化；`index.js` 启动新增 Cloudinary 配置校验；补充 `server/.env.example` 云存储环境变量。`TagMapPage.tsx` 新增 idea 小点 tooltip，支持桌面端 hover 显示 tags、移动端长按显示并防止误触跳转。 |
| 2026-03-15 | 4.1 | **推荐流与多 Tag 搜索排序升级**：`HomePage.tsx` 默认排序新增“推荐（For You）”，基于用户最近搜索 tags 生成个性化 idea 列表，同时保留最新与热门排序。`ideas.controller.js` 的 `GET /api/ideas` 列表逻辑升级为打分排序：当存在搜索词时，多个 tag 改为“任一相关即召回”，并按 tag 相关性、文本相关性、互动热度（点赞/评论/收藏/浏览）和新鲜度综合排序；当排序为推荐时，使用 recentTags 参与个性化推荐打分。同步更新中英文首页文案。 |
| 2026-03-15 | 4.2 | **推荐流冷启动与搜索命中高亮**：`ideas.controller.js` 为推荐流新增冷启动兜底，当用户尚无搜索记录时，优先推送近期高互动 idea；`HomePage.tsx` 搜索框新增多 tag 相关搜索提示，搜索结果中的命中 tag 使用高亮样式突出显示，帮助用户理解“任一相关即可召回”的排序机制。 |
| 2026-03-15 | 4.3 | **推荐流去重与用户反馈**：新增 `IdeaRecommendationFeedback` 模型记录用户对推荐内容的负反馈；`GET /api/ideas` 在推荐模式下接入 `IdeaView` 浏览记录与推荐反馈，对近期已看过 idea 自动降权，对“不感兴趣”内容直接过滤，对“已推荐过”内容显著降权。`HomePage.tsx` 为登录用户新增“不感兴趣 / 已推荐过”反馈按钮，点击后当前推荐卡片立即移除，并通过新接口 `POST /api/ideas/:id/recommendation-feedback` 持久化用户偏好。 |
| 2026-03-15 | 4.4 | **推荐反馈撤销能力**：新增 `DELETE /api/ideas/:id/recommendation-feedback` 用于撤销推荐反馈；`HomePage.tsx` 在用户点击“不感兴趣 / 已推荐过”后显示带“撤销”按钮的交互提示，允许快速纠正误点并恢复当前卡片展示。 |
| 2026-03-19 | 4.5 | **文档与 Workshop 结构同步**：补回仓库根目录 AI 文档入口；修正文档中的实际目录位置与数量；新增 Creative Workshop 页面、布局画布、模板模型、评论、AI 改版、热门标签与 Heat Map 说明。 |
| 2026-03-20 | 4.6 | **全站模板编辑与全局 AI 流程文档同步**：更新结构树（新增 `SiteTemplateEditOverlay`、`SiteGlobalAiAssistant`、`siteDraft`）；补充 `/api/workshop/ai/site-edit` 端点与操作模型；补充 `WorkshopTemplate.siteDraft` 存储说明；更新 `WorkshopPage` 全站编辑入口与 `WorkshopEditorPage` 的 `fromSiteEdit` 发布信息流程。 |
| 2026-03-20 | 4.7 | **OpenClaw 仓库入口接入**：在仓库根目录新增 `CLAUDE.md`，将 OpenClaw/Claude 风格代理统一桥接到 `server/.ai-instructions.md`、`server/PROJECT_STRUCTURE.md` 与 `server/AI-WORKFLOW-SYSTEM.md`，避免规则源分叉。 |
| 2026-03-21 | 4.8 | **OpenClaw AI 员工记忆层接入**：新增 `MEMORY.md` 与 `memory/2026-03-21.md`，强化 `AGENTS.md`、`CLAUDE.md`、`USER.md` 与 `HEARTBEAT.md` 的自动启动、任务记忆与长期知识沉淀规则，让 OpenClaw 默认按仓库文档和记忆体系工作。 |
| 2026-03-21 | 4.9 | **OpenClaw 强化 hook 与知识分层接入**：新增 `BOOT.md` 与 `memory.md`，将记忆拆分为长期协作事实、项目知识库与每日任务日志；启用 `boot-md`、`bootstrap-extra-files`、`session-memory`、`command-logger` hook，使 OpenClaw 启动时更强制地读取规则与记忆，并在会话重置时自动沉淀上下文。 |
| 2026-03-21 | 4.10 | **OpenClaw 深度安全加固**：启用 `tools.fs.workspaceOnly`、`tools.deny`、`agents.defaults.sandbox.mode=all`，并将 `gateway.nodes.denyCommands` 扩展到 12 项，形成工具层/沙箱层/网关层三层防线。 |
| 2026-03-21 | 4.11 | **补充 OpenClaw 团队上手教程**：在本文新增“OpenClaw 团队快速上手”章节，提供安装、onboard、复制记忆文件、启用 hooks、同步安全策略、启动与验证命令，便于组员快速接入现有工作流。 |
| 2026-03-21 | 4.12 | **修复无 Docker 启动失败指引**：在上手教程中补充 sandbox 双路径（Docker=all / 无Docker=off），并明确 `Sandbox mode requires Docker` 的处理方式，避免 boot 阶段失败。 |
| 2026-03-21 | 4.13 | **补充 Docker 安装版本要求**：在 OpenClaw 上手教程中明确要求安装 Docker Desktop 最新稳定版 `Windows - AMD64`，并给出 `docker --version` 验证命令。 |
| 2026-03-21 | 4.14 | **补充 Docker 安装细节**：新增 Docker Desktop 官方下载入口，并在安装步骤中明确建议启用 `WSL 2 based engine`，减少新同学安装后二次排障。 |
| 2026-03-21 | 4.15 | **补充 WSL 修复命令**：在 Docker 安装小节新增“WSL 未启用”处理命令（`wsl --install` + 重启），减少安装后卡住问题。 |
| 2026-03-21 | 4.16 | **补充 Dashboard 稳定编辑规约**：新增“单文件串行编辑”规则（单文件、单指令、唯一上下文、临时关闭自动保存/保存格式化、1-2 文件回读确认），降低 OpenClaw 编辑失败与冲突风险。 |
| 2026-03-21 | 4.17 | **OpenClaw 启动降耗优化**：将 bootstrap 默认注入文件收敛为 `MEMORY.md` 与 `memory.md`，`session-memory.messages` 下调至 `4`，并同步 `tools.allow` 去除 `cron`，降低重复读取与上下文占用。 |
| 2026-03-21 | 4.18 | **新增 OpenClaw 自维护模式**：新增仓库根目录 `MAINTENANCE.md` 作为长时 unattended 巡检/修复的单一规则源，并让 `AGENTS.md`/`CLAUDE.md` 只保留入口引用，便于让 OpenClaw 长时间自主维护项目。 |
| 2026-03-21 | 4.19 | **新增一键自维护启动脚本**：新增仓库根目录 `start-openclaw-maintenance.cmd`，可直接创建独立 maintenance 会话并发送启动指令，把输出写入 `memory/maintenance-logs/`，省去手动打开 dashboard 和粘贴首条消息。 |
| 2026-03-22 | 4.20 | **增强一键自维护可用性**：`start-openclaw-maintenance.cmd` 新增“自动打开对应 dashboard 会话”能力，并新增 `open-latest-maintenance-log.cmd` 用于一键查看最新维护结果。 |
| 2026-03-22 | 4.21 | **增强运行可观测性与稳定跳转**：`start-openclaw-maintenance.cmd` 新增运行/完成状态标记（`*.status.txt`、`*.running`、`*.done`）与窗口状态提示，dashboard chat 解析改为独立 `scripts/openclaw/open-dashboard-chat.ps1`，并新增 `check-latest-maintenance-status.cmd`。 |
| 2026-03-22 | 4.22 | **优化维护入口与续跑体验**：`start-openclaw-maintenance.cmd` 取消启动时自动打开默认 dashboard，仅保留结束后 chat 跳转；新增 `continue-latest-maintenance.cmd` 复用最近 session 一键续跑，并在启动脚本结束时给出续跑提示。 |
| 2026-03-22 | 4.23 | **增强续跑容错与文档指引**：`continue-latest-maintenance.cmd` 续跑提示词新增 read offset 越界自愈策略（检测到 `Offset beyond end of file` 时改为新边界重读并继续）；`MAINTENANCE.md` 新增对应 runtime noise 说明与处置步骤。 |
| 2026-03-22 | 4.24 | **增强续跑编辑容错**：`continue-latest-maintenance.cmd` 续跑提示词新增“Found N occurrences”歧义编辑自愈策略（改为重读文件并使用函数名/唯一上下文的小范围编辑）；`MAINTENANCE.md` 新增对应 runtime noise 说明与处置步骤。 |
| 2026-03-22 | 4.25 | **同步首跑容错并新增摘要 helper**：`start-openclaw-maintenance.cmd` 同步 read offset / 歧义 edit 自愈提示，避免首跑与续跑规则分叉；新增 `show-latest-maintenance-summary.cmd`，可直接查看最近维护结果摘要而不打开整段 JSON 日志。 |
| 2026-03-26 | 4.26 | **评论互动增强**：新增评论/回复评论点踩能力（与点赞互斥并展示点踩数）；`IdeaDetailPage` 在回复列表中新增“引用原评论”块，展示被回复评论内容及其点赞/点踩计数，便于直观对比观点反馈。 |
| 2026-03-26 | 4.27 | **点踩评论接入通知中心**：后端新增 `DISLIKE_COMMENT` 通知类型并在评论点踩时触发；通知中心新增“收到的踩”分类（`/notifications?tab=dislikes`），支持单独筛选和下拉菜单未读计数展示。 |
| 2026-03-26 | 4.28 | **通知中心赞/踩总览补充**：`NotificationsPage` 新增“收到的赞/踩总览”分类（`/notifications?tab=reactions`）聚合点赞与点踩通知；同时保留 likes/dislikes 子分类用于精细筛选，`NotificationsDropdown` 同步新增总览入口与未读计数。 |
| 2026-03-29 | 4.29 | **新建想法内容优先AI草稿**：新增 `POST /api/ideas/draft`，支持根据用户输入内容生成标题/摘要/标签草稿；`NewIdeaPage` 在 business/daily 模式新增“一键AI预填”并自动回填可编辑字段；移除新建页手动 `licenseType` 输入，统一提交 `default`。 |
| 2026-03-29 | 4.30 | **商业想法AI评审兜底与编辑页字段对齐**：`requestAiReview` 增加 worker 未启用时的同步执行兜底，避免“请求后无效果”；`EditIdeaPage` 按 `ideaType` 对齐模式表单，business 模式隐藏 `licenseType`、`isMonetizable`、外部来源开关，消除与新建页不一致字段。 |
| 2026-03-29 | 4.31 | **移除新建想法 licenseType 字段**：`NewIdeaPage` 新建请求不再发送 `licenseType`；后端 `createIdeaBody` 移除创建时 `licenseType` 校验字段，`createIdea` 统一按默认值写入，确保所有新建想法流程都不再暴露或依赖该输入。 |
| 2026-03-29 | 4.32 | **隐藏详情页 licenseType 展示**：`IdeaDetailPage` 详情元信息区移除 `licenseType` 标签显示，仅保留可见性展示，前端不再向用户暴露该字段。 |
| 2026-03-29 | 4.33 | **反馈模式接入AI草稿**：`NewIdeaPage` 的 feedback 模式新增 AI 生成标题/摘要/标签能力；生成标签在提交时会与固定反馈标签合并写入，兼顾自动补全与反馈分类稳定性。 |
| 2026-03-29 | 4.34 | **地区化认证能力开关**：后端新增 `GET /api/auth/capabilities`，基于请求国家头（如 `cf-ipcountry` / `x-vercel-ip-country`）返回 OAuth 可用性与 provider 列表；`LoginPage`/`RegisterPage` 按返回结果动态显示 OAuth，并保留前端环境变量与 query 参数兜底开关。 |
| 2026-04-08 | 4.35 | **阿里云香港 V1 部署基线**：明确主站节点为阿里云香港，保留 Cloudinary 与 MongoDB 的第一阶段方案；新增阿里云香港部署手册、前后端环境变量示例，并将 `server/deploy.sh` 收敛为仅部署服务端仓库，为双 GitHub 仓库独立发布做准备。 |
| 2026-04-10 | 4.36 | **阿里云香港首版上线完成**：`server` 仓库已部署到 `/var/www/ideahub-server`，`client` 仓库通过 GitHub Actions 发布到 `/var/www/ideahub-client-dist`；主站 `https://ideahubs.org` 与 API `https://api.ideahubs.org/api/health` 已公网验证通过，TLS 切换为 Let's Encrypt。 |
| 2026-04-11 | 4.37 | **OAuth 账号隔离修复**：`oauth.routes.js` 不再按 email 自动把 GitHub/Google 并入已有账号；当第三方邮箱已被其他登录方式占用时，回调会返回冲突错误，避免 logout 后切换 provider 被静默登录到原账号。 |
| 2026-04-11 | 4.38 | **显式第三方账号绑定流程**：新增受保护的 OAuth 绑定发起接口与绑定状态查询；`MePage` 新增 Google/GitHub 绑定入口，`OAuthCallbackPage` 兼容绑定成功回调；第三方账号绑定改为用户显式操作，不再依赖隐式并号。 |
| 2026-04-11 | 4.39 | **显式第三方账号解绑流程**：新增受保护的 OAuth 解绑接口与 `canUnlink` 状态返回；`MePage` 新增 Google/GitHub 解绑按钮与禁用提示；当账号只剩最后一种登录方式时，前后端都会阻止解绑，避免用户把自己锁在账号外。 |
| 2026-04-11 | 4.40 | **设密码后再解绑最后一个第三方登录**：新增受保护的 `POST /api/auth/set-password` 接口；`/api/auth/me` 与 OAuth 绑定状态返回 `hasPassword`；`MePage` 新增密码登录状态与设密码表单，引导用户先启用密码登录，再解绑最后一个 Google/GitHub 登录方式。 |
| 2026-04-11 | 4.41 | **已设密码用户修改密码流程**：新增受保护的 `POST /api/auth/change-password` 接口，要求提交当前密码后才允许修改；`MePage` 的账号安全卡新增修改密码表单；补充当前密码错误、未启用密码登录等错误码与中英文提示。 |
| 2026-04-11 | 4.42 | **改密后当前会话 token 轮换**：`User` 新增 `tokenVersion`，JWT 签发与校验链路改为携带并校验版本号；设密码或修改密码时会递增版本、返回新的 token，并让前端当前会话立即切换到新 token，旧 token 自动失效。 |
| 2026-04-11 | 4.43 | **退出所有设备显式入口**：新增受保护的 `POST /api/auth/logout-all` 接口，通过递增 `tokenVersion` 使所有现有 JWT 立即失效；`MePage` 新增“退出所有设备”危险操作入口，确认后会清除当前本地 token 并跳转回登录页。 |
| 2026-04-11 | 4.44 | **补充账号安全联调 Checklist**：在文档中新增专门的联调清单，聚焦“改密轮换 token”和“退出所有设备”两条安全链路，覆盖前置准备、操作步骤、成功判定、失败信号和结论模板。 |
| 2026-04-11 | 4.45 | **账号安全联调清单独立成文档**：新增 `server/ACCOUNT_SECURITY_CHECKLIST.md` 作为独立联调文档，并将 `PROJECT_STRUCTURE.md` 中的对应章节收敛为索引说明，减少重复维护。 |
| 2026-04-11 | 4.46 | **记录首次真实账号安全联调结果**：在 `server/ACCOUNT_SECURITY_CHECKLIST.md` 追加本地真实运行验证记录，确认改密换 token 与退出所有设备的失效语义成立，但同时暴露旧 token / 旧密码失败场景被错误包装成 `500 SERVER_ERROR` 而非 `401`。 |
| 2026-04-11 | 4.47 | **修复账号安全失败场景返回码并完成回归**：`auth.controller.js` 的本地登录失败改为抛结构化 `401 UNAUTHORIZED`；`middleware/auth.js` 不再把 stale token 等鉴权失败重新包装成普通 `Error`。第二轮真实联调已确认改密与退出所有设备相关失败场景统一返回 `401/UNAUTHORIZED`。 |
| 2026-04-11 | 4.48 | **补齐前端 401 清理与浏览器态回归**：`client/src/api.ts` 在带 token 的请求收到 `401` 时统一触发 token 清理；`client/src/authContext.tsx` 监听全局 auth-expired 事件并清空用户态、跳转登录页且保留 `next`；`middleware/auth.js` 的 `requireRole` 也改为结构化 `401/403` 错误。浏览器自动回归已确认本地 token 清理与跳转体验生效。 |
| 2026-04-11 | 4.49 | **修复服务端 GitHub Actions 部署路径**：`server/.github/workflows/deploy.yml` 及镜像目录中的同名 workflow 不再使用历史路径 `/var/www/ideahub/server`，改为直接执行当前生产脚本 `/var/www/ideahub-server/deploy.sh`，与 ECS 现网目录保持一致。 |
| 2026-04-12 | 4.50 | **新增黑名单真实联调脚本并记录结果**：新增 `server/scripts/runBlockingIntegration.js`，可复跑验证“先攻击后拉黑失败 / 被回帖后允许拉黑 / 双向资料与评论隐藏”；`server/ACCOUNT_SECURITY_CHECKLIST.md` 追加 2026-04-12 真实联调记录，沉淀本轮 block 规则验证结果。 |
| 2026-04-13 | 4.51 | **接入全站 Live2D 看板娘**：将 `live2d-widget-master/dist` 自托管到 `client/public/live2d-widget/`，新增 `client/src/components/SiteLive2D.tsx` 作为全站挂载器，并使用 `ideahub-waifu-tips.json` 替换默认 Hexo 风格提示语和选择器，完成 IdeaHub 全站看板娘接入。 |
| 2026-04-13 | 4.52 | **新增组件中心与 Live2D 用户级设置**：`User` 新增 `siteComponents.live2d` 配置；`/api/me/components` 与 `/api/me/components/live2d/upload` 支持保存组件开关、远程模型 URL 和本地 zip 模型包上传；前端新增 `ComponentsPage.tsx` 与 `Live2DSettingsPage.tsx`，并把 `SiteLive2D.tsx` 改为按当前用户配置决定是否加载及使用哪个模型。 |
| 2026-07-16 | 4.56 | **赏金虚拟点数与双边记账落地**：赏金从「只有 UI 文案」变成真实入账。新增 `PointsLedger.js`（只追加的记账分录，`user:null` = 悬赏托管账户）、`config/points.js`、`services/points.service.js`（点数变动的唯一入口）；`User` 新增 `points`（default 1000 = 注册赠送），`Bounty` 新增 `escrowPoints` / `refundedAt`，`BountySubmission` 新增 `awardedPoints`。发布悬赏先托管 `reward × slots`（扣款成功才建悬赏），审批从托管付给猎人，关闭/完成/删除退还剩余托管。新增 `GET /api/me/points`、`GET /api/me/points/ledger`；四条注册路径（password / OTP / google / github 新建用户支）接入幂等的注册赠送。**三条硬不变量**由 `tests/points.spec.js` 钉死：I1 除 signup 外每次变动成对写账且和为零、I2 一切扣减用条件原子更新（并发审批不超付）、I3 退款幂等（`refundedAt` 原子抢占）。★点数是【虚拟点数】，无现金价值、不可提现/兑换，不接任何真实支付。既有数据需跑一次 `npm run backfill:points`（幂等）。审批通过改为**终态**（不可再改回 rejected），随之取消了旧的「completed 可退回 open」行为。 |
| 2026-04-19 | 4.55 | **同步 Workshop 组件化与设置入口调整文档**：补充 `SettingsComponentsPanel.tsx`、`WorkshopSiteEditorAccessGate.tsx`、`SettingsPage.tsx`；更新结构树中的实际组件/页面数量；更新 `/settings`、`/components/*` 与 Workshop 编辑门禁路由；补充 `/workshop` 顶部组件设置区、`siteTemplateEditor` 门禁和个人主页入口调整说明。 |
| 2026-04-14 | 4.54 | **补齐 Tag Rank 访问门禁**：新增 `TagRankAccessGate.tsx` 统一包裹 `TagRankPage.tsx` 与 `LeaderboardDetailPage.tsx`；当用户未启用 `tagRank` 组件时，不再允许从 Profile、收藏或直接 URL 进入 Tag Rank 页面，而是先显示提示并允许直接跳转到 `TagRankSettingsPage.tsx`。 |
| 2026-04-14 | 4.53 | **将 Tag Rank 改造为组件并接入首页搜索切换**：`User.siteComponents` 新增 `tagRank.enabled`；组件中心新增 Tag Rank 条目与 `TagRankSettingsPage.tsx`；首页 `HomePage.tsx` 会在启用后显示 Tag Rank 搜索模式开关，并在切换后把原 Idea 搜索栏改为 Tag Rank 搜索入口，跳转到 `TagRankPage.tsx` 自动执行查询。 |

---

## ⚠️ AI开发提示

**每次对项目进行修改时，必须同步更新本文档：**

1. **新增页面/组件** → 更新"项目结构树"和"核心文件详解"
2. **修改路由** → 更新App.tsx的路由表
3. **添加翻译** → 更新国际化资源的模块结构和键数统计
4. **修改文件关联** → 更新对应文件的"关联文件"部分
5. **添加新功能** → 在对应页面的"功能"部分添加说明
6. **重构代码** → 更新相关文件的"关键逻辑"说明

**文档更新格式**:
- 在"更新记录"表格添加新行，注明日期、版本号、更新内容
- 保持文档简洁，避免冗余信息
- 确保所有关联关系准确无误

---

**📌 文档使用建议**:
- 开发前：查看对应文件的功能和关联关系
- 开发中：参考相似页面的实现模式
- 开发后：更新文档相关章节
- 代码审查：验证文档与代码一致性

---

## 所有页面必备功能

> ⚠️ **重要提示：** 创建任何新页面时，必须完整实现以下所有功能，确保功能一致性和用户体验统一。

---

### 🌍 1. 国际化支持（必需）

**所有页面和组件都必须支持中英双语。**

#### 实现步骤：

```typescript
// 1. 导入 useTranslation hook
import { useTranslation } from "react-i18next";

// 2. 在组件中声明
export default function YourPage() {
  const { t } = useTranslation();
  
  // 3. 使用 t() 函数替换所有硬编码文本
  return (
    <h1>{t('module.pageTitle')}</h1>
  );
}
```

#### 必须添加翻译资源：

**路径：** `client/src/locales/en.json` 和 `client/src/locales/zh.json`

```json
// en.json
{
  "yourModule": {
    "pageTitle": "Page Title",
    "description": "Description text",
    "buttonLabel": "Button",
    "successMessage": "Success!",
    "errorMessage": "Error occurred"
  }
}

// zh.json
{
  "yourModule": {
    "pageTitle": "页面标题",
    "description": "描述文本",
    "buttonLabel": "按钮",
    "successMessage": "成功！",
    "errorMessage": "发生错误"
  }
}
```

#### 需要翻译的内容清单：

- ✅ 页面标题（h1, h2, h3）
- ✅ 页面描述和说明文字
- ✅ 所有按钮标签
- ✅ 表单字段标签和占位符
- ✅ 提示消息（成功/错误/警告/信息）
- ✅ 空状态提示文字
- ✅ 加载状态文字（"Loading..."）
- ✅ 确认对话框文本
- ✅ 链接文本
- ✅ 工具提示（tooltip）文本

#### 变量插值：

```typescript
// 使用变量
t('module.welcomeMessage', { username: user.name })

// 翻译文件
"welcomeMessage": "Welcome, {{username}}!"  // en
"welcomeMessage": "欢迎，{{username}}！"     // zh
```

---

### 🔐 2. 认证和权限（根据页面需求）

#### 受保护的路由：

如果页面需要登录才能访问，必须使用 `ProtectedRoute` 包裹：

```typescript
// App.tsx
<Route
  path="/protected-page"
  element={
    <ProtectedRoute>
      <YourProtectedPage />
    </ProtectedRoute>
  }
/>
```

#### 角色权限检查：

```typescript
import { useAuth } from "../authContext";

export default function AdminPage() {
  const { user } = useAuth();
  
  // 检查用户角色
  if (user?.role !== "admin") {
    return <div>{t('auth.forbidden')}</div>;
  }
  
  return <div>Admin content</div>;
}
```

#### 未登录时的友好提示：

```typescript
// 使用统一的提示文本
{!user && (
  <div className="text-gray-400">
    {t('auth.unauthorized')}
  </div>
)}
```

---

### 🎨 3. UI样式统一（必需）

#### 必须使用统一的设计系统：

**容器：**
```typescript
<div className="max-w-3xl mx-auto p-4">
  {/* 页面内容 */}
</div>
```

**标题层级：**
```typescript
<h1 className="text-2xl font-bold text-white">{t('module.title')}</h1>
<h2 className="text-xl font-semibold text-white mt-6">{t('module.subtitle')}</h2>
<h3 className="text-lg font-semibold text-white mt-4">{t('module.section')}</h3>
```

**按钮样式：**
```typescript
// 主要按钮
<button className="rounded-xl bg-white text-black px-4 py-2 font-semibold">
  {t('common.save')}
</button>

// 次要按钮
<button className="rounded-xl border border-gray-700 px-4 py-2 text-gray-200 hover:bg-gray-950">
  {t('common.cancel')}
</button>

// 危险操作按钮
<button className="rounded-xl border border-red-800 px-3 py-1.5 text-red-200 hover:bg-red-950">
  {t('common.delete')}
</button>
```

**卡片样式：**
```typescript
<div className="rounded-2xl border border-gray-800 bg-gray-900 p-4">
  {/* 卡片内容 */}
</div>
```

**输入框样式：**
```typescript
<input
  className="rounded-xl bg-gray-950/50 border border-gray-800 px-3 py-2"
  placeholder={t('module.placeholder')}
/>
```

---

### 🚨 4. 错误处理（必需）

#### 统一的错误处理模式：

```typescript
import toast from "react-hot-toast";
import { humanizeError } from "../utils/humanizeError";

async function handleAction() {
  try {
    setLoading(true);
    await apiFetch('/api/endpoint', { method: 'POST', body: JSON.stringify(data) });
    toast.success(t('module.successMessage'));
  } catch (e: any) {
    toast.error(humanizeError(e));  // 自动国际化错误消息
  } finally {
    setLoading(false);
  }
}
```

#### 错误显示：

```typescript
// 页面级错误
{error && (
  <div className="text-red-400 mt-4">
    {t('common.error')}: {error}
  </div>
)}
```

---

### ⏳ 5. 加载状态（必需）

#### 页面加载状态：

```typescript
const [loading, setLoading] = useState(true);

// 显示加载状态
{loading && <p className="text-gray-400">{t('common.loading')}</p>}
```

#### 按钮加载状态：

```typescript
<button
  disabled={loading}
  className="... disabled:opacity-50"
>
  {loading ? t('common.loading') : t('module.buttonLabel')}
</button>
```

#### 带动画的加载状态：

```typescript
{loading ? (
  <>
    <svg className="animate-spin h-4 w-4" viewBox="0 0 24 24">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" strokeOpacity="0.2" />
      <path d="M22 12a10 10 0 00-10-10" stroke="currentColor" strokeWidth="4" />
    </svg>
    {t('common.loading')}
  </>
) : (
  t('module.action')
)}
```

---

### 📭 6. 空状态处理（必需）

#### 数据为空时的友好提示：

```typescript
{items.length === 0 && !loading && (
  <div className="text-center py-12 text-gray-500">
    {t('module.noItemsFound')}
  </div>
)}
```

#### 空状态的变体：

```typescript
// 未登录时的空状态
{!user && (
  <div className="text-gray-400">
    {t('auth.unauthorized')}
  </div>
)}

// 无权限时的空状态
{user && !hasPermission && (
  <div className="text-gray-400">
    {t('auth.forbidden')}
  </div>
)}

// 搜索无结果
{searchQuery && filteredItems.length === 0 && (
  <div className="text-gray-500">
    {t('module.noResultsFor', { query: searchQuery })}
  </div>
)}
```

---

### 🔗 7. 导航和链接（必需）

#### 使用 React Router 的 Link：

```typescript
import { Link } from "react-router-dom";

<Link
  to="/path"
  className="text-blue-400 hover:underline"
>
  {t('module.linkText')}
</Link>
```

#### 动态路由参数：

```typescript
<Link to={`/ideas/${idea._id}`}>
  {idea.title}
</Link>
```

#### 带状态的导航：

```typescript
import { useNavigate } from "react-router-dom";

const navigate = useNavigate();

function handleSuccess() {
  toast.success(t('module.success'));
  navigate('/target-path', { replace: true });
}
```

---

### 🔍 8. SEO和可访问性（建议）

#### 页面标题：

```typescript
import { useEffect } from "react";

useEffect(() => {
  document.title = `${t('module.pageTitle')} - IdeaHub`;
}, [t]);
```

#### 语义化HTML：

```typescript
// 使用正确的标签
<main>
  <article>
    <header>
      <h1>{title}</h1>
    </header>
    <section>{content}</section>
  </article>
</main>
```

#### ARIA标签：

```typescript
<button
  aria-label={t('module.buttonAriaLabel')}
  aria-busy={loading}
>
  {t('module.buttonLabel')}
</button>
```

---

### 📱 9. 响应式设计（必需）

#### 容器最大宽度：

```typescript
// 标准内容页
<div className="max-w-3xl mx-auto p-4">

// 宽内容页（如管理后台）
<div className="max-w-6xl mx-auto p-4">

// 列表页
<div className="max-w-4xl mx-auto p-4">
```

#### 响应式网格：

```typescript
<div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
  {items.map(item => <Card key={item.id} />)}
</div>
```

---

### 🧪 10. 开发检查清单

创建新页面时，必须确认以下所有项：

#### 功能完整性：
- [ ] ✅ 已添加 `useTranslation` hook
- [ ] ✅ 所有文本已使用 `t()` 函数
- [ ] ✅ 已添加英文翻译到 `en.json`
- [ ] ✅ 已添加中文翻译到 `zh.json`
- [ ] ✅ 翻译键名一致
- [ ] ✅ 变量插值正确使用

#### UI一致性：
- [ ] ✅ 使用统一的容器样式
- [ ] ✅ 使用统一的标题层级
- [ ] ✅ 使用统一的按钮样式
- [ ] ✅ 使用统一的卡片样式
- [ ] ✅ 使用统一的输入框样式

#### 用户体验：
- [ ] ✅ 实现加载状态
- [ ] ✅ 实现错误处理
- [ ] ✅ 实现空状态提示
- [ ] ✅ 实现成功提示
- [ ] ✅ 响应式设计

#### 安全和权限：
- [ ] ✅ 添加必要的认证检查
- [ ] ✅ 添加必要的权限验证
- [ ] ✅ 使用 `ProtectedRoute`（如需要）

#### 路由配置：
- [ ] ✅ 在 `App.tsx` 添加路由
- [ ] ✅ 更新导航栏（如需要）
- [ ] ✅ 添加导航翻译键（如需要）

#### 文档更新：
- [ ] ✅ 更新 `PROJECT_STRUCTURE.md` 的项目结构树
- [ ] ✅ 更新功能模块清单
- [ ] ✅ 更新国际化模块统计
- [ ] ✅ 更新路由表

---

### 📚 参考示例

以下页面完全遵循上述标准，可作为参考：

1. **LoginPage.tsx** - 表单处理、错误提示、加载状态
2. **HomePage.tsx** - 列表展示、空状态、分页
3. **IdeaDetailPage.tsx** - 详情展示、互动功能、权限控制
4. **MePage.tsx** - 多标签页、数据分组、空状态处理
5. **AdminUsersPage.tsx** - 管理界面、搜索过滤、确认对话框

---

## 开发指南

### 添加新功能时的检查清单

#### ✅ 前端页面开发
1. **创建页面组件** (`client/src/pages/`)
   - 导入 `useTranslation` from `react-i18next`
   - 在组件中声明 `const { t } = useTranslation()`
   - 所有硬编码文本替换为 `t('module.key')`

2. **添加翻译资源**
   - 在 `client/src/locales/en.json` 添加英文翻译
   - 在 `client/src/locales/zh.json` 添加中文翻译
   - 确保键名一致、结构对应

3. **添加路由**
   - 在 `client/src/App.tsx` 添加路由配置
   - 考虑是否需要 `ProtectedRoute` 保护

4. **更新导航**
   - 如需在导航栏显示，更新 `client/src/components/Navbar.tsx`
   - 添加对应的翻译键到 `nav` 模块

#### ✅ 后端API开发
1. **创建路由** (`server/src/routes/`)
   - 定义路由路径和HTTP方法
   - 应用认证/权限中间件
   - 应用验证中间件

2. **创建控制器** (`server/src/controllers/`)
   - 实现业务逻辑
   - 使用统一错误处理（AppError）
   - 返回标准JSON响应

3. **创建数据模型** (`server/src/models/`)
   - 定义Mongoose Schema
   - 添加必要的索引
   - 定义实例方法/静态方法

4. **添加验证模式** (`server/src/schemas/`)
   - 使用Joi定义请求体验证规则
   - 在路由中应用 `validate` 中间件

#### ✅ 国际化集成
**确保新功能完整支持双语:**

1. **识别需要翻译的文本**
   - 页面标题和描述
   - 按钮标签
   - 表单字段标签和占位符
   - 提示消息（成功/错误/警告）
   - 空状态提示
   - 加载状态文本

2. **选择合适的翻译模块**
   - 通用词汇 → `common`
   - 导航相关 → `nav`
   - 认证相关 → `auth`
   - 创意相关 → `idea`
   - 评论相关 → `comment`
   - AI评审 → `aiReview`
   - 管理后台 → `admin`
   - 排行榜 → `leaderboard`
   - 用户资料 → `profile`
   - （或创建新模块）

3. **添加插值变量**
   ```typescript
   // 当需要动态内容时
   t('module.key', { variable: value })
   
   // 翻译文件中
   "key": "Text with {{variable}}"
   ```

4. **测试双语切换**
   - 切换语言后检查所有文本
   - 确保没有遗漏的硬编码文本
   - 验证变量插值正确显示

#### ✅ 错误处理
1. **前端错误处理**
   ```typescript
   try {
     await apiFetch('/api/endpoint', options);
     toast.success(t('module.successMessage'));
   } catch (e: any) {
     toast.error(humanizeError(e));
   }
   ```

2. **后端错误处理**
   ```javascript
   // 使用统一错误类
   throw new AppError('ERROR_CODE', 'Message', 400, { details });
   
   // 错误码应在 errorCodes.js 中定义
   ```

---

### 功能完整性自查

当添加新功能时，参考本文档确保：

#### 📝 页面层级
- [ ] 所有新页面已添加到路由
- [ ] 所有页面已完成国际化
- [ ] 所有页面有对应的后端API支持
- [ ] 所有页面有适当的权限控制

#### 🗂️ 数据层级
- [ ] 数据模型已创建
- [ ] 数据库索引已添加
- [ ] API端点已实现
- [ ] 请求验证已配置

#### 🌍 国际化层级
- [ ] 翻译键已添加到 en.json
- [ ] 翻译键已添加到 zh.json
- [ ] 翻译键结构一致
- [ ] 变量插值正确使用

#### 🔐 安全层级
- [ ] 敏感操作有认证保护
- [ ] 权限检查已实施
- [ ] 输入验证已配置
- [ ] XSS防护已考虑

---
## 使用建议

1. **开发新功能前**：先阅读本文档对应模块，了解现有实现
2. **添加新页面时**：必须参考"所有页面必备功能"章节，确保完整实现所有必需功能（尤其是国际化）
3. **遇到问题时**：优先查看"核心文件详解"和"项目结构树"定位实现位置
4. **重构代码时**：更新本文档保持同步
5. **代码审查时**：使用"开发检查清单"验证功能完整性

---

**📌 提示:** 本文档应随项目演进持续更新。每次添加重大功能或重构时，请同步更新相关章节。
