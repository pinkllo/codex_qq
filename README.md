# Codex QQ

通过 QQ 或手机网页调用本机 Codex CLI。它把 QQ 登录运行时、NapCat OneBot、Web 面板和 Codex 串在一个项目目录里，让你可以在聊天窗口里完成代码查看、修改、审查和调试。

```text
QQ -> NapCat OneBot -> codex_qq -> Codex CLI
手机浏览器 -> Cloudflare 临时链接 -> codex_qq -> Codex CLI
```

## 快速启动

```bash
cd /root/codex_qq
./start_all.sh
```

首次启动按提示扫码登录 QQ。项目会自动把 NapCat 管理在 `data/napcat/`，并启动 OneBot、Web 面板和 Cloudflare 临时链接。

常用运维命令：

```bash
./status.sh
./stop_all.sh
npm test
```

默认本地地址：

- 健康检查：`http://127.0.0.1:8313/health`
- Web 面板：`http://127.0.0.1:8314/`
- OneBot WebSocket：`ws://127.0.0.1:3001`

## 使用方式

QQ 私聊机器人时，直接发送需求即可。群聊中默认需要 `@机器人`、回复机器人消息，或命中配置的关键词。

常用 QQ 命令：

```text
/help
/codex
/new
/reset
/sessions
/use 1
/codexsessions
/resume 1
```

- `/codex`：返回手机可打开的 Web 面板链接。
- `/new`：新建并切换 QQ 对话。
- `/sessions`、`/use`：查看和切换本地 QQ 对话。
- `/codexsessions`、`/resume`：接入 Codex CLI 历史 session。

## Web 面板

Web 面板适合在手机上使用，也可以在桌面浏览器打开。当前界面包含：

- 对话：流式输出、Markdown 渲染、文件和图片上传、`/` 命令抽屉、`/model` 模型选择。
- 对话控制：运行中可以停止当前 Codex 任务。
- 工作区：浏览 `WORKSPACE_ROOTS` 内的文件、查看代码、查看当前 Git 修改 diff，并可直接让 Codex 解释文件或审查 diff。
- 历史：搜索和切换 Codex 历史 session。
- 状态：查看工作目录、端口、运行中任务数和最近服务日志。

附件处理规则：

- 图片会保存到本地，发送前可预览和移除，并通过 Codex CLI 的 `--image` 参数传入。
- 普通文件会保存到本地，文件路径会写入本轮提示词，供 Codex 读取分析。
- QQ 附件和 Web 面板上传共用同一套本地保存逻辑。

## 配置

正常情况下只需要关心 `.env` 里的少量配置：

```env
NAPCAT_QQ_ID=
CODEX_WORKDIR=/root
WORKSPACE_ROOTS=/root
UPLOAD_DIR=./data/uploads
UPLOAD_MAX_BYTES=20971520
```

- `NAPCAT_QQ_ID`：可选。填机器人 QQ 号会优先进入该账号登录流程。
- `CODEX_WORKDIR`：Codex CLI 的默认工作目录。
- `WORKSPACE_ROOTS`：Web 面板允许查看的工作区，多个目录用逗号分隔。
- `UPLOAD_DIR`：附件保存目录。
- `UPLOAD_MAX_BYTES`：单个附件大小上限，默认 20 MB。

这些值已有内置默认值，通常不用写进 `.env`：

```env
ONEBOT_WS_URL=ws://127.0.0.1:3001
PORT=8313
PANEL_PORT=8314
CODEX_COMMAND=codex
CODEX_ARGS=exec --skip-git-repo-check --sandbox workspace-write
NAPCAT_AUTO_INSTALL=true
NAPCAT_ROOT=./data/napcat
NAPCAT_PORT=3001
```

NapCat 运行时文件体积较大，默认放在已忽略的 `data/napcat/`，不会提交到 Git。旧版本使用过的 `/root/Napcat` 和 `/root/.config/QQ` 会在启动时自动迁移到项目目录。

## 前提

本机需要能运行 Codex CLI：

```bash
codex --version
```

如果未安装：

```bash
npm install -g @openai/codex@latest
```

还需要允许项目启动 NapCat、监听本地端口，并在需要手机访问时启动 `cloudflared` 临时隧道。

## 排障

查看整体状态：

```bash
./status.sh
```

查看服务日志：

```bash
tail -f logs/codex_qq.log
```

常见情况：

- QQ 未登录：查看 `status.sh` 输出的二维码路径，默认在 `data/napcat/` 内，扫码登录 NapCat。
- 面板打不开：确认 `8314` 端口状态，或重新执行 `./start_all.sh`。
- Codex 无响应：先运行 `codex --version`，再查看 `logs/codex_qq.log` 中的真实错误。
- Cloudflare 链接失效：重新发送 `/codex` 或重启服务生成新的临时链接。

服务不会模拟成功。Codex、NapCat、QQ 登录、Cloudflare 或权限出错时，会直接返回错误或写入日志。
