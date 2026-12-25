/**
 * 风格注册表（0.10.0 起）。
 *
 * 两套风格：纸感 paper / 柔雾 soft；每套都有浅色和深色（深色模式是独立开关）。
 * 具体配色都写在 style.css 里，按 :root[data-style="…"][data-mode="…"] 选择，
 * 这里只负责把根元素上的两个 data 属性切过去。
 */

export const STYLES = [
  { id: 'paper', name: '纸感', hint: '暖白纸底 · 墨绿' },
  { id: 'soft', name: '柔雾', hint: '柔光渐变 · 玻璃卡' },
]

export function list() {
  return STYLES.map(({ id, name, hint }) => ({ id, name, hint }))
}

export function find(id) {
  return STYLES.find((style) => style.id === id) || STYLES[0]
}

/** 应用风格 + 深浅模式：root.dataset.style = paper|soft，root.dataset.mode = light|dark */
export function apply(styleId, { dark = false } = {}) {
  const style = find(styleId)
  const root = document.documentElement
  root.dataset.style = style.id
  root.dataset.mode = dark ? 'dark' : 'light'
  root.style.colorScheme = dark ? 'dark' : 'light'
  return { id: style.id, dark: Boolean(dark) }
}

export function current() {
  const root = document.documentElement
  return {
    id: find(root.dataset.style || 'paper').id,
    dark: root.dataset.mode === 'dark',
  }
}

if (typeof window !== 'undefined') {
  window.LYTheme = { list, find, apply, current, STYLES }
}
