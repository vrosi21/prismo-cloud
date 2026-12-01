import { Fragment, useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type Me, type Token, type Visibility } from '../api'
import { copyText, when } from '../lib/format'
import { errorText, log } from '../lib/log'
import { useTokens } from '../lib/queries'
import { LOOKS_ON, setLook, setScanlines, setTheme, THEMES, useLook, useScanlines, useTheme } from '../lib/theme'
import { ARROWS, KeyCap } from '../components/KeyCap'
import type { ArrowDir } from '../components/sprites'
import { WALLS } from '../lib/room'
import { GoogleImport } from '../components/GoogleImport'
import { TypesList } from '../components/TypesSheet'
import { pushOff, pushOn, pushState, type PushState } from '../lib/push'

export function Settings({ me }: { me: Me }) {
  return (
    <div className="h-full overflow-y-auto px-2 pt-2">
      <div className="mx-auto flex max-w-[900px] flex-col gap-6 pb-8">
        <Look />
        {me.member && <Notifications />}
        {me.member && (
          <Section title="types of tickets">
            <p>&gt; deadline, call, exam...: each with its colour, its card and the notebook chapter its notes go under. A ticket can set its own.</p>
            <TypesList />
          </Section>
        )}
        {me.member && <FromGoogle />}
        {/* Keys mean nothing on a phone. */}
        <div className="hide-on-touch">
          <Keys />
        </div>
        {/* Tokens belong to a library; a guest has none. */}
        {me.member && <CaptureClients publicUrl={me.public_url} />}
        <Account email={me.user.email} />
      </div>
    </div>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="panel px flex flex-col gap-4 p-5">
      <h2 className="uppercase">{title}</h2>
      {children}
    </section>
  )
}

/**
 * Notifications, like Google Calendar's on the phone: reminders before
 * events and tasks, and a morning brief. Turned on per device; every
 * device turned on gets every notification.
 */
function Notifications() {
  const qc = useQueryClient()
  const [state, setState] = useState<PushState | null>(null)
  const [busy, setBusy] = useState(false)
  const devices = useQuery({ queryKey: ['push', 'devices'], queryFn: api.pushDevices })
  const settings = useQuery({ queryKey: ['push', 'settings'], queryFn: api.pushSettings })
  useEffect(() => {
    void pushState().then(setState)
  }, [])
  const run = async (what: () => Promise<unknown>, done?: string) => {
    setBusy(true)
    try {
      await what()
      if (done) log('ok', done)
    } catch (e) {
      log('err', errorText(e))
    } finally {
      setBusy(false)
      setState(await pushState())
      void qc.invalidateQueries({ queryKey: ['push'] })
    }
  }
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const s = settings.data
  const saveBrief = (brief_at: string | null) => void run(() => api.putPushSettings({ time_zone: s?.time_zone && s.time_zone !== 'UTC' ? s.time_zone : zone, brief_at }))

  return (
    <Section title="notifications">
      <p>
        &gt; reminders before events and tasks, like Google Calendar: 10 min before an event, at a task's time, 09:00 for a whole day. Change them per item
        ("remind") or per calendar (edit). Each notification has "done" and "in 10 min".
      </p>
      {state === 'unsupported' && <p className="dim">&gt; this browser cannot show notifications. On a phone: install the app from Chrome first.</p>}
      {state === 'blocked' && <p className="text-danger">&gt; notifications are blocked for this site: allow them in the browser's site settings, then come back.</p>}
      <div className="flex flex-wrap gap-2">
        {state === 'off' && (
          <button type="button" className="btn btn-accent" disabled={busy} onClick={() => void run(pushOn, 'notifications are on for this device')}>
            turn on for this device
          </button>
        )}
        {state === 'on' && (
          <>
            <button type="button" className="btn" disabled={busy} onClick={() => void run(async () => {
              const r = await api.testPush()
              if (r.delivered === 0) throw new Error('no device took it; turn notifications off and on again here')
            }, 'test sent')}>
              send a test
            </button>
            <button type="button" className="btn" disabled={busy} onClick={() => void run(pushOff, 'notifications are off for this device')}>
              turn off here
            </button>
          </>
        )}
      </div>
      {(devices.data?.length ?? 0) > 0 && (
        <div className="flex flex-col gap-1">
          <span className="label">devices that get them</span>
          <ul className="flex flex-col gap-1">
            {devices.data!.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-2">
                <span>{d.label || 'a device'}</span>
                <span className="dim">since {when(d.created_at)}</span>
                <button type="button" className="link-btn" disabled={busy} onClick={() => void run(() => api.deletePushDevice(d.id), 'device removed')}>
                  remove
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {s && (
        <div className="flex flex-col gap-2">
          <span className="label">morning brief</span>
          <div className="flex flex-wrap items-center gap-2">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={s.brief_at !== null} onChange={(e) => saveBrief(e.target.checked ? '07:00' : null)} />
              <span>today's plan every morning at</span>
            </label>
            <input
              type="time"
              className="field !w-auto"
              aria-label="morning brief time"
              disabled={s.brief_at === null || busy}
              value={s.brief_at ?? '07:00'}
              onChange={(e) => e.target.value && saveBrief(e.target.value)}
            />
          </div>
          <p className="dim">
            &gt; times are in {s.time_zone === 'UTC' ? zone : s.time_zone}
            {s.time_zone !== 'UTC' && s.time_zone !== zone && (
              <>
                {' '}
                (this device is in {zone}:{' '}
                <button type="button" className="link-btn" onClick={() => void run(() => api.putPushSettings({ time_zone: zone, brief_at: s.brief_at }))}>
                  use that
                </button>
                )
              </>
            )}
          </p>
        </div>
      )}
    </Section>
  )
}

function FromGoogle() {
  const [open, setOpen] = useState(false)
  return (
    <Section title="from google">
      <p>
        &gt; bring Google Calendar and Google Tasks over: the Takeout .zip, or .ics files and Tasks.json. You choose which calendars and lists
        come in and where they go; what is already here, and Google's own doubles, are left out.
      </p>
      <button type="button" className="btn self-start" onClick={() => setOpen(true)}>
        import from google
      </button>
      {open && <GoogleImport onClose={() => setOpen(false)} />}
    </Section>
  )
}

function Look() {
  const theme = useTheme()
  const look = useLook()
  const scanlines = useScanlines()
  return (
    <Section title="look">
      <div className="flex flex-wrap gap-x-4 gap-y-5" role="group" aria-label="look">
        {LOOKS_ON.map((l) => (
          <button key={l.id} type="button" className="btn" aria-pressed={look === l.id} onClick={() => setLook(l.id)}>
            {l.name}
          </button>
        ))}
      </div>
      <p className="dim">&gt; {LOOKS_ON.find((l) => l.id === look)?.hint}</p>
      <div className="flex flex-wrap gap-x-4 gap-y-5">
        {THEMES.map((t) => (
          <button key={t.id} type="button" className="btn" aria-pressed={theme === t.id} onClick={() => setTheme(t.id)}>
            {t.name}
          </button>
        ))}
      </div>
      <p className="dim">&gt; {THEMES.find((t) => t.id === theme)?.hint}</p>
      <label className="flex cursor-pointer items-center gap-3">
        <input type="checkbox" checked={scanlines} onChange={(e) => setScanlines(e.target.checked)} />
        <span>scanlines (never drawn over an open picture)</span>
      </label>
    </Section>
  )
}

// Every key the app answers to. None are letters on their own: those stay
// free for Vimium and other keyboard browsing add-ons.
type Cap = ArrowDir | string
const KEY_GUIDE: { title?: string; rows: [Cap[], string][] }[] = [
  {
    rows: [
      [ARROWS, 'move to the next thing that way'],
      [['enter'], 'open a file or folder, or press a button'],
      [['space'], 'select a file, or press a button or link'],
      [['shift', 'space'], 'select every file from the last one picked'],
      [['backspace'], 'close what is open, or go back'],
      [['esc'], 'close what is open, or clear the selection'],
    ],
  },
  {
    title: 'turning round the room',
    rows: [
      ...WALLS.map((w): [Cap[], string] => [['ctrl', w.key], w.id === 'files' ? 'face the files' : w.id === 'time' ? 'face tasks and the calendar' : w.id === 'lookout' ? 'face notebooks and boards' : `face the ${w.name} wall (empty for now)`]),
      [['backspace'], 'on another wall: back to the files'],
    ],
  },
  {
    title: 'looking at a file',
    rows: [
      [['left', 'right'], 'the previous or next file'],
      [['up', 'down'], 'to the buttons beside it'],
    ],
  },
  {
    title: 'with files selected',
    rows: [
      [['ctrl', 'a'], 'select every file here'],
      [['delete'], 'move them to the trash'],
    ],
  },
  { title: 'anywhere', rows: [[['ctrl', 'k'], 'the command list']] },
]

function KeyGroup({ title, rows }: (typeof KEY_GUIDE)[number]) {
  return (
    <div className="flex flex-col gap-3">
      {title && <h3 className="section-title uppercase !p-0">{title}</h3>}
      <dl className="keys">
        {rows.map(([caps, what]) => (
          <Fragment key={what}>
            <dt>
              {caps.map((c) => (
                <KeyCap key={c} cap={c} />
              ))}
            </dt>
            <dd>{what}</dd>
          </Fragment>
        ))}
      </dl>
    </div>
  )
}

function Keys() {
  // Moving and turning on the left; the keys for particular places on the right.
  const columns = [KEY_GUIDE.slice(0, 2), KEY_GUIDE.slice(2)]
  return (
    <Section title="keys">
      <div className="grid gap-x-10 gap-y-6 md:grid-cols-2">
        {columns.map((groups, i) => (
          <div key={i} className="flex flex-col gap-6">
            {groups.map((g) => (
              <KeyGroup key={g.title ?? 'main'} {...g} />
            ))}
          </div>
        ))}
      </div>
      <p className="dim">&gt; no letter keys on their own: those stay free for vimium and the like.</p>
    </Section>
  )
}

const SCOPE_TEXT: Record<Token['scope'], string> = {
  upload: 'may add files',
  device: 'may add and look',
  full: 'may do everything',
  planner: 'claude: tasks, events, notebooks, boards',
}

const VISIBILITY_TEXT: Record<Visibility, string> = {
  private: 'private',
  unlisted: 'anyone with link',
  public: 'public',
}

type LinkKind = 'url' | 'gif_url' | 'share_url' | 'direct_url'

// A ShareX "custom uploader" file. Importing it makes ShareX send every
// capture here.
function sharexConfig(publicUrl: string, secret: string, folder: string, link: LinkKind) {
  return {
    Version: '17.0.0',
    Name: folder ? `Prismo Cloud (${folder})` : 'Prismo Cloud',
    DestinationType: 'ImageUploader, FileUploader',
    RequestMethod: 'POST',
    RequestURL: `${publicUrl}/v1/upload`,
    Headers: { Authorization: `Bearer ${secret}` },
    Body: 'MultipartFormData',
    Arguments: folder ? { source: 'sharex', collection: folder } : { source: 'sharex' },
    FileFormName: 'file',
    URL: `{json:${link}}`,
    ThumbnailURL: '{json:thumb_url}',
    ErrorMessage: '{json:error}',
  }
}

function download(filename: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function CaptureClients({ publicUrl }: { publicUrl: string }) {
  const qc = useQueryClient()
  const { data: tokens = [] } = useTokens()
  const [name, setName] = useState('')
  // What the desktop helper needs; ShareX alone gets by with "add files".
  const [scope, setScope] = useState<Token['scope']>('device')
  const [visibility, setVisibility] = useState<Visibility>('private')
  const [fresh, setFresh] = useState<{ token: Token; secret: string } | null>(null)
  const changed = () => void qc.invalidateQueries({ queryKey: ['tokens'] })
  const fail = (e: unknown) => log('err', errorText(e))

  const create = useMutation({
    mutationFn: () => api.createToken(name.trim(), scope, visibility),
    onSuccess: (res) => {
      setFresh(res)
      setName('')
      changed()
    },
    onError: fail,
  })
  const update = useMutation({
    mutationFn: (v: { id: string; default_visibility: Visibility }) => api.updateToken(v.id, { default_visibility: v.default_visibility }),
    onSuccess: (t) => {
      log('ok', `files from "${t.name}" will be ${VISIBILITY_TEXT[t.default_visibility]}`)
      changed()
    },
    onError: fail,
  })
  const remove = useMutation({
    mutationFn: (id: string) => api.deleteToken(id),
    onSuccess: () => {
      log('ok', 'token revoked')
      changed()
    },
    onError: fail,
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (name.trim()) create.mutate()
  }

  return (
    <Section title="programs that upload for you">
      <p className="dim">
        &gt; a token lets a program (the desktop helper, sharex) send files here. give each program its own, so one can be revoked without
        touching the others.
        <br />
        &gt; the desktop helper (windows) uploads every capture by itself, and on a hotkey pastes a sticker or gif from here into any
        chat. its token has to be one that may add files and look.
        <br />
        &gt; a "plan" token is for claude sessions (the /prismo skill): it reads and changes tasks, events, notebooks and boards, makes
        folders and writes the ledger, and nothing else: no files, no other tokens.
        <br />
        &gt; "new files" is what happens to a file that program sends: private stays with you; anyone with link can be opened by whoever
        gets the link.
      </p>

      {fresh && fresh.token.scope === 'planner' && <FreshPlanner publicUrl={publicUrl} secret={fresh.secret} name={fresh.token.name} onDone={() => setFresh(null)} />}
      {fresh && fresh.token.scope !== 'planner' && (
        <FreshToken publicUrl={publicUrl} secret={fresh.secret} name={fresh.token.name} mayLook={fresh.token.scope !== 'upload'} onDone={() => setFresh(null)} />
      )}

      {tokens.length > 0 && (
        <ul className="flex flex-col gap-1">
          {tokens.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 bg-panel-2 px-3 py-1">
              <span className="min-w-0 truncate">
                {t.name} <span className="dim">· {SCOPE_TEXT[t.scope]} · {t.last_used_at ? `used ${when(t.last_used_at)}` : 'never used'}</span>
              </span>
              <span className="flex items-center gap-3">
                <span className="dim">new files:</span>
                <select
                  className="field !w-auto"
                  value={t.default_visibility}
                  aria-label={`what happens to new files from ${t.name}`}
                  onChange={(e) => update.mutate({ id: t.id, default_visibility: e.target.value as Visibility })}
                >
                  <option value="private">private</option>
                  <option value="unlisted">anyone with link</option>
                  <option value="public">public</option>
                </select>
                <button type="button" className="chip" disabled={remove.isPending} onClick={() => remove.mutate(t.id)}>
                  revoke
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={submit} className="grid grid-cols-1 items-end gap-4 sm:grid-cols-[1fr_auto_auto_auto]">
        <label>
          <span className="label">new token for</span>
          <input className="field" value={name} maxLength={80} placeholder="helper on my pc" onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          <span className="label">it may</span>
          <select className="field" value={scope} onChange={(e) => setScope(e.target.value as Token['scope'])}>
            <option value="device">add files and look</option>
            <option value="upload">add files</option>
            <option value="full">do everything</option>
            <option value="planner">plan: for claude sessions</option>
          </select>
        </label>
        <label>
          <span className="label">new files are</span>
          <select className="field" value={visibility} onChange={(e) => setVisibility(e.target.value as Visibility)}>
            <option value="private">private</option>
            <option value="unlisted">anyone with link</option>
            <option value="public">public</option>
          </select>
        </label>
        <button type="submit" className="btn btn-accent mb-[3px]" disabled={create.isPending || !name.trim()}>
          create
        </button>
      </form>
    </Section>
  )
}

interface FreshTokenProps {
  publicUrl: string
  secret: string
  name: string
  /** false for a token that may only add files: enough to upload, not for the picker. */
  mayLook: boolean
  onDone: () => void
}

function FreshToken({ publicUrl, secret, name, mayLook, onDone }: FreshTokenProps) {
  const [folder, setFolder] = useState('screenshots')
  const [link, setLink] = useState<LinkKind>('url')
  const copy = async (label: string, text: string) => {
    const ok = await copyText(text)
    log(ok ? 'ok' : 'err', ok ? `${label} copied` : 'clipboard refused')
  }
  // Sets up the desktop helper so it starts with Windows (scripts/install-helper.ps1).
  const helperCommand = `powershell -ExecutionPolicy Bypass -File scripts\\install-helper.ps1 -Url ${publicUrl} -Token ${secret}`

  return (
    <div className="px-accent flex flex-col gap-4 bg-panel-2 p-4">
      <p>
        &gt; token for "{name}" created. <span className="text-danger">it is shown only now.</span>
      </p>
      <code className="break-all bg-bg-deep px-3 py-1">{secret}</code>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label>
          <span className="label">sharex: put captures in folder</span>
          <input className="field" value={folder} maxLength={200} placeholder="screenshots or screenshots/2026" onChange={(e) => setFolder(e.target.value)} />
        </label>
        <label>
          <span className="label">sharex: link it gets back</span>
          <select className="field" value={link} onChange={(e) => setLink(e.target.value as LinkKind)}>
            <option value="url">the file (a page in a browser)</option>
            <option value="direct_url">the file only, also in a browser</option>
            <option value="gif_url">gif version of recordings</option>
            <option value="share_url">page with preview</option>
          </select>
        </label>
      </div>
      <p className="dim -mt-2 text-[length:calc(17px*var(--ft))] leading-tight">
        &gt; a link to a private file opens only for you, until you share that file.
        <br />
        &gt; the helper and the sharex config both upload: use one. with the helper, switch "upload image to host" off in sharex.
        {!mayLook && (
          <>
            <br />
            &gt; <span className="text-danger">this token may only add files:</span> the helper will upload with it, but its picker stays
            empty. for the picker, make one that may add files and look.
          </>
        )}
      </p>

      <div className="flex flex-wrap gap-x-3 gap-y-4">
        <button type="button" className="btn" onClick={() => copy('token', secret)}>
          copy token
        </button>
        <button
          type="button"
          className="btn btn-accent"
          onClick={() => download(`prismo-${folder.trim().replace(/[^a-z0-9]+/gi, '-') || 'cloud'}.sxcu`, JSON.stringify(sharexConfig(publicUrl, secret, folder.trim(), link), null, 2))}
        >
          download sharex config
        </button>
        <button
          type="button"
          className="btn"
          title="run it in a terminal opened in the prismo-cloud folder, after scripts\build-helper.ps1"
          onClick={() => copy('helper install command', helperCommand)}
        >
          copy helper install command
        </button>
        <button type="button" className="btn" onClick={onDone}>
          done
        </button>
      </div>
    </div>
  )
}

/** A planner token, just made: the line that installs the /prismo skill with it. */
function FreshPlanner({ publicUrl, secret, name, onDone }: { publicUrl: string; secret: string; name: string; onDone: () => void }) {
  const command = `powershell -ExecutionPolicy Bypass -File scripts\\install-skill.ps1 -Url ${publicUrl} -Token ${secret}`
  const copy = async (label: string, text: string) => {
    const ok = await copyText(text)
    log(ok ? 'ok' : 'err', ok ? `${label} copied` : 'clipboard refused')
  }
  return (
    <div className="px-accent flex flex-col gap-4 bg-panel-2 p-4">
      <p>
        &gt; token for "{name}" created. <span className="text-danger">it is shown only now.</span>
      </p>
      <p className="dim">
        &gt; run the install line in a terminal opened in the prismo-cloud folder. it puts the /prismo skill in ~/.claude/skills and keeps the
        token in your windows user's environment, where claude sessions on this pc find it. revoke it here any time.
      </p>
      <div className="flex flex-wrap gap-x-3 gap-y-4">
        <button type="button" className="btn btn-accent" onClick={() => copy('skill install command', command)}>
          copy skill install command
        </button>
        <button type="button" className="btn" onClick={() => copy('token', secret)}>
          copy token
        </button>
        <button type="button" className="btn" onClick={onDone}>
          done
        </button>
      </div>
    </div>
  )
}

function Account({ email }: { email: string }) {
  // A full reload after signing out drops every cached response at once.
  const logout = useMutation({
    mutationFn: api.logout,
    onSuccess: () => window.location.assign('/'),
  })
  return (
    <Section title="account">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <span>{email}</span>
        <button type="button" className="btn" disabled={logout.isPending} onClick={() => logout.mutate()}>
          sign out
        </button>
      </div>
    </Section>
  )
}
