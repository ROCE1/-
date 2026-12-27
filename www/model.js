/**
 * 任务系统的纯逻辑（不碰 DOM、不碰存储）——
 * 这样可以直接用 node 跑测试，也方便以后挪到原生侧复用。
 *
 * 0.11.0 起的任务模型（不再有「重复」这个概念）：
 *   - 每个任务从「设定的当天」（taskStart）开始出现，之后一直挂在列表里
 *   - 没有截止时间 → 永远挂在它所属的类型分区里，不会因为日期变化消失
 *   - 有截止时间、到点还没手动完成 → 进「滞留」区（lingering）
 *   - 手动勾选完成 → 只在完成当天留个 ✓，之后不再出现
 */

export const DEFAULT_THRESHOLDS = { green: 48, yellow: 12, orange: 4, red: 1 }

/** 本地时区的 YYYY-MM-DD，不能用 toISOString（那是 UTC，会跨天）。 */
export function dateKey(date = new Date()) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

export function parseDateKey(key) {
  const [y, m, d] = key.split('-').map(Number)
  return new Date(y, m - 1, d)
}

export function weekdayOf(key) {
  return parseDateKey(key).getDay() // 0=周日
}

export function daysBetween(fromKey, toKey) {
  const a = parseDateKey(fromKey)
  const b = parseDateKey(toKey)
  return Math.round((b - a) / 86400000)
}

/** 把毫秒格式化成“剩 2小时15分”，负数表示已超时。 */
export function formatRemaining(ms) {
  const overdue = ms < 0
  const abs = Math.abs(ms)
  const minutes = Math.floor(abs / 60000)
  const hours = Math.floor(minutes / 60)
  const days = Math.floor(hours / 24)

  let text
  if (days > 0) text = `${days}天${hours % 24}小时`
  else if (hours > 0) text = `${hours}小时${minutes % 60}分`
  else text = `${minutes}分钟`

  return overdue ? `已超时 ${text}` : `剩 ${text}`
}

/**
 * 倒计时分级。level 会直接映射成颜色：
 * calm(灰蓝) → green → yellow → orange → red
 */
export function countdown(deadlineIso, now = new Date(), thresholds = DEFAULT_THRESHOLDS) {
  if (!deadlineIso) return null
  const ms = new Date(deadlineIso).getTime() - now.getTime()
  if (Number.isNaN(ms)) return null
  const hours = ms / 3600000

  let level = 'calm'
  if (hours <= thresholds.red) level = 'red'
  else if (hours <= thresholds.orange) level = 'orange'
  else if (hours <= thresholds.yellow) level = 'yellow'
  else if (hours <= thresholds.green) level = 'green'

  return { level, ms, hours, label: formatRemaining(ms), overdue: ms < 0 }
}

/** 任务类型在界面/通知里的固定顺序：紧急 → 支线 → 日常 → 主线。 */
export const TYPE_ORDER = ['urgent', 'side', 'daily', 'main']
export const TYPE_LABELS = { urgent: '紧急', side: '支线', daily: '日常', main: '主线' }
/** 只出现在常驻通知里的类型（主线不上横幅）。 */
export const NOTIFY_TYPES = ['urgent', 'side', 'daily']
/** 到点还没完成的 → 滞留区（不是类型，是一个单独的兜底分区）。 */
export const LINGER = 'lingering'
/** 界面/小组件里的完整分区顺序：四个类型 + 最后的滞留区。 */
export const DAY_ORDER = [...TYPE_ORDER, LINGER]
export const DAY_LABELS = { ...TYPE_LABELS, [LINGER]: '滞留' }

const DAY_MS = 86400000

/**
 * 任务从哪天开始出现。
 *
 * 新任务：repeat = { kind: 'once', date: 创建当天（或日历上选的那天） }。
 * 老数据里可能还是 daily/weekly/everyN：一律按「从创建那天开始一直挂着」处理
 * （0.11.0 起没有重复了，周末/间隔规则不再生效）。
 */
export function taskStart(task) {
  if (typeof task?.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(task.startDate)) return task.startDate
  const repeat = task?.repeat
  if (repeat?.kind === 'once' && repeat.date) return repeat.date
  if (repeat?.kind === 'everyN' && repeat.anchor) return repeat.anchor
  const created = task?.createdAt ? new Date(task.createdAt) : null
  if (created && !Number.isNaN(created.getTime())) return dateKey(created)
  return '1970-01-01'
}

/** 有截止时间 && 已经过了截止时间 → 到点了。 */
export function isOverdue(task, nowMs = Date.now()) {
  if (!task?.deadline) return false
  const due = new Date(task.deadline).getTime()
  return Number.isFinite(due) && due < nowMs
}

/**
 * 倒计时不足 24 小时的自动抬进「紧急」区（0.11.0 起所有类型一样，不再有「常挂任务」）。
 * 已经过期的不会走到这里 —— projectDay 先把它们放进滞留区。
 */
export function escalatesToUrgent(task, nowMs = Date.now()) {
  if (!task?.deadline) return false
  const due = new Date(task.deadline).getTime()
  if (!Number.isFinite(due)) return false
  return due - nowMs < DAY_MS
}

/**
 * 把任务投影到某一天：紧急 / 支线 / 日常 / 主线 四组 + 滞留组。
 *
 * 规则（0.11.0）：
 *   - 任务从 taskStart 那天开始出现，之后每天都能看到，不再「过期消失」
 *   - 今天：过了截止时间还没完成的 → 进 lingering（滞留），不再留在原类型里
 *   - 看别的日期时不判断滞留（那天的任务是按“那天还没过期”的历史视角算的）
 *   - 手动完成过（doneTaskIds）：只在完成当天留 ✓，之后不再出现
 *
 * nowMs 只在“今天”用来判断 24 小时内自动升级 / 是否逾期。
 */
export function projectDay(tasks, occurrenceDone, key, nowMs = Date.now(), doneTaskIds) {
  const groups = { urgent: [], side: [], daily: [], main: [], lingering: [] }
  const isToday = key === dateKey(new Date(nowMs))

  for (const task of tasks) {
    if (task.archivedAt) continue

    const occKey = `${task.id}@${key}`
    const doneToday = Boolean(occurrenceDone?.[occKey])
    // 手动结束过的任务：只在完成当天留一个 ✓，之后不再出现
    if (doneTaskIds?.has(task.id) && !doneToday) continue

    // 还没到开始那天 → 不出现
    if (key < taskStart(task)) continue

    // 今天到点还没完成的 → 滞留区
    if (isToday && !doneToday && isOverdue(task, nowMs)) {
      groups.lingering.push({ task, occKey, done: false, escalated: false, overdue: true })
      continue
    }

    let type = task.type
    if (!groups[type] || type === 'lingering') continue
    if (isToday && type !== 'urgent' && escalatesToUrgent(task, nowMs)) type = 'urgent'

    groups[type].push({
      task,
      occKey,
      done: doneToday,
      escalated: type !== task.type,
    })
  }

  const sortByDeadline = (a, b) => {
    // 手动排序优先：只要两边都排过序就按 order；只排过一边的排在前面
    const oa = Number.isFinite(a.task.order) ? a.task.order : null
    const ob = Number.isFinite(b.task.order) ? b.task.order : null
    if (oa !== null && ob !== null && oa !== ob) return oa - ob
    if (oa !== null && ob === null) return -1
    if (oa === null && ob !== null) return 1

    const da = a.task.deadline ? new Date(a.task.deadline).getTime() : Infinity
    const db = b.task.deadline ? new Date(b.task.deadline).getTime() : Infinity
    if (da !== db) return da - db
    return String(a.task.title).localeCompare(String(b.task.title), 'zh')
  }

  for (const type of Object.keys(groups)) groups[type].sort(sortByDeadline)
  return groups
}

/**
 * 常驻通知只显示一行：在「紧急/支线/日常」里挑截止时间最近、且还没完成的那一条。
 * 主线永远不上横幅（滞留区里的都已经超时了，也不上）。
 */
export function nearestDeadline(groups) {
  let best = null
  for (const type of NOTIFY_TYPES) {
    for (const entry of groups[type] || []) {
      if (entry.done || !entry.task.deadline) continue
      const due = new Date(entry.task.deadline).getTime()
      if (!Number.isFinite(due)) continue
      if (!best || due < best.due) best = { type, entry, due }
    }
  }
  return best
}

/**
 * 今日清单（与软件内顺序一致：紧急→支线→日常→主线→滞留），给桌面小组件用。
 * 完成的任务也列出来，末尾带 ✓。
 */
export function dayLines(groups, { limit = 12, suffix } = {}) {
  const lines = []
  for (const type of DAY_ORDER) {
    for (const entry of groups[type] || []) {
      const extra = typeof suffix === 'function' ? suffix(entry, type) || '' : ''
      lines.push(`${DAY_LABELS[type]} ${entry.task.title}${extra}${entry.done ? ' ✓' : ''}`)
      if (lines.length >= limit) return lines
    }
  }
  return lines
}

/** 某天到底有没有任务（日历打点用）。 */
export function hasAnyTask(tasks, occurrenceDone, key, nowMs = Date.now(), doneTaskIds) {
  const groups = projectDay(tasks, occurrenceDone, key, nowMs, doneTaskIds)
  return Object.keys(groups).some((type) => groups[type].length > 0)
}

/**
 * 手动排序：在“当前可见顺序”的 id 列表里把某一项上移/下移一格。
 * delta = -1 上移、+1 下移；越界或找不到就原样返回。
 */
export function moveInList(ids, id, delta) {
  const from = ids.indexOf(id)
  if (from < 0) return ids.slice()
  const to = from + delta
  if (to < 0 || to >= ids.length) return ids.slice()
  const next = ids.slice()
  next.splice(from, 1)
  next.splice(to, 0, id)
  return next
}

/**
 * 截止提醒提前量（分钟）：任务自己的设置优先，其次全局默认，最后兜底 15 分钟。
 * 0 / 负数 / 非数字都视为“没设置”。
 */
export function leadMinutesFor(task, settings) {
  const own = Number(task?.leadMinutes)
  if (Number.isFinite(own) && own > 0) return own
  const global = Number(settings?.leadMinutes)
  if (Number.isFinite(global) && global > 0) return global
  return 15
}
