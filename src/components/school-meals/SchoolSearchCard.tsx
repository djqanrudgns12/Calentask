'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { EmptyState, PanelHeader, SurfacePanel, SurfaceWell, UiIcon } from '@/components/system'
import { searchSchools, type SchoolInfo } from './neisUtils'

interface Props {
  onSelectSchool: (school: SchoolInfo) => void
}

export function SchoolSearchCard({ onSelectSchool }: Props) {
  const [keyword, setKeyword] = useState('')
  const [isSearching, setIsSearching] = useState(false)
  const [results, setResults] = useState<SchoolInfo[]>([])
  const [hasSearched, setHasSearched] = useState(false)

  const handleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault()
    if (!keyword.trim()) return

    setIsSearching(true)
    try {
      const data = await searchSchools(keyword)
      setResults(data)
      setHasSearched(true)
    } catch (error) {
      console.error(error)
      toast.error('학교 검색 중 오류가 발생했습니다.')
    } finally {
      setIsSearching(false)
    }
  }

  return (
    <SurfacePanel className="overflow-hidden border-0 rounded-none">
      <PanelHeader
        icon="school"
        title="내 학교 찾기"
        meta="NEIS 검색"
        className="pr-11 bg-[var(--ct-bg-sidebar)]"
      />

      <div className="p-4 sm:p-5 space-y-4">
        <p className="text-ct-control text-[var(--ct-text-secondary)]">
          급식 식단을 확인하고 싶은 학교 이름을 검색하세요.
        </p>

        <form onSubmit={handleSearch} className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <UiIcon
              name="search"
              size={14}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[var(--ct-text-muted)]"
            />
            <Input
              type="text"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="예: 서울초등학교, 부산중학교"
              className="h-9 pl-8"
              autoFocus
            />
          </div>
          <Button
            type="submit"
            variant="default"
            size="lg"
            disabled={isSearching || !keyword.trim()}
            className="whitespace-nowrap shrink-0"
          >
            {isSearching ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                검색 중
              </>
            ) : (
              '검색'
            )}
          </Button>
        </form>

        <SurfaceWell className="overflow-hidden">
          {isSearching ? (
            <div className="flex items-center justify-center gap-2 py-10 text-ct-control text-[var(--ct-text-muted)]">
              <Loader2 className="size-4 animate-spin text-[var(--ct-accent)]" />
              학교를 찾는 중입니다…
            </div>
          ) : results.length > 0 ? (
            <div className="max-h-[300px] overflow-y-auto divide-y divide-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)]">
              {results.map((school) => (
                <button
                  key={`${school.officeCode}-${school.schoolCode}`}
                  type="button"
                  onClick={() => onSelectSchool(school)}
                  className="group flex w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--ct-bg-hover)] cursor-pointer"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="min-w-0 truncate text-ct-body font-semibold text-[var(--ct-text-primary)] whitespace-nowrap">
                        {school.schoolName}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 text-ct-meta text-[var(--ct-text-muted)] min-w-0">
                      <UiIcon name="mapPin" size={13} className="shrink-0" />
                      <span className="truncate">{school.address || '주소 정보 없음'}</span>
                    </div>
                  </div>
                  <Badge variant="accent" className="shrink-0 whitespace-nowrap">
                    선택
                    <UiIcon name="chevronRight" size={11} />
                  </Badge>
                </button>
              ))}
            </div>
          ) : hasSearched ? (
            <EmptyState
              compact
              icon="search"
              title="검색 결과가 없습니다"
              description="학교 이름을 다시 확인한 뒤 검색해 주세요."
            />
          ) : (
            <EmptyState
              compact
              icon="school"
              title="학교명으로 검색하세요"
              description="전국 초·중·고·특수학교 급식 정보를 바로 연결합니다."
            />
          )}
        </SurfaceWell>
      </div>
    </SurfacePanel>
  )
}
