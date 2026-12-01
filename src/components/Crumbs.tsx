import { ChevronLeft } from 'lucide-react'
import { Link } from '../router'

/** مسار التنقل في الصفحات العميقة: الرئيسية › القسم › الصفحة الحالية */
export function Crumbs({ items }: { items: { label: string; to?: string }[] }) {
  const all = [{ label: 'الرئيسية', to: '/' }, ...items]
  return (
    <nav className="crumbs" aria-label="مسار التنقل">
      <ol>
        {all.map((x, i) => (
          <li key={i}>
            {i > 0 && <ChevronLeft aria-hidden="true" />}
            {x.to && i < all.length - 1 ? <Link to={x.to}>{x.label}</Link> : <span aria-current={i === all.length - 1 ? 'page' : undefined}>{x.label}</span>}
          </li>
        ))}
      </ol>
    </nav>
  )
}
