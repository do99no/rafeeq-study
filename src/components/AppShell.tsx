import { useEffect, useState, type ReactNode } from 'react'
import { Cloud, CloudOff, Database, GraduationCap, House, LogOut, Menu, NotebookTabs, CalendarDays, RefreshCw, RotateCcw, Search, Timer, Users, Zap } from 'lucide-react'
import { useFlags } from '../services/study/qbank'
import { useAccount } from '../services/server/account'
import { signOut } from '../services/server/session'
import { useSync } from '../services/server/sync'
import { useTracker } from '../services/server/tracker'
import { Link } from '../router'
import { actions, useStore } from '../store/store'
import { Dialog } from './Dialog'
import { Logo } from './Logo'
import { CollapseButton, SideNav } from './SideNav'
import { openSearch, useNav } from '../lib/navState'
import { QuickSearch } from './QuickSearch'


function Brand() {
  return (
    <Link to="/" className="brand" aria-label="رفيق، الصفحة الرئيسية">
      <Logo className="brand-logo" size={40} />
      <span className="brand-text">
        <strong>رفيق</strong>
        <small>مساعدك الدراسي</small>
      </span>
    </Link>
  )
}

const TRACK_TEXT = { active: 'يُحتسب وقت الدراسة', idle: 'متوقف: لا تفاعل', hidden: 'متوقف: الصفحة مخفية', offline: 'متوقف: لا اتصال' } as const

/** شارة ظاهرة دائماً على الهاتف: هل يُحتسب وقت الدراسة الآن */
function TrackChip() {
  const track = useTracker()
  const student = useAccount().session?.user.role === 'student'
  if (!student || track === 'off') return null
  return (
    <span className="track-chip" data-track={track} role="status" title={`${TRACK_TEXT[track]}. يُسجَّل وقت دراستك الفعلي فقط.`}>
      <Timer aria-hidden="true" /> {track === 'active' ? 'يُحتسب' : 'متوقف'}
      <span className="sr-only">{TRACK_TEXT[track]}</span>
    </span>
  )
}

/** حالة الاتصال ظاهرة دائماً عند الانقطاع: ما يعمل وما ينتظر عودة الإنترنت */
function OfflineBar() {
  const [online, setOnline] = useState(() => navigator.onLine)
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => {
      window.removeEventListener('online', on)
      window.removeEventListener('offline', off)
    }
  }, [])
  if (online) return null
  return (
    <p className="offline-bar" role="status">
      <CloudOff aria-hidden="true" />
      <span>دون اتصال بالإنترنت. تعمل الكتب والدروس الجاهزة والمراجعة المحفوظة على جهازك، ويُحفظ تقدمك ويُرفع عند عودة الاتصال. المحادثة مع رفيق وتوليد المحتوى الجديد تحتاج إلى اتصال.</span>
    </p>
  )
}

/** الطالب الداخل بحسابه: اسمه، وحالة الحفظ على الخادم، وهل يُحتسب وقت الدراسة الآن */
function AccountBox() {
  const session = useAccount().session
  const sync = useSync()
  const track = useTracker()
  if (!session || session.user.role !== 'student') return null
  return (
    <div className="account-box">
      <strong>{session.user.name}</strong>
      {session.user.demo && <span className="account-state demo-note" data-testid="demo-note" title="بيانات هذا الحساب منفصلة تماماً عن حسابات الطلاب">معاينة: بياناتك هنا تجريبية ومنفصلة</span>}
      <span className="account-state" title="حالة حفظ بياناتك على الخادم">
        {sync === 'offline' ? <CloudOff aria-hidden="true" /> : sync === 'saving' ? <RefreshCw aria-hidden="true" /> : <Cloud aria-hidden="true" />}
        {sync === 'offline' ? 'دون اتصال: محفوظ على الجهاز' : sync === 'saving' ? 'جارٍ الحفظ…' : sync === 'error' ? 'تعذّر الحفظ، سيُعاد' : 'محفوظ'}
      </span>
      {track !== 'off' && (
        <span className="account-state" data-track={track} title="يُحتسب وقت الدراسة الفعلي فقط">
          <Timer aria-hidden="true" />
          {TRACK_TEXT[track]}
        </span>
      )}
      <button className="btn btn-sm" onClick={() => void signOut()}>
        <LogOut aria-hidden="true" /> خروج
      </button>
    </div>
  )
}

function AccountFooter() {
  const profiles = useStore((s) => s.profiles)
  const activeId = useStore((s) => s.activeId)
  const account = !!useAccount().session
  return (
    <div className="snav-foot">
      <AccountBox />
      {!account && <label className="profile-switch" title="تبديل الطالب">
        <Users aria-hidden="true" />
        <select value={activeId} onChange={(e) => actions.switchProfile(e.target.value)} aria-label="الطالب الحالي">
          {profiles.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>}
    </div>
  )
}

/** شريط التنقل السفلي في الهاتف: الأقسام الأكثر استعمالاً، و«القائمة» تفتح كل الأقسام */
const TABS = [
  { to: '/', label: 'الرئيسية', icon: House },
  { to: '/notebooks', label: 'المواد', icon: NotebookTabs },
  { to: '/plan', label: 'الخطة', icon: CalendarDays },
  { to: '/review', label: 'المراجعة', icon: GraduationCap },
]
/** الدراسة بالأسئلة والأجوبة: الرئيسية (المواد)، والأخطاء، والمراجعة السريعة، والبنك الكامل */
const BANK_TABS = [
  { to: '/', label: 'المواد', icon: House },
  { to: '/bank/r/mistakes', label: 'الأخطاء', icon: RotateCcw },
  { to: '/bank/r/quick', label: 'مراجعة سريعة', icon: Zap },
  { to: '/bank/all', label: 'البنك الكامل', icon: Database },
]
function TabBar({ path, onMenu }: { path: string; onMenu: () => void }) {
  const flags = useFlags()
  const TABS_NOW = flags.legacy ? TABS : BANK_TABS
  return (
    <nav className="tabbar" aria-label="التنقل السريع">
      {TABS_NOW.map(({ to, label, icon: Icon }) => {
        const active = to === '/' ? path === '/' : path.startsWith(to)
        return (
          <Link key={to} to={to} className="tab" aria-current={active ? 'page' : undefined}>
            <span className="tab-icon"><Icon aria-hidden="true" /></span>
            <span className="tab-label">{label}</span>
          </Link>
        )
      })}
      <button className="tab" onClick={onMenu} aria-label="كل الأقسام">
        <span className="tab-icon"><Menu aria-hidden="true" /></span>
        <span className="tab-label">كل الأقسام</span>
      </button>
    </nav>
  )
}

export function AppShell({ path, compact, children }: { path: string; compact: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const { collapsed } = useNav()
  useEffect(() => setOpen(false), [path])
  return (
    <div className={`shell${compact ? ' shell-ws' : ''}`} data-nav={collapsed ? 'rail' : 'full'}>
      <aside className="sidebar" aria-label="أقسام رفيق">
        <div className="sidebar-top">
          <Brand />
          <CollapseButton />
        </div>
        <SideNav path={path} rail={collapsed} footer={<AccountFooter />} />
      </aside>
      <header className="topbar">
        <button className="icon-btn topbar-menu" onClick={() => setOpen(true)} aria-label="فتح القائمة: كل الأقسام">
          <Menu />
          <span>القائمة</span>
        </button>
        <Brand />
        <TrackChip />
        <button className="icon-btn" onClick={openSearch} aria-label="بحث عن درس أو أداة">
          <Search />
        </button>
      </header>
      {open && (
        <Dialog variant="start" title="كل أقسام رفيق" onClose={() => setOpen(false)}>
          <div className="drawer-nav">
            <SideNav path={path} onDone={() => setOpen(false)} footer={<AccountFooter />} />
          </div>
        </Dialog>
      )}
      <main className="main">
        <OfflineBar />
        {children}
      </main>
      {!compact && <TabBar path={path} onMenu={() => setOpen(true)} />}
      <QuickSearch path={path} />
    </div>
  )
}
