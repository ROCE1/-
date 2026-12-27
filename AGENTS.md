# dsh-app — 三端应用骨架

同一个 `www/` 前端，产出三种东西：Windows 安装包（Electron）、安卓 APK（Capacitor）、PWA（浏览器直接装到主屏幕）。

## 目录

```
www/                  唯一的前端源（HTML/CSS/JS 模块，无构建步骤）
  index.html          五个页签 + 四个弹窗
  app.js              界面与交互（唯一控制器，改功能基本都在这）
  model.js            任务生命周期/倒计时/手动排序的纯逻辑（0.11.0 起没有重复规则）
  calendar.js         月历网格的纯逻辑
  stats.js            统计（忙碌区间合并与裁剪、占比）的纯逻辑
  store.js            IndexedDB（v2）读写与领域封装
  native.js           安卓原生插件封装（浏览器里全是空实现）
  themes.js           风格注册表（纸感 paper / 柔雾 soft）；样式表按 data-style + data-mode 出配色
  style.css           4 套令牌（:root[data-style][data-mode]）
  sw.js               0.1.x PWA service worker 的“墓碑”，只负责注销自己
electron/             桌面壳：main.js / preload.js / update.js
app.config.json       GitHub 仓库坐标（更新检查读它）
capacitor.config.json 安卓壳配置（appId 在这里改）
electron-builder.yml  Windows 打包配置
scripts/              一次性工具（图标、清单、版本）与测试
docs/                 产品规格（PLAN-tasks）与施工计划（PLAN-v1）
```

## 常用命令

| 目的 | 命令 |
|---|---|
| 桌面端开发运行 | `pnpm start` |
| 打 Windows 安装包 | `pnpm build:win` → `release/` |
| 生成安卓工程（只需一次） | `pnpm android:add` |
| 同步前端到安卓 | `pnpm android:sync` |
| 打 APK | `pnpm android:apk` → `android/app/build/outputs/apk/release/` |
| 本地起网页（PWA 调试） | `python -m http.server 8080 --directory www` |
| 纯逻辑测试 | `node scripts/test-model.mjs` |
| 界面冒烟测试 | `node scripts/smoke.mjs`（要 Edge/Chrome，且必须完整权限） |

## 环境（本机现状）

- Node 24 / pnpm 11：已就绪（pnpm 用 `node <runtime>/pnpm/bin/pnpm.cjs` 调用）
- JDK：`D:\dev\jdk17`（Temurin 17.0.20.1）与 `D:\dev\jdk21`（Temurin 21.0.12.1）。
  **安卓构建必须用 JDK 21**（Capacitor 8 的 Java 源级别是 21，用 17 会报“无效的源发行版：21”）
- Android SDK：`D:\dev\android-sdk`（cmdline-tools latest + platform-tools + build-tools;34.0.0 + platforms;android-34，licenses 已接受）
- Gradle 缓存：`GRADLE_USER_HOME=D:\dev\gradle-home`；wrapper 分发地址已改到腾讯镜像（services.gradle.org 在国内不稳）
- 构建前必须设：`JAVA_HOME=D:\dev\jdk21`、`ANDROID_HOME=D:\dev\android-sdk`、`GRADLE_USER_HOME=D:\dev\gradle-home`
- `android/local.properties` 里 `sdk.dir=D:/dev/android-sdk`
- Maven 走了阿里云镜像（`android/build.gradle` 里排在 google() 前面）
- 项目路径含中文，AGP 默认拒绝构建；`android/gradle.properties` 里开了 `android.overridePathCheck=true`。
  如果哪天 aapt2 阶段报乱码路径错误，就把工程整体挪到 `D:\dev\dsh-app` 再构建
- 安卓产物：`android/app/build/outputs/apk/debug/app-debug.apk`（当前 4.0 MB），
  复制到 `D:\DSH-App-dist\` 再传手机
- 版本号已打通：`android/app/build.gradle` 直接读根目录 `package.json` 的 `version`，
  `versionCode` 按 `major*10000+minor*100+patch` 推导（0.1.0 → 100）。改版本只改一处

## 血泪教训：产物不要放在工作区里运行

DSH 文件沙箱会给工作区文件打 **Low Mandatory Level** 完整性标签 + 沙箱 SID。在那种目录里双击 Electron 程序会出现：

- “仍要运行”提示，点完之后进程静默退出
- `debug.log` 里只有 `Invalid file descriptor to ICU data received`
- 主进程能启动但 GPU 子进程 `launch-failed`（systemErrorCode 5 = 拒绝访问）

**所以：源码在工作区，运行/分发产物必须在 D 盘。**

> 2026-11-04 起：**本机不再安装/验证桌面端**（用户只用手机），原来的
> `D:\桌面\工作软件\DSH App`、桌面与开始菜单快捷方式、`%APPDATA%\dsh-app`
> 以及残留的卸载注册表项都已清理。仓库仍保留 Electron 与打包配置，
> CI 每次发版照旧产出 exe，需要时直接下安装包即可，不用在本机跑。

## 发版流程（已跑通）

```bash
# 1. 改 package.json 的 version（三端同源：桌面 app.getVersion()、安卓 versionName/Code 都读它）
# 2. 桌面安装包（注意 TMP：NSIS 在沙箱默认临时目录里会报 "Unable to create temporary file"）
export TMP="C:\...\dsh-app\build\tmp"; export TEMP="$TMP"
export ELECTRON_BUILDER_CACHE="$PWD/.eb-cache"      # 已解压好的 nsis/winCodeSign
export ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/"
node node_modules/electron-builder/cli.js --win nsis --x64 --publish never
node scripts/make-latest-yml.mjs                     # 生成 release/latest.yml

# 3. 安卓
export JAVA_HOME="D:\dev\jdk21" ANDROID_HOME="D:\dev\android-sdk" GRADLE_USER_HOME="D:\dev\gradle-home"
cd android && cmd //c "gradlew.bat assembleDebug --no-daemon"

# 4. 复制到 D:\DSH-App-dist\ 再上传 GitHub Release
```

产物：`DSH App-<版本>-setup.exe`（118 MB）、`latest.yml`、`DSH-App-<版本>-debug.apk`（4 MB）。

## 推送代码（注意网络）

这台机器 **`github.com:443` 被阻断**，HTTPS 推送必然超时；但 **`ssh.github.com:443` 是通的**。所以仓库走 SSH：

```
origin  ssh://git@ssh.github.com:443/ROCE1/-.git
core.sshCommand  ssh -i D:/dev/.ssh/id_ed25519_dshapp -o IdentitiesOnly=yes -o UserKnownHostsFile=D:/dev/.ssh/known_hosts -o StrictHostKeyChecking=accept-new
```

- 密钥在 `D:\dev\.ssh\`，**不放 `~/.ssh`**：用户目录是中文（杜方舟），OpenSSH 处理该路径会编码错乱
- 公钥已加到 GitHub 账号（`dsh-app@windows`），推送无需密码
- 本仓库 git 身份是 `dsh-app <dsh-app@local>`（全局没设）
- **2026-11-04 踩到：`ssh.github.com`（20.205.243.160:443）会回 “Connection reset”。**
  GitHub 的其他入口仍然通，直接换 IP 推即可（密钥、known_hosts 都复用）：
  ```bash
  git push ssh://git@140.82.112.36:443/ROCE1/-.git main
  git push ssh://git@140.82.112.36:443/ROCE1/-.git vX.Y.Z
  # 备用：140.82.114.36；先验证再推：ssh -p 443 -T git@140.82.112.36
  ```

## 更新机制（重要）

- 读取：`https://github.com/<owner>/<repo>/releases/latest/download/latest.yml`
  客户端统一走**加速前缀**（`app.config.json` 的 `mirror`，默认 `https://gh-proxy.com/`），
  前缀失败才回落直连；不调用 api.github.com（本机阻断）。
- 发布：**推 tag 即发布**（见下节），不需要手工上传。

## CI 发布（已跑通）

```
改 package.json 的 version → git push + git tag vX.Y.Z + push tag
  → GitHub Actions（windows-latest）打包
  → gh release create 自动建 Release 并上传 exe / latest.yml / blockmap
  → 客户端「检查更新」看到新版本 → 「下载并安装」自动完成升级
```

排障要点（都踩过）：

- pnpm 11 的构建设置读 `pnpm-workspace.yaml` 的 `allowBuilds`，不读 package.json 的 `pnpm` 字段；
  未放行 electron 的安装脚本 → CI 上没有 `electron/dist` → 打包失败
- `artifactName` **不能带空格**：GitHub 会把空格换成点，清单里的文件名就对不上（0.1.2 的坑）
- `scripts/make-latest-yml.mjs` **不要硬编码安装包名**，按 `*-setup.exe` 去 `release/` 里找（0.1.3 的坑）
- 本机读不到 Actions 日志（api.github.com 阻断），所以失败时 job 会把 `install/electron/build/manifest/release.log`
  汇总成 `ci-failure.log` 推到 `ci-logs` 分支，用
  `https://gh-proxy.com/https://raw.githubusercontent.com/ROCE1/-/ci-logs/ci-failure.log` 读
- NSIS 默认 solid 压缩在 runner 上曾被杀，现用 `compression: store`（包 ~117 MB，稳定优先）

## 查 CI 状态（2026-12-27 起的网络环境）

本机实测（别再走「直连」）：

- `github.com` 443 超时、`raw.githubusercontent.com` reset → **直连不通**。
  系统里 `127.0.0.1:7890` 的代理地址还在，但 ProxyEnable=0、端口没监听（12/25 那次能连多半是代理开着）。
- `api.github.com` 通，匿名 60 次/小时 → 查 run 状态只能省着用。**实测 304 也照样扣额度**
  （文档说 conditional 不计，实测 remain 45→44），不要靠 ETag 省；而且 **jobs 接口 304 会把旧 body 给回来**
  （步骤已经变了还返回旧快照 → 会误报「没进展」）。`ci-status.mjs` 已经不带 If-None-Match，每次都拿新的。
  另外 `run.updated_at` 在 steps 变化时不一定更新 → 进度签名要把 job 的步骤状态算进去。
- `gh-proxy.com` 通但会缓存：拿 latest.yml **必须带 `?t=时间戳`**，否则会一直看到旧版本。
- `cdn.jsdelivr.net` 通：读 ci-logs 分支的 raw 文件（`…/gh/ROCE1/-@ci-logs/ci-failure.log`）。

```bash
node scripts/ci-status.mjs [tag]            # 状态 + latest.yml + Release 资产
node scripts/ci-status.mjs [tag] --wait     # 等到出包：latest.yml 每 20s 看一次（不花额度），
                                            # api 每 45s 才查一次；2 分钟没变化 → 打印当前步骤，退出码 2
```

- 退出码：0 成功；1 失败（会打印步骤明细 + ci-failure.log 末尾）；2 = 2 分钟无进展（按用户部署要马上汇报）；
  3 = 超时。
- 参考时长：推 tag 后正常 **4–7 分钟**（0.10.0 4m58s、0.10.1 6m22s；失败那次 4m03s）。
- 额度不够时（403）→ 只靠 latest.yml 判断版本是否到位，等 reset 再查 run。
- ~~ETag 缓存~~已去掉（见上：304 也扣额度、jobs 304 还会给旧 body）。

## 约定

- 版本号在 `package.json` 的 `version`，语义化：修 bug +1 末位，加功能 +1 中位。
- 每次发版：改版本 → 构建 → 更新 `CHANGELOG.md` → 传 Release。
- 前端不做复杂构建（没有 Vite/webpack）；真需要框架时再引入，并同步改 `webDir`。
- **图标（0.11.1 起）**：`scripts/make-icons.py` 从 `docs/design/icon/refs/whalegirl-05-chibi-blue-maid-orig.webp`
  的正面（三视图左图，BOX=(15,32,350,468)）抠白底生成全套 —— `www/icons/icon-{192,512}.png`（圆角）、
  `icon-maskable-512.png`（全出血安全区）、`build/icon.png|ico`、Android `mipmap-*/ic_launcher{,_round,_foreground}.png`
  和 `values/ic_launcher_background.xml`（#E4F2FF）。素材 CC BY-NC-SA 4.0，署意见 `docs/design/icon/README.md`。
  改完图标重跑它，并同步 `index.html` 的 `?v=`。
- `app.config.json` 里的 owner/repo 为空时，更新检查会明确返回“未配置”，不会假装成功。

## 前端结构与数据（0.5.0 起）

- **纯逻辑与界面分开**：`model.js` / `calendar.js` / `stats.js` 不碰 DOM、不碰存储，所以
  `scripts/test-model.mjs` 能直接用 node 跑；改这几块时先补测试再看界面。
- **IndexedDB `lyapp` v2**，stores：`tasks` `occurrences` `settings` `sessions` `journal` `cards` `phrases`。
  升级只补建缺的 store（`onupgradeneeded` 里判存在），老数据不动。
  **0.10.0 起健身模块整体移除**（`fitness.js` 已删）：老库里可能还留着 `fitness` 表，不再读写、不再导出。
- **完成状态只有一张表** `occurrences`，key = `${id}@${date}`，按天独立。
- **settings 是一行一个键** `{ key, value }`。背景图存在 `key='background'`，value = `{ blob, opacity, blur }`
  （图先缩到长边 ≤1600px 再存 blob，不要存原图）。
- **手动排序**：顺序存在 `task.order`（同一类型内 0..n-1，越小越靠前）；排过序的排在没排序的前面，
  都没排序时退回“截止时间升序 + 标题”。上下箭头调序时会把整组重新编号落库。
- **统计口径**：`sessions` 只记了「繁忙」区间（`kind='busy'`），所以空闲 = 已过去的时间 − 忙碌；
  未结束的会话按“到当前时刻”计，重叠区间合并。改统计前先看 `www/stats.js` 的测试。
- **提前提醒**：`model.leadMinutesFor(task, settings)` —— 任务上的 `leadMinutes` 优先，其次
  `settings.leadMinutes`（默认 15），都没有才兜底 15 分钟。
- **备份导入**：`store.exportAll()` 会把背景图 Blob 转成 dataURL（JSON 存不了 Blob），
  `importAll()` 再转回 Blob；导入只覆盖备份里存在的表，导入前必须让用户确认。
- **任务类型**：`urgent` / `side` / `daily` / `main` 现在只是分类（分区顺序：`model.TYPE_ORDER`）。
  **0.11.0 起没有「重复」「日期」「提前提醒」「强提醒」**：新建表单只剩 标题 / 类型 / 截止时间 / 备注，
  新任务的 `repeat` 固定写 `{kind:'once', date: 创建当天（或日历里选的那天）}`，model 只把它当**开始日**。
- **任务生命周期（0.11.0）**：`taskStart(task)` = 开始日（新数据 `repeat.date`；老数据 daily/weekly 用
  `createdAt` 那天、everyN 用 `anchor`）；从那天起每天都出现，不再「过期消失」；`isOverdue(task)` →
  `projectDay` 把「今天 && 未完成 && 已过 deadline」的放进 `groups.lingering`（**滞留区**，渲染在四个类型之后）。
  看别的日期不判滞留。**「重回当前任务」= 把 `deadline` 清成 null**（`store.saveTask`）→ 回原类型分区；
  滞留卡片上还有 编辑 / 删除 按钮。`DAY_ORDER`/`DAY_LABELS` 含 `lingering`（小组件清单末尾「滞留 …」）。
- **24 小时自动升级**：0.11.0 起所有类型通用（没有「常挂任务」例外了）：截止前 24 小时内且未完成的会被
  `projectDay` 投到紧急区（`model.escalatesToUrgent`）；已经过期的先被滞留区接走；看历史日期时不升级。
- **日历打点（0.11.0）**：不再用 `hasAnyTask` 投影打点（任务常驻后每天都有点），改成标「开始那天 + 截止那天」。
- **常驻通知只显示一条**：`model.nearestDeadline()` 在 紧急/支线/日常 里挑截止最近且未完成的那条，
  主线永远不上横幅。
- **外观（0.10.0 起）**：风格 `settings.style`（`paper` 纸感 | `soft` 柔雾，默认 paper）+ 独立开关
  `settings.darkMode`（默认 false）→ `themes.apply()` 设置 `root.dataset.style` /
  `root.dataset.mode`，配色全在 style.css 的 `:root[data-style="…"][data-mode="…"]` 里。
  `applyAppearance()` 另外写 `--fs` / `--task-weight` / `--type-*`。字号一律 `rem`（基准 15px）。
- **通知栏横幅开关（0.10.0 起）**：`settings.notificationBanner`（默认 true）→ `syncState` 带
  `bannerVisible` → 原生 `TaskNotificationsPlugin.syncState` 里 false 调 `TaskForegroundService.stop()`、
  true 调 `update()`；`ReminderStore.isBannerVisible` 让开机/升级广播也遵守它。小组件、闹钟不受影响。
- **升级后通知自动重挂（0.10.0 起）**：`BootReceiver` 也监听 `MY_PACKAGE_REPLACED`；
  `TaskForegroundService.update` 里 `startForegroundService` 失败时退回 `NotificationManager.notify`。
- **自定义提醒音乐**：前端把音频读成 base64 交给 `saveAlarmSound`，原生存到
  `filesDir/sounds/reminder.<ext>`；强提醒频道是静音的，声音由 `AlarmRingService` 用 MediaPlayer
  循环播放（没设置就用系统闹铃），所以换音乐不需要动通知频道。
- **通知频道 id 升到 `_v3`**：`Notifier.ensureChannels` 会先删掉 `ongoing/strong/soft` 和
  `*_v2` 这些历史频道，否则系统「通知类别」里会出现同名重复项。
- **通知与小组件同源，但内容不同**：两者都存 `ReminderStore`（SharedPreferences）。
  常驻通知的**标题就是那条任务**（锁屏空间有限，不再加「空闲 · 今日任务」前缀），正文放状态与进度；
  小组件另存 `widgetTitle` / `widgetBody`（`model.dayLines()`，今日完整清单，顺序同 App）。
  加新元素时先想清楚它该出现在哪一边，别再把两者绑成同一份文本。
- **通知栏的繁忙按钮**是原生先接的：`BusyToggleReceiver` 翻转状态并写一条 pending（含点击时刻），
  前端在启动 / 回前台 / 30 秒轮询时用 `consumeBusyToggle()` 取走，按那个时刻补写 `sessions`。
  注意：标题是任务、状态前缀在正文，所以按钮只改正文开头那两个字（见 `restate()`）。
- **改静态资源要同步改 `index.html` 里的 `?v=`**，否则 WebView 可能吃旧缓存。

## 安卓签名与更新（已跑通）

- **keystore**：`D:\dev\keystore\dsh-app.jks`，密码在同目录 `keystore.properties`（`android/keystore.properties` 被 gitignore，绝不入库）。
  **这份文件+密码丢了就永远无法覆盖升级**，务必另存一份。
- **GitHub Secrets**（已配置）：`ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`。
  没配这几个 secret 时 CI 只发桌面包，APK 步骤自动跳过（`HAS_KEYSTORE`）。
- **CI 里的坑**：`keystore.properties` 的 `storeFile` 必须是**正斜杠绝对路径**。
  写 `$PWD/android/release.jks`（反斜杠）会被 Gradle `file()` 按模块目录再拼一次，变成 `D:a--\android\release.jks` 然后报找不到。
- **客户端更新**：`www/app.js` 用 `CapacitorHttp`（原生请求，绕开 CORS）拉 `latest.yml`，拼出
  `.../releases/latest/download/DSH-App-<版本>-release.apk`，再 `window.open` 交给系统浏览器。
  Android 不允许应用静默安装 APK，用户要点一次“安装”，并授权“允许安装未知应用”。
- **版本显示**：安卓/网页端没有主进程，版本号由 `scripts/write-web-version.mjs` 写进 `www/app-version.json`；
  `build:win` / `android:sync` / `android:apk` 都会先跑它。
- 换仓库地址时，要同时改 `app.config.json`（桌面端读）和 `www/app.js` 顶部的 `SOURCE`（移动端读）。
