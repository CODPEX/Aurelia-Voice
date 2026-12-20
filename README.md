# AURELIA Voice

**家庭语音智能中枢 · 让小爱音箱接入 DeepSeek**

[![CI](https://github.com/CODPEX/Aurelia-Voice/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/CODPEX/Aurelia-Voice/actions/workflows/ci.yml)
[![Build & Publish Container](https://github.com/CODPEX/Aurelia-Voice/actions/workflows/release.yml/badge.svg?branch=main)](https://github.com/CODPEX/Aurelia-Voice/actions/workflows/release.yml)
[![License: GPL-3.0-only](https://img.shields.io/badge/License-GPL--3.0--only-2F6B4F.svg)](LICENSE)
[![GHCR](https://img.shields.io/badge/GHCR-ghcr.io%2Fcodpex%2Faurelia--voice-2F6B4F.svg)](https://github.com/CODPEX/Aurelia-Voice/pkgs/container/aurelia-voice)

> 熟悉的声音，更深的思考。由 **CODPEX** 开源并维护。

AURELIA Voice 为家里的小爱音箱接入 DeepSeek。无需刷机、拆机或改硬件：在 NAS 上用 Docker 运行一个常驻服务，在浏览器完成配置，然后像平时一样对小爱说话。回答以 SSE 流式生成、按句播报，第一句就绪即可开口。

![AURELIA Voice 控制台](docs/screenshots/dashboard.png)

> 截图由自动化浏览器测试生成，展示的是模拟对话数据，不代表对某个真实小米账号或音箱型号的实测结果。

## 目录

- [工作原理](#工作原理)
- [功能](#功能)
- [NAS 一键部署](#nas-一键部署)
- [配置说明](#配置说明)
- [数据、隐私与安全](#数据隐私与安全)
- [日常运维与升级](#日常运维与升级)
- [常见问题](#常见问题)
- [持续集成与自动构建](#持续集成与自动构建)
- [本地开发与验证](#本地开发与验证)
- [作者与许可](#作者与许可)

## 工作原理

这是一个 **小米云对话旁听 + 压制原生应答 + DeepSeek 生成 + 小爱 TTS 播报** 的方案，不刷机，也不替换小爱的原生语音助手。

1. 你照常说「小爱同学，请……」。小爱仍会先按原生流程理解和回应。
2. NAS 上的服务登录小米账号，约每 0.65 秒读取一次该音箱新的云端对话记录。
3. 新指令包含唤醒词（默认是 `请` 或 `你`）时，服务立即开始向音箱发送停止播放指令，并约每 350 毫秒重复一次，以打断小爱正在生成或播出的原生回答；与此同时把文字交给 DeepSeek，并带上本次运行期间最近几轮成功的对话。
4. 服务以 SSE 流式接收 DeepSeek 的回答：模型还没写完时，第一句完整的话就会先交给小爱播报，后续句子边生成边接着播，不用等整段回答生成完。原生应答的压制会在首段播报前收尾；如果音箱暂时没有接受播报，会短间隔重试一次。句子间通过音箱的播放状态衔接，且继续轮询新指令，播报期间也能响应新的提问。

因此有几点需要提前知道：

- **原生应答压制是尽力而为，不是硬件级静音。** 音箱在开始回应、NAS 读到云端记录并发出停止指令之间，仍可能漏出原生回答的开头；不同型号对停止指令的响应也可能不同。正常情况下 DeepSeek 回答播报前，服务会停止发送停止指令。如果仍听到原生回答与 DeepSeek 同时或先后播放，请查看下方排错说明。
- **压制期间不要播放其他音频。** 等待 DeepSeek 时，停止指令会作用于音箱的播放器，可能打断同一台音箱上正在播放的音乐、电台或其他播报；提醒、闹钟等不经过本服务处理的指令也不受保护。
- **依赖互联网和两个云服务。** NAS 需要访问小米云与 DeepSeek。它不是纯局域网离线助手；本项目没有自有中转服务器，但小米云和 DeepSeek API 都是外部依赖。
- **并非所有型号都能用。** 设备需绑定在米家 App，且该型号要能通过开源 SDK 读取云端对话记录并接收文字转语音播报。能够「识别到设备」不等于一定能读写对话；具体以页面连接结果与日志为准。本项目一次只连接一台音箱。
- **小米侧使用非官方接口。** 本项目依赖固定版本 `@mi-gpt/miot@1.2.2`，小米日后调整接口或风控策略可能导致失效。请使用自己的个人账号并自行评估风险。

## 功能

- **AURELIA Control Desk**：React 19 + Material UI 控制台，桌面端固定侧栏，手机端抽屉导航；七个独立页面按「监控 / 接入配置 / 使用」分类。
- **状态一目了然**：运行总览汇总连接状态、运行指标、最近对话与接入清单；支持服务启停、重启和手动刷新。
- **清晰的接入流程**：小米账号密码或 `PassToken` 登录，自动发现并在多台小爱设备中选择一台；DeepSeek 连接测试，兼容自定义 Base URL 与模型名。
- **为语音而生的对话**：流式生成、首句提前播报、可调系统提示词、唤醒词、上下文轮数、播报长度；支持对话搜索筛选与运行日志过滤。
- **NAS 原生体验**：预构建的 amd64 / arm64 镜像一键启动；配置保存在 Docker 数据卷，容器重启后自动恢复服务。
- **安全默认值**：管理密码登录、登录失败限流、HttpOnly / SameSite 会话 Cookie、安全响应头、密钥掩码与日志脱敏。

## NAS 一键部署

### 准备

- 一台可运行 Docker 的 NAS（Linux），已安装 Docker Engine 和 Docker Compose v2，或独立的 `docker-compose` 命令。
- NAS 能访问互联网。默认部署优先拉取 GHCR 镜像；若组织尚未把 GHCR 包设为公开，脚本会自动下载 GitHub Releases 的官方多架构镜像包，**不必在 NAS 上安装 Node.js 或 npm**；仅在强制本地构建时需要访问 npm 与 Docker 基础镜像仓库。
- 一个已绑定小爱音箱的小米账号。需要纯数字的**小米 ID**（小米账号「个人信息」里查看，不是手机号或邮箱）。
- 一个 DeepSeek API Key，可在 [DeepSeek 开放平台](https://platform.deepseek.com/) 创建。调用会产生相应费用，以平台最新价格为准。

### 一键启动

下载源码包或直接 `git clone`，进入项目目录后运行部署脚本：

```sh
git clone --depth 1 https://github.com/CODPEX/Aurelia-Voice.git
cd Aurelia-Voice
sh scripts/deploy.sh
```

也可以从 GitHub Releases 下载源码压缩包，在 NAS 的文件管理器解压，再通过 SSH 进入解压后的目录运行同一脚本。项目已声明 shell、Dockerfile 与 Compose 使用 LF。

`scripts/deploy.sh` 会：

1. 检查 Docker 与 Compose；
2. 首次运行时生成仅当前用户可读的 `.env`，随机生成 24 位十六进制管理密码并打印到终端；
3. 优先从 GHCR 拉取预构建镜像；若 GHCR 尚不可匿名访问，则从 GitHub Releases 下载当前架构（`amd64` / `arm64`）的官方镜像包，经 `docker load` 导入并后台启动；两者都失败时才回退到 `docker compose up -d --build` 本地构建；
4. 输出控制台地址、查看状态和日志的命令。

**请立即保存终端打印的管理密码。** 它会写进 NAS 上的 `.env`，之后也可以在那里查看或修改。重复部署不会覆盖已有的 `.env`。

打开 `http://<NAS的局域网IP>:8787`，输入 `ADMIN_PASSWORD` 登录 **AURELIA Control Desk**：

1. **连接小米账号与音箱**：填纯数字小米 ID，选择账号密码或 PassToken，输入凭据后点「识别我的音箱」，从结果中选择实际要用的那一台并保存。
2. **接入 DeepSeek**：填 API Key，默认地址 `https://api.deepseek.com`、模型 `deepseek-chat`。点「测试 DeepSeek 连接」，成功后保存并启动服务。
3. **和小爱聊天**：等运行总览显示「正在监听小爱音箱」并显示你的音箱名，然后对小爱说出包含唤醒词的新指令，例如「小爱同学，请用三句话解释为什么天空是蓝色的」。稍等片刻查看最近对话与运行日志。

> 建议先使用较小众、明确的唤醒词（例如只保留 `深度求索`，然后说「小爱同学，深度求索，月亮为什么有阴晴圆缺」），确认链路正常后再调整。默认的 `请`、`你` 很宽泛，容易让普通指令也触发 DeepSeek。服务启动时只记录已有对话为基线，不会补答历史消息；必须是启动之后说的新指令。

每个版本标签的 GitHub Release 都附带可离线导入的镜像包。若想手动导入，而不是使用部署脚本：

```sh
# 按 NAS 架构选择 amd64 或 arm64，版本号与 Release 标签对应
curl -fL -o aurelia-voice-linux-amd64.tar.gz \
  https://github.com/CODPEX/Aurelia-Voice/releases/download/v2.0.0/aurelia-voice-linux-amd64.tar.gz
gzip -dc aurelia-voice-linux-amd64.tar.gz | docker load
```

如果组织管理员已将 GHCR 容器包设为 Public，也可以直接运行：

```sh
docker run -d --name aurelia-voice --restart unless-stopped \
  -p 8787:8787 -e TZ=Asia/Shanghai \
  -e ADMIN_PASSWORD='替换为你自己的强密码' \
  -v aurelia-voice-data:/app/data \
  ghcr.io/codpex/aurelia-voice:latest
```

生产环境建议把 `:latest` 换成固定版本标签（例如 `:2.0.0`）。如果 NAS 使用含特殊字符的密码，请使用 Compose 与 `.env`，避免 shell 转义问题。

### Synology / QNAP / fnOS 等图形界面

推荐优先用上面的 `sh scripts/deploy.sh`。若只能用 Container Manager 或 Compose 图形界面：

- 若 GHCR 包已公开，拉取 `ghcr.io/codpex/aurelia-voice:latest`；若是私有包，请使用一键脚本或下载 Releases 镜像包后 `docker load`。端口 `8787:8787`，数据卷挂载到 `/app/data`，并设置 `ADMIN_PASSWORD` 与 `TZ`；
- 或以项目目录创建 Compose 项目。必须在项目环境变量或同目录 `.env` 中提供非空 `ADMIN_PASSWORD`，否则 Compose 会主动拒绝启动。

### 从旧版升级

如果你曾部署旧品牌 1.x 版本，新版默认使用新的容器名 `aurelia-voice` 与数据卷 `aurelia-voice-data`，升级前请先备份旧数据卷。想沿用旧数据，可在 `.env` 中添加：

```dotenv
AURELIA_DATA_VOLUME=xiaomi-deepseek-data
```

然后用新版 Compose 启动，并停止 / 移除旧容器，避免两个服务同时争用 8787 端口。旧版数据卷中的配置是明文凭据文件，迁移后仍请按下方安全建议保护数据卷。

## 配置说明

### 部署环境变量（`.env`）

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `ADMIN_PASSWORD` | 脚本随机生成 | 控制台管理密码；Compose 要求非空。直接本地运行且留空会关闭登录，只应在完全可信的环境这样做。 |
| `PORT` | `8787` | 宿主机映射端口，也是浏览器访问端口；容器内固定 8787。端口被占用时修改后重新部署。 |
| `TZ` | `Asia/Shanghai` | 容器时区。 |
| `AURELIA_IMAGE` | `ghcr.io/codpex/aurelia-voice:latest` | 可选，自定义要拉取或构建的镜像名与版本标签。 |
| `AURELIA_DATA_VOLUME` | `aurelia-voice-data` | 可选，自定义 Docker 数据卷名。 |

`.env.example` 是不含真实密码的示例。手改 `.env` 后运行 `docker compose up -d --force-recreate` 让环境变量生效。

### 控制台设置

| 设置 | 范围 / 默认 | 说明 |
| --- | --- | --- |
| DeepSeek API Key | 必填 | 保存后只显示掩码，不回传完整值；留空表示保留旧值。 |
| API 地址 Base URL | `https://api.deepseek.com` | 支持 OpenAI 兼容格式的代理地址；不要带账号密码、查询参数或片段。 |
| 模型 | `deepseek-chat` | 建议用默认模型以控制延迟；也可填写兼容服务支持的模型名。 |
| 系统提示词 | 约 150 字默认内容 | 最多 6000 字符；要求回答适合语音朗读。 |
| 唤醒词 | `请,你` | 最多 20 个，每个最多 32 字，逗号分隔；不区分英文大小写，按**包含**判断。留空表示处理每条满足格式的新记录。 |
| 对话记忆轮数 | `6`，范围 0–20 | 仅在内存中保存本次运行期间成功播报的 DeepSeek 轮次；重启/停止会清空，不是长期记忆。 |
| 播报长度 | `500`，范围 80–2000 字符 | 流式播报累计到该长度即停止后续语音（不截断正在说的句子）；默认模型请求超时 90 秒，连接测试超时 40 秒。 |

凭据可留空以沿用已保存值；切换小米账号、登录方式或音箱时需重新输入相应凭据。修改配置会保存并重启后台监听。

## 数据、隐私与安全

**数据会去哪里**

- 小米账号密码或 PassToken 会由 NAS 交给小米 SDK，用于登录小米云并读取设备、对话记录。
- 你的指令文本（仅在命中唤醒词后）连同系统提示词和最近的 DeepSeek 对话历史，由 NAS 直接发到所配置的 DeepSeek（或你填写的兼容 API）地址。
- DeepSeek 的回答会发回小米云，由小爱播报。
- 本项目没有另外的云端中转；浏览器只与本机 NAS 上的控制台通信。

**在 NAS 上保存了什么**

- 敏感配置保存在 Docker 命名卷 `aurelia-voice-data` 的 `/app/data/config.json`，其中包括小米凭据、DeepSeek API Key，以及小米 SDK 的 `.mi.json` 登录缓存。文件权限设为仅运行用户可读写，**但不是应用层加密，卷或宿主目录可读的人能看到明文**。请限制 NAS 登录权限、保护数据卷和备份，不要分享日志或卷快照。
- 运行日志在数据卷的 `logs/service.log`，达到 2 MB 轮转；日志做密钥脱敏，但仍可能包含对话文本预览。控制台展示的内存状态包含最近最多 24 条对话条目，日志内存缓冲最多 500 条。
- `ADMIN_PASSWORD` 存在 `.env`。管理界面默认使用 HTTP；会话 Cookie 带 HttpOnly、SameSite=Strict，但默认未启用 Secure / HTTPS。

**部署建议**

- 只在可信的家庭局域网开放 8787；不要把端口直接映射到公网。确需远程访问时，在前面加带 HTTPS 的反向代理和访问控制，并妥善处理代理转发头。
- 优先用脚本生成的随机管理密码。登录失败限制为同一 IP 10 分钟内 8 次；会话有效期 7 天，进程重启后需重新登录。
- `PassToken` 与 DeepSeek API Key 都等同于秘密凭据。不要贴到公开 Issue、聊天、工单或截图里；怀疑泄露时立即在对应平台吊销并重新生成。
- `docker compose down` 保留数据卷；`docker compose down -v` 或 `docker volume rm aurelia-voice-data` 会永久删除配置和日志，请谨慎。

## 日常运维与升级

在项目目录执行：

```sh
docker compose ps
docker logs -f aurelia-voice
docker compose restart
sh scripts/deploy.sh             # 拉取最新预构建镜像并重建服务
sh scripts/deploy.sh build       # 强制在本机从源码构建
docker compose pull && docker compose up -d
```

容器使用 `restart: unless-stopped`；已保存配置时服务会在启动后自动连接小米与音箱。停止或重启整个容器不需要重新配置。更新镜像时保留 Docker 命名卷即可保留配置。

备份数据卷（先停止容器；备份文件含明文凭据，请妥善保管）：

```sh
docker compose stop
docker run --rm -v aurelia-voice-data:/data -v "$PWD":/backup alpine \
  tar czf /backup/aurelia-voice-backup.tgz -C /data .
docker compose start
```

## 常见问题

| 现象 | 排查方向 |
| --- | --- |
| 登录控制台提示密码错误 | 查看项目目录 `.env` 的 `ADMIN_PASSWORD`；若你改了 `.env`，需要 `docker compose up -d --force-recreate` 重建容器。确认浏览器访问的是 NAS 的 8787 端口。 |
| 小米登录失败或提示安全验证 | 确认是纯数字小米 ID 而不是手机号/邮箱，密码正确。小米可能要求验证码；改用 PassToken。仍失败时确认 NAS 可访问小米云、账号地区与设备状态正常。 |
| 找不到音箱或列表为空 | 确认小米账号已绑定音箱且米家 App 显示设备存在；先点「识别我的音箱」再选择。多台设备时确认选中的那一台在线。 |
| 能识别设备，但读取对话记录失败 | 可能网络波动，也可能是该型号/账号不开放云对话记录。观察日志是否自动恢复；持续失败通常表示这个型号不兼容，本项目的云旁听方式无法绕过。 |
| 服务运行中，但说话没有 DeepSeek 回答 | 确认是启动后的新指令且包含唤醒词，查看「最近对话」和「运行日志」。检查记录是否被过滤、音箱是否在线、小爱云是否出现新记录。先用更明确、较短的指令测试。 |
| 仍先听到小爱原生回答，或两个回答混在一起 | 服务会在命中唤醒词后反复发送停止指令，但这是尽力而为的压制，可能有短暂开头漏出，也取决于音箱型号对停止指令的响应。先看运行日志是否正常轮询与播报；可缩短系统提示词与回答长度、使用更明确的唤醒词，避免连续追问。若 DeepSeek 回答播报后才出现原生回答，可在固件允许的范围关闭小爱原生的连续对话。 |
| 回答重复、自言自语或普通家电指令也被接管 | 唤醒词过宽，尤其默认的 `请`、`你` 或留空。只保留小众触发词并重新保存；本项目不能识别声纹，也无法完全排除把小米云端其他播报记录当成新指令的可能。 |
| DeepSeek 测试失败 | 401 检查 Key；402 检查余额；404 检查 Base URL / 模型名；429 稍后重试；超时检查 NAS DNS、代理和出网。也可试 OpenAI 兼容代理，但其行为与可用模型由该服务决定。 |
| 回答延迟偏高 | 模型采用流式按句播报，首句不必等整段生成；可在「对话与播报」缩短回答长度与上下文轮数，使用 `deepseek-chat` 并减少长思考型提示词。延迟还包含小米云端记录轮询、DeepSeek 首令牌耗时、TTS 合成与音箱起播。 |
| 构建慢、拉取超时或重启循环 | 脚本会从 GHCR 或 GitHub Releases 获取预构建镜像；确认 NAS 可访问 `ghcr.io` 与 `github.com`。运行 `docker logs aurelia-voice` 查看报错。若回退到本地构建，需要能访问 Docker 基础镜像仓库与 npm；受限网络请配置代理或镜像。 |
| 修改 PORT 不生效 | 修改 `.env` 后重建容器，而不是只重启；确认宿主机防火墙放行新端口。 |

### 获取 PassToken（仅在账号密码登录被安全验证拦住时）

在电脑浏览器登录小米账号网页版，打开开发者工具 → Network，刷新并选中发往小米账号域的请求，在 Request Headers 的 Cookie 中找 `passToken` 的值，粘贴到控制台的 PassToken 输入框。不同浏览器界面可能不同。它等同于登录凭据，只应填给自己 NAS 上运行的本服务；不要在公开页面或第三方网站粘贴。

## 持续集成与自动构建

仓库内置两条 GitHub Actions 工作流，位于 [`.github/workflows`](.github/workflows)：

- **CI**（`ci.yml`）：在 push 到 `main`、Pull Request 与手动触发时，使用 Node.js 22 与 24 分别执行语法检查、TypeScript 类型检查、单元与集成测试、生产前端构建，并校验已提交的前端产物与源码一致；Node.js 22 任务额外运行真实 Chromium 浏览器冒烟测试。
- **Build & Publish Container**（`release.yml`）：先完成发布校验，再使用 Docker Buildx 构建 `linux/amd64` 与 `linux/arm64` 镜像并推送到 GitHub Container Registry。`main` 更新 `latest` 与 `sha-*`；推送 `v*.*.*` 标签会生成 `v2.0.0`、`2.0.0`、`2.0` 等版本标签。认证使用仓库内置的 `GITHUB_TOKEN`，无需在仓库里保存任何个人令牌。

镜像地址：`ghcr.io/codpex/aurelia-voice`。GitHub Actions 与 GHCR 均为云端资源，实际构建状态以仓库 Actions 页面与 Packages 页面为准。

## 本地开发与验证

需要 Node.js ≥ 20.9；生产镜像基于 Node.js 22。前端源码在 `web/src`，构建产物输出到 `public/`，运行镜像只携带构建后的静态资源。

```sh
npm ci --no-audit --no-fund
npm run build:web
npm run check
npm test
npm run smoke:ui
```

- `npm run build:web`：使用 Vite 构建 React + MUI 前端到 `public/`；修改 `web/src` 后需重新执行。
- `npm start`：直接在本机启动，默认 `http://127.0.0.1:8787`，数据在 `./data`。如需登录，先在环境变量设置非空 `ADMIN_PASSWORD`。
- `npm test`：Node 内置测试，覆盖鉴权、配置校验 / 密钥继承、对话游标与去重、DeepSeek 协议与错误、流式分句播报、小米适配、运行时启停与故障恢复、HTTP 接口、静态资源与安全、语音清理及发行元数据。默认无需真实小米账号或 DeepSeek Key。
- `npm run check`：检查所有 JavaScript 语法、解析 Compose 配置、校验 GPL / 工作流 / 打包元数据，并做 React / TypeScript 类型检查。
- `npm run smoke:ui`：启动真实本地后端，用本机 Chrome / Edge / Chromium 操作构建后的 MUI 控制台，并生成 `docs/screenshots/` 下的页面与视口截图。可设 `CHROME_PATH` 指定其他浏览器。为了不消耗真实账号和 API 额度，只有登录、会话、静态资源等走真实后端，小米设备、DeepSeek 与部分运行状态在浏览器网络层被模拟。

**当前验证状态（诚实说明）**

- 已通过：77 项后端 / 逻辑自动化测试（包含 SSE 分块解析、首句提前播报、边播报边轮询、播报失败重试与取消回归用例）、全部 JavaScript 文件语法检查、React / TypeScript 类型检查、Vite 生产构建，以及覆盖全部七个页面的 MUI 浏览器冒烟测试。
- 已部署实测：在 x86_64 飞牛 fnOS 上用 Docker Compose 运行，已用真实小米账号连接设备并完成 DeepSeek API 测试及真实对话记录回复。原生应答压制依赖音箱的停止播放接口，自动测试覆盖了调用时序，不能代替所有实体型号的听感验收。
- 流式链路实测（2026-12-20，NAS 容器内直连真实 DeepSeek API）：对同一提问的两次请求，首个增量分别为 133 / 768 ms，第一句完整文本约 301 / 1008 ms，整段生成完成 549 / 1265 ms。该数据验证的是 NAS 到模型的网络与解析延迟，不包含小米云记录轮询、TTS 合成和音箱实际起播时间；最终听感以设备与网络为准。
- 多架构镜像由 GitHub Actions 在云端构建；本地开发机为 Windows x86_64，没有在实体 ARM NAS 上做硬件验收。

## 项目结构

```text
.github/workflows/      CI 与多架构镜像发布工作流
web/src/                React 19 + Material UI 控制台源码
web/vite.config.js      Vite 构建配置
public/                 构建后的前端静态资源
src/server.js           HTTP 服务入口
src/app.js              静态资源与 JSON API
src/auth.js             管理密码、会话、登录限流
src/runtime.js          配置测试、设备识别、串行启停控制
src/worker.js           小米云轮询、DeepSeek 调用、播报与状态
src/reply-stream.js     DeepSeek 流式分句、首段提前播报与按顺序续播
src/native-reply.js     等待 DeepSeek 时持续压制小爱原生应答
src/xiaomi.js           小米 SDK 适配
src/deepseek.js         DeepSeek Chat Completions 客户端
src/conversation.js     新记录游标、去重与可处理记录筛选
src/voice.js            唤醒词、历史上下文、Markdown 清理与截断
src/config.js           配置默认值、校验、密钥掩码
src/store.js            数据卷持久化
src/logger.js           脱敏、内存与文件日志
src/redact.js           密钥脱敏
scripts/deploy.sh       NAS 一键部署（拉取 GHCR，失败自动回退本地构建）
scripts/browser-smoke.mjs  真实浏览器冒烟测试
test/                   自动化测试
Dockerfile              多阶段生产镜像（Node.js 22）
docker-compose.yml      NAS 部署编排
LICENSE                 GNU General Public License v3.0
```

## 作者与许可

**AURELIA Voice** 由 **CODPEX** 设计与维护，以 [GNU General Public License v3.0](LICENSE)（`GPL-3.0-only`）开源发布。

你可以在 GPLv3 条款下自由使用、研究、修改和再分发本项目；分发修改版本时须遵守相应的源码提供与相同许可要求。本项目按「现状」提供，不附带任何担保。第三方依赖、字体与运行时组件仍分别适用其自身许可证；「小米」「小爱」「DeepSeek」等名称与商标归各自权利人所有。

本项目不是小米或 DeepSeek 官方产品。使用时请遵守所使用平台的服务条款，并自行评估非官方设备接口、账号风控与 API 费用。

---

Copyright © 2026 [CODPEX](https://github.com/CODPEX). Released under GPL-3.0-only.
