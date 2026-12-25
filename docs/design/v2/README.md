# v2 更新计划（0.10.0 · 已完成）

> 状态：**已完成，随 0.10.0 发布**（2026-12-25）。最终方案：保留 纸感 A / 柔雾 B 两套风格 +
> 「设置 → 外观」里的深色模式开关。样例图在 `docs/design/v2/`，
> 真实 App 截图：`app-today-*.png`、`app-settings-*.png`。

## 范围总览

| # | 内容 | 类型 |
|---|---|---|
| 1 | 去掉健身模块 | 删除（设计冗余） |
| 2 | 通知栏横幅（常驻通知）加软件内开关 | 新功能 |
| 3 | 整体视觉风格重塑 | 设计，先看样例再定 |

---

## 一、去掉健身模块

**为什么**：健身是独立页签 + 力量/有氧轮换 + 独立数据表，用户实际不用，和「日常」任务也重复了。

**删什么**

- `www/fitness.js` 整个文件
- `www/index.html`：底部「健身」页签、健身编辑弹窗（`#fitness-dialog`）
- `www/app.js`：
  - `renderFitness` / `fitnessRow` / `setFitnessKind`
  - `fillFitnessForm` / `readFitnessForm` / `openFitnessEditor` / `syncFitnessFields`
  - 设置页的「健身」卡片（轮换基准、健身提醒 3 个时间点）
  - 通知里健身相关的 `schedule`（`健身时间 · 力量日` 那几条）
- `www/model.js`：`projectDay` 里的 `fitness` 分组
- `www/store.js`：`listFitnessItems` / `saveFitnessItem` / `deleteFitnessItem` / `migrateFitnessTasks`；
  `DEFAULT_SETTINGS` 里的 `fitnessAnchor` / `fitnessOverride` / `fitnessReminders`
- `scripts/test-model.mjs`：所有健身相关用例；`scripts/smoke.mjs`：健身页断言，改为断言 5 个页签

**数据怎么处理**

- IndexedDB 里已经存在的 `fitness` 表**不删**（老备份导入不会坏），只是不再读写、不再导出。
- 原来 `fitness` 表里的条目不再显示，也不参与统计。

**验收**

- 底部页签：今日 / 日历 / 记录 / 统计 / 设置（5 个）
- 设置页里没有任何「健身」字样
- 今日页、通知、小组件里都不出现健身内容
- 其余功能（任务/日常/日历/记录/统计/外观/提醒）不受影响

---

## 二、通知栏横幅开关

**需求**：消息栏那条常驻横幅要能在 App 里开或关。

- 位置：设置 → 通知与提醒 → 新增一个开关「显示通知栏横幅（常驻通知）」，默认 **开**
- 存储：`settings.notificationBanner`（boolean）
- 关掉时：
  - 调原生 `stopPanel()` 停掉前台服务并移除通知
  - 小组件数据照常同步（小组件不受影响）
  - 闹钟/提醒照常排（到点通知不受影响）
- 打开时：立刻重新 `syncState` 挂回通知
- 原生：`syncState` 增加 `bannerVisible`；为 false 时只存数据不启动 `TaskForegroundService`，
  为 true 时照旧
- 顺手补上上次没提交的「升级后通知自动重挂」（`MY_PACKAGE_REPLACED` + 前台服务启动失败时的通知兜底）

**验收**

- 关掉 → 下拉通知栏里那条常驻通知消失；重启 App 后仍是关的状态
- 重新打开 → 通知立刻回来
- 开关期间闹钟提醒、小组件不受影响

---

## 三、风格重塑（已定方向：A + B 双风格）

**用户已定（2026-12-25）**：

- **保留两套风格**：A · 纸感 Paper、B · 柔雾 Soft，在「设置 → 外观 → 风格」里切换（两张预览小卡）
- **增加「深色模式」开关**，也放在「设置 → 外观」里；每个风格都有自己的浅色/深色配色
  （所以是 风格 × 深浅 四种组合）
- 原来的 themes.js 两套主题（暗夜/浅色）由这套新体系取代
- 设置页布局样例：`settings-compare.png`（四种组合）、`settings-full-a.png`（完整页面）

样例图（同一屏「今日」，手机 390×844）：`style-a.png` / `style-b.png` / `style-c.png`（C 已弃用）

设置页自上而下的布局：

1. 标题「设置」
2. **外观**：风格（纸感 / 柔雾 两张预览小卡）→ 深色模式（开关）→ 字体大小（4 档）→ 字体粗细（2 档）→ 任务块颜色（4 个色点）
3. **通知**：通知栏横幅（开关）→ 提醒音乐 → 晚间总结时间
4. **提醒**：截止提前提醒 → 倒计时颜色
5. **背景**：背景图 → 透明度/模糊
6. **数据**：导出备份 / 导入备份
7. **关于**：版本 → 检查更新
8. 底部导航：今日 / 日历 / 记录 / 统计 / 设置（5 个，健身已删）

要做的事：

- 重写 `www/style.css`：设计令牌（圆角、阴影、间距、字号层级），保留现有变量名
  （`--bg` `--card` `--text` `--accent` …）
- 逐组件调：顶栏、分区标题、任务卡（左侧色条保留）、底部导航（B 是悬浮胶囊）、弹窗表单、
  设置卡片、统计环图、备注展开面板
- 新设置项：`settings.style`（`paper` | `soft`，默认 `paper`）、`settings.darkMode`（boolean，默认 false）
- 现有「设置 → 外观」（字号 4 档、字重 2 档、四种任务块颜色）继续可用；
  背景图、自定义提醒音乐都不动
- 冒烟测试相应更新

---

## 四、实施顺序与发布

1. 第 1 步删健身（改动最独立，先跑通测试）
2. 第 2 步横幅开关 + 原生通知兜底
3. 第 3 步按选定的风格重写样式
4. 本地验证：`node scripts/test-model.mjs`、`node scripts/smoke.mjs`、`gradlew assembleDebug`
5. 版本 **0.10.0**：更新 CHANGELOG / README / AGENTS → push main → 打 tag `v0.10.0` → CI 出 APK
6. 手机上验收
