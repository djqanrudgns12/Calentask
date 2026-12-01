'use client'

import { useState } from 'react'
import Image from 'next/image'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { UiIcon } from '@/components/system'
import { useUserProfile } from '@/hooks/useCalendarQueries'
import { logout } from '@/app/actions/auth'
import { useCalendarStore } from '@/store/useCalendarStore'
import { useQueryClient } from '@tanstack/react-query'
import { useGlobalUIStore } from '@/store/useGlobalUIStore'
import { useInstallAction } from '@/components/pwa/useInstallAction'
import { APP_VERSION_LABEL } from '@/lib/appVersion'

export function ProfileDropdown({ onOpenSettings }: { onOpenSettings: () => void }) {
  const [isOpen, setIsOpen] = useState(false)
  const [failedAvatarUrl, setFailedAvatarUrl] = useState<string | null>(null)
  const { data: profile, isLoading } = useUserProfile()
  const resetStore = useCalendarStore(s => s.resetStore)
  const openShortcutsModal = useGlobalUIStore((s) => s.openShortcutsModal)
  const queryClient = useQueryClient()
  const { onInstallClick, GuideModals, isStandalone } = useInstallAction()

  const handleLogout = async () => {
    resetStore()
    queryClient.clear()
    await logout()
  }

  const fallbackInitial = profile?.full_name?.charAt(0) || 'U'
  const avatarUrl = profile?.avatar_url

  return (
    <>
      <Popover open={isOpen} onOpenChange={setIsOpen}>
        <PopoverTrigger
          className="inline-flex h-7 items-center gap-1.5 rounded-[var(--ct-radius-control)] border border-transparent px-1.5 hover:bg-[var(--ct-bg-hover)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ct-accent)] shrink-0"
          aria-label="사용자 메뉴"
        >
          <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[var(--ct-border-hairline)] bg-[var(--ct-cta-bg)] text-[11.5px] font-bold text-[var(--ct-cta-fg)] overflow-hidden">
            {isLoading ? (
              <span className="h-full w-full animate-pulse bg-[var(--ct-bg-subtle)]" />
            ) : avatarUrl && failedAvatarUrl !== avatarUrl ? (
              <Image
                src={`/avatars/${avatarUrl}`}
                alt="프로필 이미지"
                width={24}
                height={24}
                sizes="24px"
                className="h-full w-full object-cover"
                onError={() => setFailedAvatarUrl(avatarUrl)}
              />
            ) : (
              fallbackInitial
            )}
          </span>
          <UiIcon name="chevronDown" size={12} className="text-[var(--ct-text-muted)]" />
        </PopoverTrigger>

        <PopoverContent align="end" sideOffset={6} className="w-60 p-1.5">
          <div className="px-2.5 py-2 mb-1 border-b border-[var(--ct-border-hairline)]">
            {isLoading ? (
              <div className="space-y-1.5 animate-pulse">
                <div className="h-3.5 rounded bg-[var(--ct-bg-subtle)] w-2/3" />
                <div className="h-3 rounded bg-[var(--ct-bg-well)] w-1/2" />
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 min-w-0">
                <div className="flex flex-col min-w-0">
                  <span className="text-[13.5px] font-semibold text-[var(--ct-text-primary)] truncate">
                    {profile?.full_name || '사용자'}
                  </span>
                  <span className="text-[12px] text-[var(--ct-text-muted)] truncate">
                    @{profile?.username || 'user'}
                  </span>
                </div>
                <span className="shrink-0 rounded-[var(--ct-radius-control)] bg-[var(--ct-bg-well)] border border-[var(--ct-border-hairline)] px-1.5 py-0.5 font-mono text-[11.5px] text-[var(--ct-text-muted)] ct-tnum whitespace-nowrap">
                  {APP_VERSION_LABEL}
                </span>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-0.5">
            <button
              type="button"
              onClick={() => {
                setIsOpen(false)
                openShortcutsModal()
              }}
              className="flex w-full items-center gap-2 rounded-[var(--ct-radius-control)] px-2.5 py-1.5 text-[13px] font-medium text-[var(--ct-text-primary)] hover:bg-[var(--ct-bg-hover)] transition-colors text-left whitespace-nowrap"
            >
              <UiIcon name="key" size={14} className="text-[var(--ct-text-secondary)]" />
              <span className="flex-1">단축키 안내</span>
              <kbd className="font-mono text-[11px] text-[var(--ct-text-muted)]">?</kbd>
            </button>

            {!isStandalone && (
              <button
                type="button"
                onClick={() => {
                  setIsOpen(false)
                  onInstallClick()
                }}
                className="flex w-full items-center gap-2 rounded-[var(--ct-radius-control)] px-2.5 py-1.5 text-[13px] font-medium text-[var(--ct-accent)] hover:bg-[var(--ct-accent-soft)] transition-colors text-left whitespace-nowrap"
              >
                <UiIcon name="download" size={14} />
                <span>앱 설치</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setIsOpen(false)
                onOpenSettings()
              }}
              className="flex w-full items-center gap-2 rounded-[var(--ct-radius-control)] px-2.5 py-1.5 text-[13px] font-medium text-[var(--ct-text-primary)] hover:bg-[var(--ct-bg-hover)] transition-colors text-left whitespace-nowrap"
            >
              <UiIcon name="settings" size={14} className="text-[var(--ct-text-secondary)]" />
              <span>환경설정</span>
            </button>

            <div className="my-1 h-px bg-[var(--ct-border-hairline)]" />

            <button
              type="button"
              onClick={handleLogout}
              className="flex w-full items-center gap-2 rounded-[var(--ct-radius-control)] px-2.5 py-1.5 text-[13px] font-medium text-[var(--ct-danger)] hover:bg-[var(--ct-danger-soft)] transition-colors text-left whitespace-nowrap"
            >
              <UiIcon name="logout" size={14} />
              <span>로그아웃</span>
            </button>
          </div>
        </PopoverContent>
      </Popover>
      {GuideModals}
    </>
  )
}
