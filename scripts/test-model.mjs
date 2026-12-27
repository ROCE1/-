// 纯逻辑的回归测试：node scripts/test-model.mjs
import {
  dateKey,
  daysBetween,
  weekdayOf,
  formatRemaining,
  countdown,
  projectDay,
  hasAnyTask,
  moveInList,
  leadMinutesFor,
  escalatesToUrgent,
  nearestDeadline,
  dayLines,
  taskStart,
  isOverdue,
  DEFAULT_THRESHOLDS,
} from '../www/model.js'
import { monthDays, monthMatrix, monthTitle, shiftMonth } from '../www/calendar.js'
import {
  busyIntervals,
  overlapMs,
  percentLabel,
  startOfMonth,
  startOfWeek,
  summarize,
  summarizeRange,
  formatDuration,
} from '../www/stats.js'

let passed = 0
let failed = 0

function check(name, actual, expected) {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  if (a === e) {
    passed += 1
  } else {
    failed += 1
    console.error(`FAIL ${name}\n  got:      ${a}\n  expected: ${e}`)
  }
}

// 日期工具
check('dateKey 本地日期', dateKey(new Date(2026, 10, 3)), '2026-11-03')
check('weekdayOf 周二', weekdayOf('2026-11-03'), 2)
check('daysBetween', daysBetween('2026-11-03', '2026-11-10'), 7)

// 倒计时分级
const now = new Date('2026-11-03T12:00:00')
const in3h = new Date('2026-11-03T15:00:00').toISOString()
const in10h = new Date('2026-11-03T22:00:00').toISOString()
const in30h = new Date('2026-11-04T18:00:00').toISOString()
const in72h = new Date('2026-11-06T12:00:00').toISOString()

check('倒计时 3 小时=orange', countdown(in3h, now).level, 'orange')
check('倒计时 10 小时=yellow', countdown(in10h, now).level, 'yellow')
check('倒计时 30 小时=green', countdown(in30h, now).level, 'green')
check('倒计时 72 小时=calm', countdown(in72h, now).level, 'calm')
check('无截止返回 null', countdown(null, now), null)
check('阈值可配置（红=5小时）', countdown(in3h, now, { ...DEFAULT_THRESHOLDS, red: 5 }).level, 'red')

// 开始日 & 是否过期（0.11.0）
check('开始日：once 的 date', taskStart({ repeat: { kind: 'once', date: '2026-11-03' } }), '2026-11-03')
check('开始日：老数据 everyN 的 anchor', taskStart({ repeat: { kind: 'everyN', anchor: '2026-11-01' } }), '2026-11-01')
check(
  '开始日：老数据 daily 用创建日',
  taskStart({ repeat: { kind: 'daily' }, createdAt: new Date('2026-10-30T12:00:00').toISOString() }),
  '2026-10-30',
)
check('开始日：startDate 字段优先', taskStart({ startDate: '2026-12-01', repeat: { kind: 'once', date: '2026-11-03' } }), '2026-12-01')
check('过期判断：过了截止', isOverdue({ deadline: in3h }, now.getTime() + 4 * 3600000), true)
check('过期判断：还没到', isOverdue({ deadline: in3h }, now.getTime()), false)
check('过期判断：没截止不算过期', isOverdue({}, now.getTime()), false)

// 文案
check('剩余文案 小时', formatRemaining(2 * 3600000 + 15 * 60000), '剩 2小时15分')
check('剩余文案 分钟', formatRemaining(25 * 60000), '剩 25分钟')
check('超时文案', formatRemaining(-65 * 60000), '已超时 1小时5分')

// 日投影（0.11.0）：任务从开始日起一直挂着；没截止就一直在；到点未完成 → 滞留
const tasks = [
  { id: 'a', title: '写方案', type: 'main', repeat: { kind: 'once', date: '2026-11-03' } },
  { id: 'b', title: '买牛奶', type: 'side', repeat: { kind: 'once', date: '2026-11-03' } },
  { id: 'd', title: '已归档', type: 'main', repeat: { kind: 'once', date: '2026-11-03' }, archivedAt: '2026-11-01' },
]
const done = { 'a@2026-11-03': true }
const groups = projectDay(tasks, done, '2026-11-03')

check('主线数量', groups.main.length, 1)
check('主线已完成', groups.main[0].done, true)
check('支线数量', groups.side.length, 1)
check('归档的任务不出现', groups.main.some((g) => g.task.id === 'd'), false)
check('没有任务进滞留区', groups.lingering.length, 0)

// 次日：没完成的还在（不再因为日期过去消失）；昨天完成的今天不再出现
const nextDay = projectDay(tasks, done, '2026-11-04', Date.now(), new Set(['a']))
check('次日没完成的还在', nextDay.side.length, 1)
check('昨天完成的下一天不再出现', nextDay.main.length, 0)
check('开始日之前不出现', projectDay(tasks, {}, '2026-11-02').side.length, 0)

// 日历打点用 hasAnyTask
check('有任务的日子', hasAnyTask(tasks, {}, '2026-11-03'), true)
check('开始之前的日子没有任务', hasAnyTask(tasks, {}, '2026-11-02'), false)
check('没截止的任务以后每天都有（不再过期消失）', hasAnyTask(tasks, {}, '2027-01-01'), true)

/* ---------------- 月历 ---------------- */
check('2026-11 有 30 天', monthDays(2026, 11).length, 30)
check('2026-02 有 28 天', monthDays(2026, 2).length, 28)
check('2026-11-01 是周日', weekdayOf('2026-11-01'), 0)
const nov2026 = monthMatrix(2026, 11, '2026-11-03')
check('11 月需要 6 行', nov2026.length, 6)
check('周一开头', nov2026[0][0].key, '2026-10-26')
check('1 号在第 1 行最后一格', nov2026[0][6].key, '2026-11-01')
check('1 号属于本月', nov2026[0][6].inMonth, true)
check('今天被标出来', nov2026.some((week) => week.some((cell) => cell.today)), true)
check(
  '所有格子都是 7 天且 key 合法',
  nov2026.every((week) => week.length === 7 && week.every((cell) => /^\d{4}-\d{2}-\d{2}$/.test(cell.key))),
  true,
)
check('翻月 12 月 → 次年 1 月', shiftMonth({ year: 2026, month: 12 }, 1), { year: 2027, month: 1 })
check('翻月 1 月 → 上一年 12 月', shiftMonth({ year: 2026, month: 1 }, -1), { year: 2025, month: 12 })
check('月份标题', monthTitle(2026, 11), '2026 年 11 月')

/* ---------------- 手动排序 ---------------- */
const ids = ['a', 'b', 'c']
check('上移一格', moveInList(ids, 'b', -1), ['b', 'a', 'c'])
check('下移一格', moveInList(ids, 'b', 1), ['a', 'c', 'b'])
check('第一项上移无效', moveInList(ids, 'a', -1), ['a', 'b', 'c'])
check('最后一项下移无效', moveInList(ids, 'c', 1), ['a', 'b', 'c'])
check('找不到的 id 原样返回', moveInList(ids, 'zz', 1), ['a', 'b', 'c'])
check('不修改入参', (() => {
  moveInList(ids, 'a', 1)
  return ids
})(), ['a', 'b', 'c'])

const ordered = [
  { id: 'o2', title: '第二', type: 'main', repeat: { kind: 'daily' }, order: 2 },
  { id: 'o0', title: '第零', type: 'main', repeat: { kind: 'daily' }, order: 0, deadline: '2026-11-03T23:00:00Z' },
  { id: 'o1', title: '第一', type: 'main', repeat: { kind: 'daily' }, order: 1 },
]
check('手动排序优先于截止时间', projectDay(ordered, {}, '2026-11-03').main.map((e) => e.task.id), ['o0', 'o1', 'o2'])

const mixedOrder = [
  { id: 'free', title: '没排序', type: 'side', repeat: { kind: 'daily' } },
  { id: 'pinned', title: '排过序', type: 'side', repeat: { kind: 'daily' }, order: 5 },
]
check('排过序的排在没排序的前面', projectDay(mixedOrder, {}, '2026-11-03').side.map((e) => e.task.id), ['pinned', 'free'])

/* ---------------- 统计 ---------------- */
const t = (hhmm) => new Date(`2026-11-03T${hhmm}:00`).getTime()
const nowAt = new Date('2026-11-03T12:00:00')

const merged = busyIntervals(
  [
    { kind: 'busy', start: new Date(t('09:00')).toISOString(), end: new Date(t('10:00')).toISOString() },
    { kind: 'busy', start: new Date(t('09:30')).toISOString(), end: new Date(t('10:30')).toISOString() },
  ],
  nowAt.getTime(),
)
check('重叠的忙碌区间会合并', merged.length, 1)
check('合并后边界正确', [merged[0][0], merged[0][1]], [t('09:00'), t('10:30')])

const open = busyIntervals(
  [{ kind: 'busy', start: new Date(t('11:00')).toISOString(), end: null }],
  nowAt.getTime(),
)
check('未结束的会话算到当前时刻', [open[0][0], open[0][1]], [t('11:00'), nowAt.getTime()])
check('坏数据被丢掉', busyIntervals([{ kind: 'busy', start: 'nope', end: null }], nowAt.getTime()).length, 0)
check('非 busy 会话不参与统计', busyIntervals([{ kind: 'idle', start: new Date(t('09:00')).toISOString(), end: new Date(t('10:00')).toISOString() }], nowAt.getTime()).length, 0)

check('裁剪到时间段内', overlapMs([[t('09:00'), t('11:00')]], t('10:00'), t('10:30')), 30 * 60000)
check('完全不重叠为 0', overlapMs([[t('09:00'), t('10:00')]], t('11:00'), t('12:00')), 0)

const sessions = [
  { kind: 'busy', start: new Date(t('09:00')).toISOString(), end: new Date(t('10:00')).toISOString() },
  { kind: 'busy', start: new Date(t('11:00')).toISOString(), end: null },
]
const summary = summarize(sessions, nowAt)
check('今日忙碌 2 小时', summary.today.busyMs, 2 * 3600000)
check('今日已过 12 小时', summary.today.elapsedMs, 12 * 3600000)
check('今日空闲 10 小时', summary.today.idleMs, 10 * 3600000)
check('今日占比约 16.7%', percentLabel(summary.today.percent), '16.7%')
check('一周从周一开始', startOfWeek(nowAt), new Date('2026-11-02T00:00:00').getTime())
check('本周已过 36 小时', summary.week.elapsedMs, 36 * 3600000)
check('本周忙碌同样 2 小时', summary.week.busyMs, 2 * 3600000)

check('时长文案 带分钟', formatDuration(2 * 3600000 + 15 * 60000), '2 小时 15 分')
check('时长文案 整点', formatDuration(2 * 3600000), '2 小时')
check('时长文案 不足一小时', formatDuration(25 * 60000), '25 分钟')
check('时长文案 零', formatDuration(0), '0 分钟')
check('百分比 0', percentLabel(0), '0%')
check('百分比 100', percentLabel(1), '100%')

// 本月区间
check('本月初', startOfMonth(nowAt), new Date('2026-11-01T00:00:00').getTime())
const monthSummary = summarize(sessions, nowAt)
check('本月已过 60 小时', monthSummary.month.elapsedMs, 60 * 3600000)
check('本月忙碌 2 小时', monthSummary.month.busyMs, 2 * 3600000)
const weekRange = summarizeRange(sessions, startOfWeek(nowAt), nowAt)
check('summarizeRange 与 week 一致', weekRange.busyMs, monthSummary.week.busyMs)
check('summarizeRange 与 week 占比一致', percentLabel(weekRange.percent), percentLabel(monthSummary.week.percent))

/* ---------------- 提前提醒 ---------------- */
check('任务自己的提前量优先', leadMinutesFor({ leadMinutes: 5 }, { leadMinutes: 30 }), 5)
check('没设就退回全局', leadMinutesFor({ leadMinutes: null }, { leadMinutes: 30 }), 30)
check('都没有就用 15', leadMinutesFor({}, {}), 15)
check('0 视为没设置', leadMinutesFor({ leadMinutes: 0 }, { leadMinutes: 20 }), 20)
check('负数视为没设置', leadMinutesFor({ leadMinutes: -5 }, {}), 15)

/* ---------------- 24 小时内自动升级为紧急 ---------------- */
const fixedNow = new Date('2026-11-04T12:00:00').getTime()
const inHours = (h) => new Date(fixedNow + h * 3600000).toISOString()

check('临时任务 20 小时内到期 → 升级', escalatesToUrgent({ deadline: inHours(20), repeat: { kind: 'once' } }, fixedNow), true)
check('临时任务 30 小时后到期 → 不升级', escalatesToUrgent({ deadline: inHours(30), repeat: { kind: 'once' } }, fixedNow), false)
check('没有截止不升级', escalatesToUrgent({ repeat: { kind: 'once' } }, fixedNow), false)

const escalateTasks = [
  { id: 'e1', title: '快到期', type: 'side', repeat: { kind: 'once', date: '2026-11-04' }, deadline: inHours(3) },
  { id: 'e2', title: '还早', type: 'side', repeat: { kind: 'once', date: '2026-11-04' }, deadline: inHours(40) },
  { id: 'e3', title: '带截止的老任务', type: 'side', repeat: { kind: 'daily' }, createdAt: new Date('2026-11-01T08:00:00').toISOString(), deadline: inHours(1) },
  { id: 'e4', title: '本来就是紧急', type: 'urgent', repeat: { kind: 'daily' }, createdAt: new Date('2026-11-01T08:00:00').toISOString() },
]
const escalated = projectDay(escalateTasks, {}, '2026-11-04', fixedNow)
check('快到期的支线进了紧急区', escalated.urgent.map((e) => e.task.id).sort(), ['e1', 'e3', 'e4'])
check('还早的支线留在支线', escalated.side.map((e) => e.task.id).sort(), ['e2'])
check('升级项有标记', escalated.urgent.find((e) => e.task.id === 'e1').escalated, true)
check('看历史日期不升级', projectDay(escalateTasks, {}, '2026-11-03', fixedNow).urgent.map((e) => e.task.id), ['e4'])

/* ---------------- 0.11.0：到期未完成 → 滞留区 ---------------- */
const lingerTasks = [
  { id: 'l1', title: '过期没做完', type: 'side', repeat: { kind: 'once', date: '2026-11-03' }, deadline: inHours(-5) },
  { id: 'l2', title: '过期但做完了', type: 'side', repeat: { kind: 'once', date: '2026-11-03' }, deadline: inHours(-5) },
  { id: 'l3', title: '还早', type: 'side', repeat: { kind: 'once', date: '2026-11-03' }, deadline: inHours(30) },
  { id: 'l4', title: '没截止', type: 'side', repeat: { kind: 'once', date: '2026-11-03' } },
]
const lingerGroups = projectDay(lingerTasks, {}, '2026-11-04', fixedNow, new Set(['l2']))
check('过期未完成 → 滞留区', lingerGroups.lingering.map((e) => e.task.id), ['l1'])
check('过期已完成的进不了滞留区', lingerGroups.lingering.some((e) => e.task.id === 'l2'), false)
check('没到点的留在原分区', lingerGroups.side.map((e) => e.task.id).sort(), ['l3', 'l4'])
check('过期的不再留在原分区', lingerGroups.side.some((e) => e.task.id === 'l1'), false)
check('滞留项带 overdue 标记', lingerGroups.lingering[0].overdue, true)

// 「重回当前任务」= 清掉截止时间 → 回到原分区
const restored = projectDay(lingerTasks.map((t) => (t.id === 'l1' ? { ...t, deadline: null } : t)), {}, '2026-11-04', fixedNow, new Set(['l2']))
check('重回当前任务后回到支线', restored.side.map((e) => e.task.id).sort(), ['l1', 'l3', 'l4'])
check('重回后不再滞留', restored.lingering.length, 0)

/* ---------------- 通知只选一条 ---------------- */
const notifyGroups = {
  urgent: [{ task: { id: 'u1', title: '紧急A', deadline: inHours(5) }, done: false }],
  side: [
    { task: { id: 's1', title: '支线近', deadline: inHours(2) }, done: false },
    { task: { id: 's2', title: '支线远', deadline: inHours(9) }, done: false },
    { task: { id: 's3', title: '已完成', deadline: inHours(1) }, done: true },
  ],
  daily: [{ task: { id: 'd1', title: '日常无截止' }, done: false }],
  main: [{ task: { id: 'm1', title: '主线', deadline: inHours(1) }, done: false }],
}
const nearest = nearestDeadline(notifyGroups)
check('通知挑最近的一条', nearest?.entry.task.id, 's1')
check('主线不进通知候选', nearest?.type, 'side')
check('没有带截止的任务时返回 null', nearestDeadline({ urgent: [], side: [], daily: [] }), null)

/* ---------------- 小组件清单（顺序与 App 一致） ---------------- */
const widgetGroups = {
  urgent: [{ task: { id: 'w1', title: '交报告' }, done: false }],
  side: [{ task: { id: 'w2', title: '买牛奶' }, done: true }],
  daily: [{ task: { id: 'w3', title: '喝水' }, done: false }],
  main: [{ task: { id: 'w4', title: '学英语' }, done: false }],
}
check('小组件清单按 紧急→支线→日常→主线', dayLines(widgetGroups), [
  '紧急 交报告',
  '支线 买牛奶 ✓',
  '日常 喝水',
  '主线 学英语',
])
check('小组件清单可截断', dayLines(widgetGroups, { limit: 2 }), ['紧急 交报告', '支线 买牛奶 ✓'])
check(
  '小组件清单可带倒计时',
  dayLines(
    { urgent: [{ task: { id: 'x', title: '交报告' }, done: false }, { task: { id: 'y', title: '已做完' }, done: true }] },
    { suffix: (entry) => (entry.done ? '' : ' · 剩 2小时') },
  ),
  ['紧急 交报告 · 剩 2小时', '紧急 已做完 ✓'],
)
check('没有任务时清单为空', dayLines({ urgent: [], side: [], daily: [], main: [] }), [])

/* ---------------- 跨天不消失：一直挂到截止，之后进滞留 ---------------- */
const spanning = {
  id: 'span',
  title: '英语复习',
  type: 'side',
  repeat: { kind: 'once', date: '2026-11-04' },
  deadline: '2026-11-08T04:20:00',
}
const nowNov5 = new Date('2026-11-05T00:07:00').getTime()
check('开始前一天不出现', projectDay([spanning], {}, '2026-11-03', nowNov5).side.length, 0)
check('跨天任务第二天还在', projectDay([spanning], {}, '2026-11-05', nowNov5).side.length, 1)
check('截止当天还在', projectDay([spanning], {}, '2026-11-08', nowNov5).side.length, 1)

const nowNov9 = new Date('2026-11-09T09:00:00').getTime()
const pastGroups = projectDay([spanning], {}, '2026-11-09', nowNov9)
check('过了截止日未完成 → 滞留区', pastGroups.lingering.map((e) => e.task.id), ['span'])
check('过期的不再留在原分区', pastGroups.side.length, 0)

const spanDone = projectDay([spanning], { 'span@2026-11-05': true }, '2026-11-05', nowNov5)
check('完成当天带 ✓', spanDone.side[0]?.done, true)
const spanDoneNextDay = projectDay([spanning], {}, '2026-11-06', nowNov5, new Set(['span']))
check('完成过的不再出现', spanDoneNextDay.side.length, 0)

// 没截止 = 一直挂着
const noDeadline = { id: 'hang', title: '长期挂着', type: 'side', repeat: { kind: 'once', date: '2026-11-04' } }
check('没截止的一直在（一个月后）', projectDay([noDeadline], {}, '2026-12-04', nowNov5).side.length, 1)

// 小组件清单最后会带上滞留区
check(
  '小组件清单含滞留区',
  dayLines({ ...widgetGroups, lingering: [{ task: { id: 'w5', title: '过期了' }, done: false }] }).slice(-1),
  ['滞留 过期了'],
)

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed === 0 ? 0 : 1)
