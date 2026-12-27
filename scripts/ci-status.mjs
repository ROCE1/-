#!/usr/bin/env node
/**
 * 看 CI / 发布状态（2026-12-27 这台机器的网络环境实测版）
 *
 *   node scripts/ci-status.mjs                 # 看最新 tag 的 workflow run + latest.yml
 *   node scripts/ci-status.mjs v0.10.1         # 指定 tag
 *   node scripts/ci-status.mjs v0.10.1 --wait  # 等到出包
 *
 * 路数（2026-12-27 实测，别走直连）：
 *   - github.com / raw.githubusercontent.com 直连不通（超时 / reset）
 *   - api.github.com 通，匿名 60 次/小时 → 查 run 状态，省着用（每 45 秒才查一次）
 *     （不带 If-None-Match：实测 304 也扣额度，而且 jobs 接口 304 会给旧 body）
 *   - gh-proxy.com 通但会缓存 → latest.yml 必须加 ?t= 时间戳，否则一直看到旧版本
 *   - cdn.jsdelivr.net 通 → 读 ci-logs 分支的 ci-failure.log
 *
 * --wait 时：超过 2 分钟状态没有任何变化 → 打印当前在哪一步、已经跑了多久，退出码 2
 * （按用户 2026-12-25 的部署：两分钟没进展就马上查看具体情况并汇报）。
 * 退出码：0 = 发布成功；1 = 失败 / 出错；2 = 2 分钟无进展；3 = 超时
 */

import { execFileSync } from 'node:child_process'

const OWNER = 'ROCE1'
const REPO = '-'
const API = 'https://api.github.com'
const MIRROR = 'https://gh-proxy.com/'
const TIMEOUT_MS = 25000

const args = process.argv.slice(2)
if (args.includes('--help') || args.includes('-h')) {
  console.log(
    [
      '用法: node scripts/ci-status.mjs [tag] [--wait] [--interval=20] [--api-every=45] [--stall=120] [--timeout=600]',
      '',
      '  不带 tag   → 取本地版本号最大的 tag',
      '  --wait     → 轮询到 run 结束；状态超过 stall 秒没变化就报告当前步骤并退出 2',
      '  --interval latest.yml（不花 API 额度）的轮询间隔，秒，默认 20',
      '  --api-every api.github.com 查询间隔，秒，默认 45（匿名额度 60 次/小时）',
    ].join('\n'),
  )
  process.exit(0)
}

const flag = (name, fallback) => {
  const hit = args.find((a) => a === `--${name}` || a.startsWith(`--${name}=`))
  if (!hit) return fallback
  const value = hit.includes('=') ? hit.split('=').slice(1).join('=') : ''
  const n = Number(value)
  return value !== '' && Number.isFinite(n) ? n : true
}

const WAIT = Boolean(flag('wait', false))
const INTERVAL_SEC = Number(flag('interval', 20))
const API_EVERY_MS = Math.max(5, Number(flag('api-every', 45))) * 1000
const STALL_SEC = Number(flag('stall', 120))
const TIMEOUT_SEC = Number(flag('timeout', 600))

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function fmtDur(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '?'
  const total = Math.round(ms / 1000)
  if (total < 60) return `${total}s`
  return `${Math.floor(total / 60)}m${String(total % 60).padStart(2, '0')}s`
}

function fmtSize(bytes) {
  if (!Number.isFinite(bytes)) return '?'
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(2)} MB`
  return `${(bytes / 1024).toFixed(1)} KB`
}

function runGit(gitArgs) {
  return execFileSync('git', gitArgs, { encoding: 'utf8' }).trim()
}

function latestTag() {
  const out = runGit(['for-each-ref', '--sort=-v:refname', '--count=1', '--format=%(refname:short)', 'refs/tags'])
  if (!out) throw new Error('本地没有 tag')
  return out
}

/* ---------------- GitHub API（省着用：304 也照样扣额度） ---------------- */

const GH_HEADERS = { 'User-Agent': 'dsh-app-ci-status', Accept: 'application/vnd.github+json' }
if (process.env.GITHUB_TOKEN) GH_HEADERS.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`

class ApiError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

async function api(url) {
  // 不带 If-None-Match：实测 304 也扣额度，而且 GitHub 的 jobs 接口 304 时会把旧 body 给回来
  //（步骤状态已经变了还返回旧快照 → 误报「没进展」）。每次都拿新的。
  let res
  try {
    res = await fetch(url, { headers: GH_HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) })
  } catch (error) {
    throw new ApiError(0, `连不上 api.github.com：${error.message}`)
  }
  if (res.status === 403 || res.status === 429) {
    const body = await res.text().catch(() => '')
    throw new ApiError(res.status, `GitHub API ${res.status}（多半是匿名限额 60 次/小时用完了）：${body.slice(0, 160)}`)
  }
  if (!res.ok) throw new ApiError(res.status, `GitHub API ${res.status}`)
  return res.json()
}

async function rateLimit() {
  try {
    const res = await fetch(`${API}/rate_limit`, { headers: GH_HEADERS, signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (!res.ok) return null
    const data = await res.json()
    return data?.resources?.core || null
  } catch {
    return null
  }
}

async function findRun(sha) {
  const data = await api(`${API}/repos/${OWNER}/${REPO}/actions/runs?head_sha=${sha}&per_page=10`)
  const runs = (data.workflow_runs || []).filter((run) => run.name === 'release' || String(run.path || '').endsWith('release.yml'))
  return runs[0] || null
}

async function findJob(runId) {
  const data = await api(`${API}/repos/${OWNER}/${REPO}/actions/runs/${runId}/jobs`)
  const jobs = data.jobs || []
  return jobs.find((job) => job.name === 'windows') || jobs[0] || null
}

/* ---------------- latest.yml（gh-proxy 会缓存 → 必须带 ?t=） ---------------- */

async function fetchManifest() {
  const url = `${MIRROR}https://github.com/${OWNER}/${REPO}/releases/latest/download/latest.yml?t=${Date.now()}`
  const res = await fetch(url, { headers: { 'User-Agent': 'dsh-app-ci-status' }, signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`latest.yml HTTP ${res.status}`)
  const text = await res.text()
  const match = text.match(/^version:\s*(\S+)/m)
  return { version: match ? match[1].trim() : null, text }
}

async function fetchReleaseAssets(tag) {
  try {
    const data = await api(`${API}/repos/${OWNER}/${REPO}/releases/tags/${tag}`)
    return (data.assets || []).map((a) => ({ name: a.name, size: a.size }))
  } catch {
    return null
  }
}

async function failureLogTail() {
  try {
    const url = `https://cdn.jsdelivr.net/gh/${OWNER}/${REPO}@ci-logs/ci-failure.log?t=${Date.now()}`
    const res = await fetch(url, { headers: { 'User-Agent': 'dsh-app-ci-status' }, signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (!res.ok) return null
    const text = await res.text()
    return text.split(/\r?\n/).filter(Boolean).slice(-25).join('\n')
  } catch {
    return null
  }
}

/* ---------------- 展示 ---------------- */

function describeStep(job) {
  const steps = job?.steps || []
  const current = steps.find((s) => s.status === 'in_progress') || steps.find((s) => s.status === 'queued')
  if (!current) return ''
  const started = current.started_at ? new Date(current.started_at).getTime() : Date.now()
  return `${current.name}（${current.status === 'in_progress' ? `已 ${fmtDur(Date.now() - started)}` : '排队中'}）`
}

function printStepList(job) {
  for (const step of job?.steps || []) {
    const icon = step.conclusion === 'success' ? '✓' : step.conclusion === 'failure' ? '✗' : step.status === 'in_progress' ? '…' : '·'
    let dur = ''
    if (step.started_at && step.completed_at) dur = fmtDur(new Date(step.completed_at) - new Date(step.started_at))
    else if (step.status === 'in_progress' && step.started_at) dur = fmtDur(Date.now() - new Date(step.started_at).getTime())
    console.log(`  ${icon} ${step.name}${dur ? `  ${dur}` : ''}`)
  }
}

function reportStall(run, job, lastChangeAt) {
  const idle = fmtDur(Date.now() - lastChangeAt)
  console.log('')
  console.log(`⚠ 已经 ${idle} 没变化了（部署要求：2 分钟无进展就查看并汇报）`)
  console.log(`  run: ${run.html_url}`)
  console.log(`  状态: ${run.status}${run.conclusion ? ' / ' + run.conclusion : ''}`)
  const step = describeStep(job)
  if (step) console.log(`  当前步骤: ${step}`)
  console.log('  步骤明细:')
  printStepList(job)
}

/* ---------------- 主流程 ---------------- */

const positional = args.filter((a) => !a.startsWith('--'))
const tag = positional[0] || latestTag()
const targetVersion = tag.replace(/^v/, '')
let sha
try {
  sha = runGit(['rev-parse', `${tag}^{commit}`])
} catch {
  console.error(`找不到 tag：${tag}`)
  process.exit(1)
}
console.log(`tag ${tag} → ${sha.slice(0, 7)}`)

const rl = await rateLimit()
if (rl) {
  const resetAt = new Date(rl.reset * 1000).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  console.log(`api.github.com 额度：${rl.remaining}/${rl.limit}（${resetAt} 重置）`)
}

let run = null
let job = null
let lastSig = ''
let lastChangeAt = Date.now()
let lastApiAt = 0
let manifestSeen = null
let printedStepsFor = null
let success = false
const startedAt = Date.now()

for (;;) {
  const nowLabel = new Date().toLocaleTimeString('zh-CN', { hour12: false })

  // 1) latest.yml（gh-proxy + ?t=，不花 GitHub API 额度）—— --wait 时每轮都看
  if (WAIT) {
    try {
      const manifest = await fetchManifest()
      if (manifest.version && manifest.version !== manifestSeen) {
        manifestSeen = manifest.version
        lastChangeAt = Date.now()
        console.log(`[${nowLabel}] latest.yml → ${manifest.version}`)
      }
      if (manifest.version === targetVersion) {
        success = true
        console.log(`[${nowLabel}] latest.yml 已是 ${targetVersion} ✅`)
        break
      }
    } catch {
      /* 镜像偶尔抽风，下一轮再试 */
    }
  }

  // 2) api.github.com 查 run —— 每 API_EVERY_MS 才查一次，省额度
  const needApi = !run || !WAIT || Date.now() - lastApiAt >= API_EVERY_MS
  if (needApi) {
    lastApiAt = Date.now()
    try {
      const found = await findRun(sha)
      if (!found) {
        console.log(`[${nowLabel}] 还没有这个 commit 的 release workflow run（tag 刚推上去时等一会儿）`)
        if (!WAIT) process.exit(1)
      } else {
        run = found
        // 进度签名：run.updated_at 在 steps 变化时不一定更新（实测停在初始值），
        // 所以把 job 的步骤状态也算进去，否则会拿旧快照误报「没进展」
        let steps = []
        if (found.status !== 'completed') {
          try {
            const fresh = await findJob(found.id)
            if (fresh) job = fresh
          } catch {
            /* 步骤明细拿不到不影响主状态 */
          }
          steps = job?.steps || []
        }
        const stepSig = steps.map((s) => `${s.name}:${s.status}:${s.conclusion || ''}`).join('|')
        const sig = `${found.status}|${found.conclusion || ''}|${found.updated_at}|${stepSig}`
        if (sig !== lastSig) {
          lastSig = sig
          lastChangeAt = Date.now()
          console.log(
            `[${nowLabel}] run #${found.run_number} ${found.status}${found.conclusion ? ' / ' + found.conclusion : ''}${
              found.status !== 'completed' && job ? ' — ' + describeStep(job) : ''
            }`,
          )
          if (found.status !== 'completed' && printedStepsFor !== found.id) {
            printedStepsFor = found.id
            printStepList(job)
          }
        } else if (!WAIT) {
          console.log(`[${nowLabel}] run #${found.run_number} ${found.status}${found.conclusion ? ' / ' + found.conclusion : ''}`)
        }
        if (found.status === 'completed') {
          success = found.conclusion === 'success'
          break
        }
      }
    } catch (error) {
      console.error(`查询失败：${error.message}`)
      if (!WAIT) process.exit(1)
    }
  }

  if (!WAIT) {
    if (run) {
      console.log(`详情: ${run.html_url}`)
      console.log('加 --wait 可以等它结束（2 分钟无变化会报告当前步骤并退出 2）')
      process.exit(run.conclusion === 'success' ? 0 : 1)
    }
    process.exit(1)
  }

  if (Date.now() - lastChangeAt > STALL_SEC * 1000) {
    // 报告前再拉一次最新步骤，别拿旧快照说话
    if (run) {
      try {
        const fresh = await findJob(run.id)
        if (fresh) job = fresh
      } catch {
        /* 忽略 */
      }
    }
    if (run) reportStall(run, job, lastChangeAt)
    else console.log(`⚠ 已经 ${fmtDur(Date.now() - lastChangeAt)} 没变化，连 run 都还没看到`)
    process.exit(2)
  }
  if (Date.now() - startedAt > TIMEOUT_SEC * 1000) {
    console.log(`超时：等了 ${fmtDur(Date.now() - startedAt)}，run 还没完成${run ? ' → ' + run.html_url : ''}`)
    process.exit(3)
  }
  await sleep(INTERVAL_SEC * 1000)
}

/* 循环结束：success=true 或 run.completed */

// 从 latest.yml 成功分支 break 时，GitHub API 的 run 状态可能还没落定（晚几十秒）→ 小等一下
try {
  const fresh = await findRun(sha)
  if (fresh) run = fresh
} catch {
  /* 拿不到就用现有快照 */
}
if (success && run && run.status !== 'completed') {
  for (let i = 0; i < 8; i += 1) {
    await sleep(5000)
    try {
      const fresh = await findRun(sha)
      if (fresh) run = fresh
      if (run?.status === 'completed') break
    } catch {
      break
    }
  }
}

if (!success) {
  const finalJob = job || (run ? await findJob(run.id).catch(() => null) : null)
  console.log(`\nrun #${run?.run_number ?? '?'} 结束：${run?.conclusion || 'unknown'} ${run?.html_url || ''}`)
  if (finalJob) {
    console.log('步骤明细:')
    printStepList(finalJob)
  }
  const tail = await failureLogTail()
  if (tail) {
    console.log('\nci-failure.log（jsDelivr，末尾）:')
    console.log(tail)
  }
  process.exit(1)
}

if (run) {
  const duration =
    run.status === 'completed' && run.updated_at && run.run_started_at
      ? fmtDur(new Date(run.updated_at) - new Date(run.run_started_at))
      : ''
  console.log(`\nrun #${run.run_number} 成功${duration ? `（${duration}）` : ''} ${run.html_url}`)
}

if (!WAIT) {
  try {
    const manifest = await fetchManifest()
    const ok = manifest.version === targetVersion
    console.log(`latest.yml: version ${manifest.version}${ok ? ' ✅' : `（tag 是 ${targetVersion}）`}`)
  } catch (error) {
    console.log(`latest.yml 读取失败：${error.message}`)
  }
} else {
  console.log(`latest.yml ✅ version ${targetVersion}（带 ?t= 破缓存后读取）`)
}

const assets = await fetchReleaseAssets(tag)
if (assets) {
  console.log(`Release 资产（${assets.length} 个）:`)
  for (const asset of assets) console.log(`  - ${asset.name}  ${fmtSize(asset.size)}`)
} else {
  console.log('（release 资产列表没查到，可能 api 额度用完了）')
}

console.log('\n✅ 发布成功')
