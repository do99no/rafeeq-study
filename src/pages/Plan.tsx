import { CalendarDays } from 'lucide-react'
import { Crumbs } from '../components/Crumbs'
import { IntensivePlan } from '../components/IntensivePlan'
import { PlanTimeline } from '../components/PlanTimeline'
import { PlanCard } from '../components/PlanCard'
import { EmptyState } from '../components/EmptyState'
import { useIntensive } from '../services/study/intensiveData'
import { usePlan } from '../services/server/session'

/** خطة الدراسة: خطة إنهاء المنهج (جلسات اليوم والأسبوع) وأهداف المسؤول، في صفحة واحدة واضحة */
export default function Plan() {
  const { plan } = useIntensive()
  const admin = usePlan()
  return (
    <div className="page plan-page">
      <header className="page-head">
        <Crumbs items={[{ label: 'خطة الدراسة' }]} />
        <h1>
          <CalendarDays aria-hidden="true" /> خطة الدراسة
        </h1>
      </header>
      <PlanTimeline />
      <IntensivePlan />
      <PlanCard />
      {!plan && !admin?.plan && <EmptyState icon={CalendarDays} title="لا خطة بعد" text="تُبنى خطتك بعد اختبار تحديد المستوى وتجهيز كتب المنهج على جهازك." />}
    </div>
  )
}
