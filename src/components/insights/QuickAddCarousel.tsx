'use client'

import { useState } from 'react'
import dynamic from 'next/dynamic'
import { toast } from 'sonner'
import type { ActivityTemplate } from '@/app/actions/insights'
import { getCategoryTintVars, normalizeCategoryColor } from '@/lib/colorTokens'
import { PanelHeader, SurfacePanel, UiIcon } from '@/components/system'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'

const TemplateFormDialog = dynamic(
  () => import('./TemplateFormDialog').then((m) => m.TemplateFormDialog),
  { ssr: false },
)
const TemplateManagementSheet = dynamic(
  () => import('./TemplateManagementSheet').then((m) => m.TemplateManagementSheet),
  { ssr: false },
)

export default function QuickAddCarousel({ templates }: { templates: ActivityTemplate[] }) {
  const [selectedTemplate, setSelectedTemplate] = useState<ActivityTemplate | null>(null)
  const [isPopupOpen, setIsPopupOpen] = useState(false)
  const [isManagementOpen, setIsManagementOpen] = useState(false)

  const handleChipClick = (template: ActivityTemplate) => {
    setSelectedTemplate(template)
    setIsPopupOpen(true)
  }

  const handleSuccess = () => {
    toast.success('캘린더에 일정이 추가되었습니다.')
  }

  return (
    <SurfacePanel className="overflow-hidden">
      <PanelHeader
        icon="templates"
        title="빠른 일정 등록"
        meta={templates.length > 0 ? `${templates.length}개` : undefined}
        actions={
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => setIsManagementOpen(true)}
            className="whitespace-nowrap shrink-0"
          >
            <UiIcon name="sliders" size={12} />
            <span>관리</span>
          </Button>
        }
      />

      <div className="p-3.5">
        {templates && templates.length > 0 ? (
          <div className="flex overflow-x-auto gap-2 pb-1 hide-scrollbar overscroll-x-contain touch-pan-x">
            {templates.map((item) => {
              const safeColor = normalizeCategoryColor(item.hex_color)
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleChipClick(item)}
                  style={getCategoryTintVars(safeColor)}
                  className="inline-flex h-9 items-center gap-2 rounded-[var(--ct-radius-pill)] border border-[var(--item-border-soft)] bg-[var(--item-bg-soft)] pl-3 pr-2.5 text-ct-control font-semibold text-[var(--ct-text-primary)] whitespace-nowrap shrink-0 transition-opacity hover:opacity-85 cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-[var(--ct-accent)]"
                >
                  <span
                    className="size-2 rounded-full shrink-0"
                    style={{ backgroundColor: safeColor }}
                  />
                  <span className="max-w-[160px] truncate">{item.title}</span>
                  <Badge variant="neutral" className="ct-tnum whitespace-nowrap shrink-0">
                    {item.duration_minutes}분
                  </Badge>
                </button>
              )
            })}
          </div>
        ) : (
          <div className="flex items-center justify-between gap-3 rounded-[var(--ct-radius-card)] border border-dashed border-[var(--ct-border-strong)] bg-[var(--ct-bg-well)] px-3.5 py-2.5">
            <span className="text-ct-meta font-medium text-[var(--ct-text-muted)]">
              자주 쓰는 일정을 템플릿으로 등록해 1초 만에 추가하세요.
            </span>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => setIsManagementOpen(true)}
              className="whitespace-nowrap shrink-0"
            >
              <UiIcon name="plus" size={12} />
              <span>템플릿 추가</span>
            </Button>
          </div>
        )}
      </div>

      {isPopupOpen && (
        <TemplateFormDialog
          isOpen={isPopupOpen}
          onClose={() => setIsPopupOpen(false)}
          editingTemplate={selectedTemplate}
          mode="quick-add"
          onQuickAddSuccess={handleSuccess}
        />
      )}

      {isManagementOpen && (
        <TemplateManagementSheet
          isOpen={isManagementOpen}
          onClose={() => setIsManagementOpen(false)}
        />
      )}
    </SurfacePanel>
  )
}
