# IdeaHub Server

IdeaHub 的 Node.js 后端仓库，使用 Express 5、MongoDB/Mongoose 与 Redis。App 与官网分别位于独立仓库，通过 HTTP API 契约接入；本仓不包含 React 前端。

## 技术与运行环境

- Node.js `>=20.18.1`（见 `package.json`）
- Express 5、MongoDB/Mongoose、Redis
- 邮件：Resend；AI 视频与图像服务：Ark / MiniMax 等
- 线上：阿里云 ECS，pm2 cluster + nginx；Node 仅监听 `127.0.0.1`

## 本地开发

```powershell
npm ci
Copy-Item .env.example .env
npm run dev
```

按需在本地 `.env` 配置 MongoDB、JWT、OTP 等开发值；不要复制或提交生产密钥。常用验证命令：

```powershell
npm test
npm run check:config
```

## 仓库结构

```text
src/routes/       HTTP 路由与请求校验
src/services/     业务流程与外部服务集成
src/models/       Mongoose 数据模型
src/config/       规则常量与运行配置
src/middleware/   认证、游客闸、限流与错误处理
tests/            Jest 测试
docs/             API 契约、上手和运维文档
```

## 发布纪律

`main` 上的 push 会触发 GitHub Actions 部署到生产。不要直接 push `main`：在分支上验证后走 PR；合并前通过 `npm test` 与 `npm run check:config`。生产部署只走 `deploy.sh`，不要手工覆盖线上文件或修改生产 `.env`。

## 先读这些

- [`AGENTS.md`](AGENTS.md)：工程铁律与生产安全边界
- [`CLAUDE.md`](CLAUDE.md)：本仓技术约定和常见故障
- [`docs/ONBOARDING.md`](docs/ONBOARDING.md)：安装、配置与运行
- [`docs/api-contract.md`](docs/api-contract.md)：App / 官网共享 API 契约
- [`PROJECT_STRUCTURE.md`](PROJECT_STRUCTURE.md)：目录职责与实现关系
- [`SECURITY_HARDENING.md`](SECURITY_HARDENING.md)：安全加固状态
