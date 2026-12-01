'use client'

import { useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  ConfirmAlertDialog,
  EmptyState,
  SurfacePanel,
  UiIcon,
} from '@/components/system'
import { getCategoryLeftStripStyle, normalizeCategoryColor } from '@/lib/colorTokens'
import { useActivityTemplates, useDeleteTemplate } from '@/hooks/useInsightsQueries'
import { useCategories } from '@/hooks/useCalendarQueries'
import type { ActivityTemplate } from '@/app/actions/insights'
import { TemplateFormDialog } from './TemplateFormDialog'

interface TemplateManagementSheetProps {
  isOpen: boolean
  onClose: () => void
}

export function TemplateManagementSheet({
  isOpen,
  onClose,
}: TemplateManagementSheetProps) {
  const { data: templates = [], isLoading } = useActivityTemplates()
  const { data: categories = [] } = useCategories()
  const { mutate: deleteTemplate } = useDeleteTemplate()

  const [isFormOpen, setIsFormOpen] = useState(false)
  const [editingTemplate, setEditingTemplate] = useState<ActivityTemplate | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; title: string } | null>(
    null,
  )

  const handleCreateNew = () => {
    setEditingTemplate(null)
    setIsFormOpen(true)
  }

  const handleEdit = (template: ActivityTemplate) => {
    setEditingTemplate(template)
    setIsFormOpen(true)
  }

  return (
    <>
      <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
        <DialogContent className="sm:max-w-[480px] p-0 overflow-hidden flex flex-col gap-0 h-[85vh] sm:h-[600px]">
          <DialogHeader className="px-5 py-4 pr-12 border-b border-[var(--ct-border-hairline)] bg-[var(--ct-bg-canvas)] shrink-0">
            <DialogTitle>템플릿 관리</DialogTitle>
            <DialogDescription>
              자주 하는 일정을 템플릿으로 저장해 빠르게 캘린더에 추가할 수 있습니다.
            </DialogDescription>
          </DialogHeader>

          <div className="flex-1 overflow-y-auto bg-[var(--ct-bg-well)] p-4 space-y-2.5">
            {isLoading ? (
              <div className="flex items-center justify-center py-12 gap-2 text-[var(--ct-text-muted)]">
                <Loader2 className="size-4 animate-spin text-[var(--ct-accent)]" />
                <span className="text-[13px] font-medium">불러오는 중…</span>
              </div>
            ) : templates.length === 0 ? (
              <SurfacePanel>
                <EmptyState
                  spot="empty-calendar"
                  compact
                  title="템플릿이 없습니다"
                  description="첫 번째 빠른 일정 템플릿을 추가해 보세요."
                  action={
                    <Button
                      type="button"
                      variant="default"
                      size="sm"
                      onClick={handleCreateNew}
                      className="whitespace-nowrap"
                    >
                      <UiIcon name="plus" size={13} />
                      <span>새 템플릿 추가</span>
                    </Button>
                  }
                />
              </SurfacePanel>
            ) : (
              templates.map((template) => {
                const templateCatIds =
                  template.category_ids ||
                  (template.category_id ? [template.category_id] : [])
                const templateCats = templateCatIds
                  .map((id) => categories.find((c) => c.id === id))
                  .filter(Boolean)
                const safeColor = normalizeCategoryColor(
                  template.hex_color || templateCats[0]?.hex_color,
                )

                return (
                  <SurfacePanel
                    key={template.id}
                    style={getCategoryLeftStripStyle(safeColor)}
                    className="group flex items-center justify-between gap-3 border-l-[3px] px-3.5 py-3 transition-colors hover:bg-[var(--ct-bg-hover)]"
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span
                        className="size-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: safeColor }}
                      />
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[13.5px] font-semibold text-[var(--ct-text-primary)] truncate">
                            {template.title}
                          </span>
                          {template.custom_unit_enabled && (
                            <Badge
                              variant="accent"
                              className="ct-tnum whitespace-nowrap shrink-0"
                            >
                              {template.custom_unit_minutes}분/1차시
                            </Badge>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 text-[11.5px] text-[var(--ct-text-muted)] ct-tnum min-w-0">
                          <span className="truncate">
                            {templateCats.map((c) => c?.name).join(', ') || '미분류'}
                          </span>
                          <span>·</span>
                          <span className="inline-flex items-center gap-1 whitespace-nowrap shrink-0">
                            <UiIcon name="clock" size={11} />
                            {template.duration_minutes}분
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`${template.title} 편집`}
                        onClick={() => handleEdit(template)}
                        className="text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]"
                      >
                        <UiIcon name="edit" size={14} />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`${template.title} 삭제`}
                        onClick={() =>
                          setDeleteTarget({ id: template.id, title: template.title })
                        }
                        className="text-[var(--ct-text-muted)] hover:text-[var(--ct-danger)] hover:bg-[var(--ct-danger-soft)]"
                      >
                        <UiIcon name="trash" size={14} />
                      </Button>
                    </div>
                  </SurfacePanel>
                )
              })
            )}
          </div>

          <DialogFooter className="mx-0 mb-0 shrink-0">
            <Button
              type="button"
              variant="default"
              onClick={handleCreateNew}
              className="w-full whitespace-nowrap"
            >
              <UiIcon name="plus" size={14} />
              <span>새 템플릿 추가</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <TemplateFormDialog
        isOpen={isFormOpen}
        onClose={() => setIsFormOpen(false)}
        editingTemplate={editingTemplate}
      />

      <ConfirmAlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
        title="템플릿 삭제"
        description={
          deleteTarget
            ? `'${deleteTarget.title}' 템플릿을 삭제하시겠습니까?`
            : undefined
        }
        confirmLabel="삭제"
        destructive
        onConfirm={() => {
          if (!deleteTarget) return
          const id = deleteTarget.id
          setDeleteTarget(null)
          deleteTemplate(id)
          toast.success('템플릿을 삭제했습니다.')
        }}
      />
    </>
  )
}
