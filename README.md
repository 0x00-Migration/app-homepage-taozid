# Homepage for Dopame OS

[Homepage](https://github.com/gethomepage/homepage)（gethomepage/homepage，约 34k stars 的自托管仪表盘）迁移到 Dopame OS 的版本。

- 原项目：https://github.com/gethomepage/homepage
- 版本：v2.9.1
- 许可证：GPL-3.0（见 LICENSE，与原项目一致）
- AI 工具：本迁移由 Claude Code 完成

## 安装

干净 Dopame OS 上安装本应用：

1. 把本仓库 clone 到任意目录（或直接使用构建产物 `.acde/` 包）。
2. 在仓库目录运行 `acdev install`（或通过 Dopame OS 应用安装入口安装构建好的包）。
3. 打开应用「Homepage」，首次启动会自动生成默认配置（services.yaml / widgets.yaml / settings.yaml 等），无需手动建文件、无需敲命令。

## 与原项目的差异（迁移补丁清单）

上游源码整体保留在本仓库（`src/` 为上游源码 + 以下补丁），补丁只做迁移必需的改动，不顺手重构上游业务代码：

| # | 文件 | 改动 | 原因 |
| --- | --- | --- | --- |
| 1 | `next.config.js` | `compress: false`；`outputFileTracingIncludes` 增加 `src/skeleton/**`、`public/locales/**`、`react-dom/server.bun.js`、`jose/dist/browser/**` | Dopame OS 后端走 AF_UNIX 套接字，Bun 1.4.5 下分块 gzip 偶发 `PayloadError::Incomplete`；Bun 解析依赖的条件与 Node 文件追踪不同，缺文件会在运行时报错 |
| 2 | `src/utils/auth.js` | Host 白名单加入 `acde.local`（及 dev 会话的裸 `localhost` / `127.0.0.1`） | 应用页面来源是 `http://acde.local`，不加会被 HOST 校验拒绝 |
| 3 | `src/utils/config/config.js` | 配置目录优先 `HOMEPAGE_CONFIG_DIR`，再 `$ACDE_APP_DATA/config`；骨架文件按运行位置解析 | Dopame OS 只有 `$ACDE_APP_DATA` 可写；standalone server 会 chdir 到自身目录，配置必须落到数据目录，重启不丢 |
| 4 | `src/utils/proxy/http.js` | 零依赖 HTTP CONNECT 隧道：出站小组件请求经系统代理（默认 `http://127.0.0.1:3128`），`ECONNREFUSED` 时自动改走 IPv4 | Dopame OS 沙箱出站流量必须走 HTTP 代理；`node:http` / `follow-redirects` 不会读代理环境变量 |
| 5 | `src/pages/api/widgets/resources.js` | 重写：`systeminformation`（子进程轮询 ps/df/lsof）改为 `os.cpus()` 差值、`/proc/meminfo`、缓存 5s 的 `fs.statfsSync()`、`/proc/net/dev`、`os.uptime()` | 沙箱内没有那些子进程可调；Node/Bun 内建接口在沙箱内可用 |
| 6 | `src/widgets/calendar/component.jsx` | 日历小组件集成（ical/radarr/sonarr/lidarr/readarr）动态导入改静态映射 | 动态模板导入在 standalone 服务端打包下不可靠 |
| 7 | `package.json` | 移除可选依赖 `osx-temperature-sensor`（V8 NAN 原生插件） | Dopame OS 后端跑在 Bun 上，不能加载 V8 NAN 插件；温度传感器在 Dopame 沙箱内也无意义 |
| 8 | `package.json` | 移除 `preinstall: npx only-allow pnpm` | 原项目强制 pnpm 安装；Dopame 工具链与 CI 用 bun 安装（仓库锁文件为 bun.lock），不解除会直接装不上 |
| 9 | `patches/cpu-features/` + `package.json` overrides | 用纯 JS 空实现覆盖 `cpu-features`（dockerode > docker-modem > ssh2 的可选 V8 NAN 插件） | `acdev check --platform linux` 拒绝加载不了的原生插件；ssh2 把「拿不到 CPU 特性」当作无此功能，空实现不影响行为 |

`pnpm-workspace.yaml`（上游自带）已将 `cpu-features`、`ssh2` 等原生构建脚本关闭，无需额外处理。

## 随包服务与通信方式

- 无外部服务依赖。前端页面与后端（Next.js standalone server）打包在同一应用内：页面由后端渲染（entry `/app/homepage/`），页面与后端通过同源 `fetch('/api/…')` 通信。
- 后端 `listen()` 由 Dopame OS 运行时改写为 AF_UNIX 套接字（`$ACDE_APP_SOCKETS/3000.sock`），不占 TCP 端口。
- 用户配置读写都在 `$ACDE_APP_DATA/config/`，卸载前重启不丢。

## 核心功能验证步骤（验收清单）

以下验证均在干净配置（首次启动自动生成的默认配置）上进行：

1. **服务分组与卡片**：默认 `services.yaml` 有 My First/Second/Third Group 三个分组，各含一张服务卡片；主页面直接可见。
2. **书签**：默认 `bookmarks.yaml` 有 Developer / Social / Entertainment 三组书签（Github、Reddit、YouTube），主页面可见，点击即走系统默认方式打开外链。
3. **搜索联想**：搜索框输入关键字（如 `weat`）出现联想下拉（默认 provider DuckDuckGo）。注意：默认配置未开联想时，把 `widgets.yaml` 中 search 加 `showSearchSuggestions: true`（默认生成的配置已带）。联想请求由后端代理转发（`/api/search/searchSuggestion`）。
4. **siteMonitor 响应时间**：在 `services.yaml` 里给服务加 `siteMonitor: https://example.com/`，卡片右上角出现响应时间徽标（如 `514 MS`），悬停可读 `HTTP status 200 (514 ms)`。
5. **resources 资源信息**：默认 `widgets.yaml` 已启用 resources（cpu/memory/disk），页面顶部显示 CPU 占用、内存可用、磁盘可用，数值约 1.5s 刷新一次。

验证证据（命令 + 退出码 + 截图）存于本仓库外的工作区 `docs/对话记录/2026-12-10.md`。

## 已知问题

- 图标 CDN 在受限网络下可能加载失败： mdi 图标默认从 `cdn.jsdelivr.net` 拉取，外网被限时会截断（payload EOF），图标显示不出来、降级为纯文字，功能不受影响；可把 `services.yaml`/`bookmarks.yaml` 的 icon 换成本地路径或应用内 svg。
- CPU 温度（cputemp）不可用：Dopame 沙箱内拿不到温度传感器，`type=cputemp` 返回 404（上游功能，迁移后明确不支持）。
- kubernetes/docker/proxmox 等需要外部环境的小组件未验证：沙箱内没有对应集群或 socket，属预期不可用。
- 中文界面：界面语言切换可用（客户端 i18next），Next 路由层上游 v2.9.1 本身只注册了 `en`，与原项目行为一致。

## 构建与开发

```sh
pnpm install          # pnpm 9（lockfile v9）
acdev check           # 配置与入口检查
acdev build           # 构建 .acde/ 包
acdev dev             # 本地运行
```
