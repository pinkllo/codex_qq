# Codex QQ

让你通过 QQ 或手机网页和本机 Codex CLI 对话。

```text
QQ -> NapCat -> codex_qq -> Codex CLI
手机浏览器 -> 临时公网链接 -> codex_qq -> Codex CLI
```

## 小白启动

```bash
cd /root/codex_qq
./start_all.sh
```

第一次启动后按提示扫码登录 QQ。端口、OneBot 地址、Codex 参数、Web 面板端口都已经内置默认值，不需要手动配置。

查看状态：

```bash
./status.sh
```

停止：

```bash
./stop_all.sh
```

## 只需要关心的配置

`.env` 默认很短：

```env
NAPCAT_QQ_ID=
CODEX_WORKDIR=/root
WORKSPACE_ROOTS=/root
```

- `NAPCAT_QQ_ID`：可选。填机器人 QQ 号会优先打开这个账号的登录流程；不填也能扫码登录。
- `CODEX_WORKDIR`：可选。Codex 默认工作目录。
- `WORKSPACE_ROOTS`：可选。Web 面板里能查看的代码目录。

## 默认内置项

这些不需要写进 `.env`：

```env
ONEBOT_WS_URL=ws://127.0.0.1:3001
PORT=8313
PANEL_PORT=8314
CODEX_COMMAND=codex
CODEX_ARGS=exec --skip-git-repo-check --sandbox workspace-write
```

NapCat 也由项目管理：

```env
NAPCAT_AUTO_INSTALL=true
NAPCAT_ROOT=/root/Napcat
NAPCAT_PORT=3001
```

本机没有 NapCat 时，`./start_all.sh` 会自动调用 NapCat 官方 Linux installer。已有 NapCat 时，会自动复用 `/root/Napcat/opt/QQ/qq` 或 `/opt/QQ/qq`。

## 使用方式

- QQ 私聊机器人：直接发消息。
- QQ 群聊机器人：默认需要 `@机器人`、回复机器人，或包含关键词。
- 手机网页：在 QQ 里发送 `/codex`，机器人会返回 Cloudflare 临时链接。
- 新开 QQ 普通聊天：发送 `/new`。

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

Web 面板支持：

- 手机端对话
- 文件和图片上传
- Markdown 渲染
- 流式输出
- 历史 Codex session
- 工作区文件查看
- 当前修改 diff
- `/` 命令抽屉
- `/model` 模型选择

附件处理：

- 图片会保存到本地，并通过 Codex CLI 的 `--image` 传入。
- 普通文件会保存到本地，文件路径会写入本轮提示词，Codex 可读取分析。
- QQ 图片/文件和 Web 面板上传走同一套保存逻辑。

## 必要前提

只需要确认本机已经能运行 Codex CLI：

```bash
codex --version
```

如果没有 Codex CLI：

```bash
npm install -g @openai/codex@latest
```

服务不会模拟成功。Codex、NapCat、QQ 登录、Cloudflare 或权限出错时，会直接显示错误或写入日志。
