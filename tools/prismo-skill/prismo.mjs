#!/usr/bin/env node
// prismo: the planner of Prismo Cloud from a terminal, for Claude sessions
// (the /prismo skill) and for people. No dependencies; Node 22 or newer.
//
//   node prismo.mjs list [--q text] [--kind task,event] [--tag dsai] [--from 2026-11-01 --to 2026-11-30]
//                        [--folder school/dsai] [--parent <id>] [--pinned] [--done] [--json]
//   node prismo.mjs agenda [--from 2026-11-30] [--days 7] [--tag dsai] [--someday] [--json]
//                        (day by day, repeats worked out, late tasks first)
//   node prismo.mjs get <id>
//   node prismo.mjs folders
//   node prismo.mjs create '<json>'          (or --file item.json; "folder": "a/b" picks or makes the folder)
//   node prismo.mjs patch <id> '<json>'      (or --file change.json; "folder" works here too)
//   node prismo.mjs trash <id>
//   node prismo.mjs link <from-id> <to-id>
//   node prismo.mjs import <bundle.json> [--folder a/b]
//   node prismo.mjs log "<what you did, in a sentence>" [--items id,id]
//   node prismo.mjs ledger [--who name]
//   node prismo.mjs check
//
// Item fields: see SKILL.md; "reminders": [10, 60] is minutes before (null:
// the default, []: none).
//
// Every command takes --as <name>: who the ledger says made the change
// (default: $PRISMO_SESSION, else the name of the current folder).
//
// Address and token: PRISMO_URL and PRISMO_PLANNER_TOKEN, from the
// environment or, on Windows, from the user's stored variables (a session
// started before scripts\install-skill.ps1 ran still finds them). The token
// is never printed.

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'

// ---------------------------------------------------------------- arguments

const argv = process.argv.slice(2)
const flags = {}
const args = []
for (let i = 0; i < argv.length; i++) {
  const a = argv[i]
  if (a.startsWith('--')) {
    const key = a.slice(2)
    const next = argv[i + 1]
    if (next === undefined || next.startsWith('--')) flags[key] = true
    else flags[key] = argv[++i]
  } else args.push(a)
}
const [command, ...rest] = args

function fail(msg) {
  console.error(`prismo: ${msg}`)
  process.exit(1)
}

// ---------------------------------------------------------------- settings

function userVariable(name) {
  if (process.env[name]) return process.env[name]
  if (process.platform !== 'win32') return ''
  try {
    const out = execFileSync('reg', ['query', 'HKCU\\Environment', '/v', name], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    const m = out.match(new RegExp(`${name}\\s+REG_\\w+\\s+(.+)`))
    return m ? m[1].trim() : ''
  } catch {
    return ''
  }
}

const BASE = userVariable('PRISMO_URL').replace(/\/+$/, '')
const TOKEN = userVariable('PRISMO_PLANNER_TOKEN')
const WHO = String(flags.as || process.env.PRISMO_SESSION || basename(process.cwd()) || 'claude').slice(0, 60)

// ---------------------------------------------------------------- the API

async function call(method, path, body) {
  if (!BASE || !TOKEN) fail('no address or token: run scripts\\install-skill.ps1 from the prismo-cloud folder (Settings > new token > plan gives the line)')
  const res = await fetch(BASE + path, {
    method,
    headers: { Authorization: `Bearer ${TOKEN}`, 'X-Prismo-Session': WHO, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })
  const text = await res.text()
  let json = null
  try {
    json = text ? JSON.parse(text) : null
  } catch {
    /* not JSON */
  }
  if (!res.ok) fail(`${method} ${path}: ${res.status} ${json?.error ?? text.slice(0, 200)}`)
  return json
}

let folderCache = null
async function folders() {
  if (!folderCache) {
    const { collections } = await call('GET', '/v1/collections')
    const byId = new Map(collections.map((c) => [c.id, c]))
    const pathOf = (c) => (c.parent_id && byId.get(c.parent_id) ? `${pathOf(byId.get(c.parent_id))}/${c.name}` : c.name)
    folderCache = collections.map((c) => ({ ...c, path: pathOf(c) })).sort((a, b) => a.path.localeCompare(b.path))
  }
  return folderCache
}

/** The id of folder "a/b/c", made where missing. "" or "/" is the top. */
async function folderId(path, make = true) {
  const parts = String(path).split('/').map((p) => p.trim()).filter(Boolean)
  let parent = null
  let sofar = ''
  for (const name of parts) {
    sofar = sofar ? `${sofar}/${name}` : name
    const have = (await folders()).find((f) => f.path.toLowerCase() === sofar.toLowerCase())
    if (have) {
      parent = have.id
      continue
    }
    if (!make) fail(`no folder "${sofar}"`)
    const made = await call('POST', '/v1/collections', { name, parent_id: parent })
    folderCache = null
    parent = made.id
  }
  return parent
}

/** An item change from JSON: "folder": "a/b" becomes collection_id. */
async function change(json) {
  const c = { ...json }
  if ('folder' in c) {
    c.collection_id = c.folder ? await folderId(c.folder) : null
    delete c.folder
  }
  return c
}

function jsonArg(i) {
  if (flags.file) return JSON.parse(readFileSync(flags.file, 'utf8'))
  if (rest[i] === undefined) fail('the change is missing: give it as JSON, or --file')
  try {
    return JSON.parse(rest[i])
  } catch (e) {
    fail(`that is not valid JSON: ${e.message}`)
  }
}

// ---------------------------------------------------------------- showing

function line(it, paths) {
  const when = [it.date, it.time, it.repeat ? `(${it.repeat}${it.repeat_until ? ` until ${it.repeat_until}` : ''})` : ''].filter(Boolean).join(' ')
  const tags = (it.tags ?? []).map((t) => `#${t}`).join(', ')
  const folder = it.collection_id ? paths.get(it.collection_id) : ''
  const step = it.parent_id ? `step of ${it.parent_id}` : ''
  return [it.id, it.kind.padEnd(8), it.status ? `[${it.status}]` : '', JSON.stringify(it.title), when, tags, folder && `in ${folder}`, step]
    .filter(Boolean)
    .join('  ')
}

// ---------------------------------------------------------------- days

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const parse = (day) => new Date(`${day}T12:00:00`)
const plusDays = (day, n) => {
  const d = parse(day)
  d.setDate(d.getDate() + n)
  return iso(d)
}
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
const dayName = (day) => {
  const d = parse(day)
  return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`
}

/**
 * The days an item falls on from..to, exceptions applied: the same rules as
 * the calendar (apps/web/src/lib/days.ts occurrences). A repeat skips the
 * days a month does not have (no 31 november).
 */
function appearances(it, from, to) {
  if (!it.date) return []
  const out = []
  const base = parse(it.date)
  const span = it.end_date ? Math.round((parse(it.end_date) - base) / 86_400_000) : 0
  const hi = plusDays(to, 31)
  for (let n = 0; n < 2000; n++) {
    let d = new Date(base)
    if (it.repeat === 'daily') d.setDate(d.getDate() + n)
    else if (it.repeat === 'weekly') d.setDate(d.getDate() + 7 * n)
    else if (it.repeat === 'monthly') {
      d = new Date(base.getFullYear(), base.getMonth() + n, base.getDate(), 12)
      if (d.getDate() !== base.getDate()) continue
    } else if (it.repeat === 'yearly') {
      d = new Date(base.getFullYear() + n, base.getMonth(), base.getDate(), 12)
      if (d.getDate() !== base.getDate()) continue
    } else if (n > 0) break
    const orig = iso(d)
    if (orig > hi || (it.repeat_until && orig > it.repeat_until)) break
    const x = it.repeat ? (it.exceptions ?? {})[orig] : undefined
    if (!x?.skip) {
      const date = x?.date ?? orig
      const end = span ? plusDays(date, span) : date
      if (end >= from && date <= to) {
        out.push({ ...it, title: x?.title ?? it.title, time: x?.time ?? it.time, minutes: x?.minutes ?? it.minutes, day: date, end, orig })
      }
    }
    if (!it.repeat) break
  }
  return out
}

const hhmm = (min) => `${String(Math.floor(min / 60) % 24).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`
const span = (a) => {
  if (!a.time) return a.end !== a.day ? `until ${dayName(a.end)}` : 'all day'
  const [h, m] = a.time.split(':').map(Number)
  return a.minutes ? `${a.time}-${hhmm(h * 60 + m + a.minutes)}` : a.time
}

// ---------------------------------------------------------------- commands

const commands = {
  async check() {
    await call('GET', '/v1/items?limit=1')
    console.log(`ok: ${BASE}, as "${WHO}"`)
  },

  async list() {
    const q = new URLSearchParams()
    if (flags.q) q.set('q', flags.q)
    if (flags.kind) q.set('kind', flags.kind)
    if (flags.from || flags.to) {
      q.set('from', flags.from || flags.to)
      q.set('to', flags.to || flags.from)
    }
    if (flags.folder) q.set('collection', await folderId(flags.folder, false))
    if (flags.parent) q.set('parent', String(flags.parent))
    let { items } = await call('GET', `/v1/items?${q}`)
    if (flags.tag) items = items.filter((it) => String(flags.tag).split(',').every((t) => it.tags?.includes(t.trim().toLowerCase())))
    if (flags.pinned) items = items.filter((it) => it.tags?.some((t) => t.startsWith('pin:')))
    if (!flags.done) items = items.filter((it) => it.status !== 'done')
    if (flags.json) return console.log(JSON.stringify(items, null, 2))
    const paths = new Map((await folders()).map((f) => [f.id, f.path]))
    for (const it of items) console.log(line(it, paths))
    if (!items.length) console.log('(nothing)')
  },

  // The plan, day by day: what an assistant reads before planning anything.
  async agenda() {
    const from = flags.from || iso(new Date())
    const days = Math.max(1, Math.min(60, Number(flags.days) || 7))
    const to = plusDays(from, days - 1)
    const tags = flags.tag ? String(flags.tag).split(',').map((t) => t.trim().toLowerCase()) : []
    const fits = (it) => tags.every((t) => it.tags?.includes(t))
    const q = new URLSearchParams({ from: plusDays(from, -60), to, someday: '1' })
    const { items } = await call('GET', `/v1/items?${q}`)
    const open = items.filter((it) => it.kind === 'task' || it.kind === 'event').filter(fits)
    const late = open.filter((it) => it.kind === 'task' && it.status !== 'done' && !it.repeat && it.date && it.date < from)
    const someday = open.filter((it) => it.kind === 'task' && it.status !== 'done' && !it.date)
    const plan = []
    for (const it of open) for (const a of appearances(it, from, to)) plan.push(a)
    plan.sort((a, b) => a.day.localeCompare(b.day) || (a.time ?? '').localeCompare(b.time ?? ''))
    if (flags.json) return console.log(JSON.stringify({ from, to, late, days: plan, someday: flags.someday ? someday : someday.length }, null, 2))

    const show = (a) => {
      const box = a.kind === 'task' ? (a.status === 'done' ? '[x]' : '[ ]') : '   '
      const cat = (a.tags ?? []).filter((t) => !t.startsWith('pin:') && !t.startsWith('gid:')).map((t) => `#${t}`).join(' ')
      return `  ${box} ${span(a).padEnd(13)} ${a.title}${cat ? `  ${cat}` : ''}  ${a.id}`
    }
    if (late.length) {
      console.log('late')
      for (const it of late.sort((a, b) => a.date.localeCompare(b.date))) console.log(show({ ...it, day: it.date, end: it.end_date ?? it.date }) + `  (was ${dayName(it.date)})`)
    }
    for (let d = from; d <= to; d = plusDays(d, 1)) {
      const list = plan.filter((a) => a.day <= d && a.end >= d)
      console.log(`${dayName(d)}${d === iso(new Date()) ? ' (today)' : ''}`)
      if (!list.length) console.log('      free')
      for (const a of list) console.log(show(a))
    }
    if (flags.someday) {
      console.log('no day')
      for (const it of someday) console.log(show({ ...it, day: '', end: '' }).replace('all day      ', 'no day       '))
    } else if (someday.length) console.log(`(${someday.length} open tasks with no day: --someday lists them)`)
  },

  async get() {
    const id = rest[0] ?? fail('which id?')
    console.log(JSON.stringify(await call('GET', `/v1/items/${id}`), null, 2))
  },

  async folders() {
    for (const f of await folders()) console.log(`${f.id}  ${f.path}`)
  },

  async create() {
    const it = await call('POST', '/v1/items', await change(jsonArg(0)))
    console.log(`made ${it.kind} ${it.id} ${JSON.stringify(it.title)}`)
  },

  async patch() {
    const id = rest[0] ?? fail('which id?')
    const it = await call('PATCH', `/v1/items/${id}`, await change(jsonArg(1)))
    console.log(`changed ${it.kind} ${it.id} ${JSON.stringify(it.title)}`)
  },

  async trash() {
    const id = rest[0] ?? fail('which id?')
    await call('DELETE', `/v1/items/${id}`)
    console.log(`trashed ${id} (the trash in the library gives it back)`)
  },

  async link() {
    const [a, b] = rest
    if (!a || !b) fail('link needs two ids: from, to')
    await call('POST', `/v1/items/${a}/links`, { to: b })
    console.log(`linked ${a} -> ${b}`)
  },

  // The same steps as the web app's import (apps/web/src/lib/bundle.ts):
  // items first, then boards with their cards pointing at the new ids, then links.
  async import() {
    const file = rest[0] ?? fail('which bundle file?')
    const b = JSON.parse(readFileSync(file, 'utf8'))
    if (b?.prismo !== 'bundle/1' || !Array.isArray(b.items)) fail('not a Prismo bundle ("prismo": "bundle/1")')
    const refs = new Set()
    for (const it of b.items) {
      if (!it.ref || !it.kind) fail('every item needs a ref and a kind')
      if (refs.has(it.ref)) fail(`ref "${it.ref}" is used twice`)
      refs.add(it.ref)
    }
    for (const [x, y] of b.links ?? []) if (!refs.has(x) || !refs.has(y)) fail(`link ${x} -> ${y} names a ref that is not in the file`)
    for (const it of b.items) if (it.parent && !refs.has(it.parent)) fail(`"${it.ref}" has parent "${it.parent}", which is not in the file`)
    const folder = flags.folder ? await folderId(flags.folder) : null
    const ids = new Map()
    const boards = []
    for (const pass of ['things', 'boards']) {
      for (const { ref, parent: _parent, ...item } of b.items) {
        if ((item.kind === 'board') !== (pass === 'boards')) continue
        const fields = await change({ ...item, ...(item.collection_id === undefined && item.folder === undefined ? { collection_id: folder } : {}) })
        if (fields.canvas) {
          fields.canvas = {
            edges: fields.canvas.edges,
            nodes: fields.canvas.nodes.map((n) => {
              if (n.type !== 'file' || !n.file.startsWith('ref:')) return n
              const id = ids.get(n.file.slice(4))
              if (id) return { ...n, file: `item/${id}` }
              const { file: _f, subpath: _s, ...keep } = n
              return { ...keep, type: 'text', text: `missing: ${n.file}` }
            }),
          }
        }
        const made = await call('POST', '/v1/items', fields)
        ids.set(ref, made.id)
        if (made.kind === 'board') boards.push(made.id)
      }
    }
    for (const [x, y] of b.links ?? []) await call('POST', `/v1/items/${ids.get(x)}/links`, { to: ids.get(y) })
    for (const it of b.items) if (it.parent) await call('PATCH', `/v1/items/${ids.get(it.ref)}`, { parent_id: ids.get(it.parent) })
    console.log(`added ${b.items.length} items and ${(b.links ?? []).length} links${flags.folder ? ` in ${flags.folder}` : ''}`)
    for (const id of boards) console.log(`board ${id}`)
  },

  async log() {
    const message = rest.join(' ').trim() || fail('what did you do? log "<a sentence>"')
    const items = flags.items ? String(flags.items).split(',').map((s) => s.trim()).filter(Boolean) : []
    await call('POST', '/v1/ledger', { message, items })
    console.log('noted in the ledger')
  },

  async ledger() {
    const q = new URLSearchParams({ limit: String(flags.limit || 30) })
    if (flags.who) q.set('who', flags.who)
    const { entries } = await call('GET', `/v1/ledger?${q}`)
    for (const e of entries) console.log(`${e.at.slice(0, 16).replace('T', ' ')}  ${e.who}  ${e.kind === 'note' ? '> ' : '  '}${e.message}`)
  },
}

if (!command || !commands[command]) {
  console.log(readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 24).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'))
  process.exit(command ? 1 : 0)
}
await commands[command]()
