'use client'

import { startTransition } from 'react'
import dynamic from 'next/dynamic'
import { useInsightsFilterStore, type InsightsTab } from '@/store/useInsightsFilterStore'
import { CalentaskViewLoading } from '@/components/loading/CalentaskLoadingScreen'
import { PageShell, UiIcon, type UiGlyphKey } from '@/components/system'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'

const loading = () => <CalentaskViewLoading />
const OverviewTab = dynamic(() => import('@/components/insights/OverviewTab'), {
  ssr: false,
  loading,
})
const TimeAnalysisTab = dynamic(() => import('@/components/insights/TimeAnalysisTab'), {
  ssr: false,
  loading,
})
const ExecutionTab = dynamic(() => import('@/components/insights/ExecutionTab'), {
  ssr: false,
  loading,
})

const warmTab = (tab: InsightsTab) => {
  const load =
    tab === 'overview'
      ? import('@/components/insights/OverviewTab')
      : tab === 'time'
        ? import('@/components/insights/TimeAnalysisTab')
        : import('@/components/insights/ExecutionTab')
  void load.catch(() => {})
}

const TABS: readonly { id: InsightsTab; label: string; icon: UiGlyphKey }[] = [
  { id: 'overview', label: '종합 현황', icon: 'insights' },
  { id: 'time', label: '시간 분석', icon: 'clock' },
  { id: 'execution', label: '실행력', icon: 'checkCircle' },
]

export default function InsightsClient() {
  const activeTab = useInsightsFilterStore((state) => state.activeTab)
  const setActiveTab = useInsightsFilterStore((state) => state.setActiveTab)

  return (
    <PageShell archetype="bento" className="min-h-full" innerClassName="flex flex-col gap-4 pb-10">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 space-y-0.5">
          <h1 className="font-display text-ct-page leading-[1.2] font-bold tracking-[-0.025em] text-[var(--ct-text-primary)] truncate">
            인사이트
          </h1>
          <p className="text-ct-meta text-[var(--ct-text-muted)] truncate">
            기간별 활동 투입 시간, 카테고리 비중, 할 일 실행력을 한눈에 확인합니다.
          </p>
        </div>

        <Tabs
          value={activeTab}
          onValueChange={(value) => {
            if (typeof value === 'string') {
              const nextTab = value as InsightsTab
              warmTab(nextTab)
              startTransition(() => setActiveTab(nextTab))
            }
          }}
          className="shrink-0"
        >
          <TabsList variant="segmented">
            {TABS.map((tab) => (
              <TabsTrigger
                key={tab.id}
                value={tab.id}
                onMouseEnter={() => warmTab(tab.id)}
                onFocus={() => warmTab(tab.id)}
              >
                <UiIcon name={tab.icon} size={13} />
                <span>{tab.label}</span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </header>

      {activeTab === 'overview' && <OverviewTab />}
      {activeTab === 'time' && <TimeAnalysisTab />}
      {activeTab === 'execution' && <ExecutionTab />}
    </PageShell>
  )
}
