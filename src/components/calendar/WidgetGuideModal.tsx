'use client'

import { useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { cn } from '@/lib/utils'
import { MacIcon, UiIcon, type UiGlyphKey } from '@/components/system'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { SEQUOIA_CATEGORY_SWATCHES } from '@/config/palette'
import type { SyncMode } from '@/app/actions/syncIntegrations'

type GuideType = 'ios' | 'android' | 'desktop' | null
type GuideMockupSpec = {
  kind: 'setup' | 'warning' | 'ios' | 'android' | 'desktop'
  step: number
}

interface GuideStep {
  title: string
  content: string
  mockup: GuideMockupSpec
}

interface Props {
  type: GuideType
  syncMode?: SyncMode
  isOpen: boolean
  onClose: () => void
}

const SWATCH_HEX = Object.fromEntries(SEQUOIA_CATEGORY_SWATCHES.map((s) => [s.id, s.hex]))

function buildGuideSteps(
  platform: 'ios' | 'android' | 'desktop',
  mode: SyncMode,
): {
  icon: UiGlyphKey
  title: string
  steps: GuideStep[]
} {
  const effectiveMode =
    mode === 'naver_direct' ? 'naver_direct' : mode === 'both' ? 'both' : 'google_only'

  const installStep: GuideStep = {
    title: '네이버 캘린더 앱을 설치해 주세요',
    content:
      platform === 'desktop'
        ? '스마트폰(iPhone 또는 Android)이나 PC 브라우저에서 **네이버 캘린더**를 엽니다.\n\n**같은 네이버 아이디로 로그인**해 주세요.\n\n*이미 로그인되어 있다면 다음 단계로 넘어가셔도 됩니다.*'
        : 'App Store 또는 Play Store에서 **네이버 캘린더**를 검색하여 설치합니다.\n\n설치가 완료되면 앱을 열고 **네이버 아이디로 로그인**해 주세요.\n\n*이미 설치되어 있다면 이 단계는 건너뛰셔도 됩니다.*',
    mockup: { kind: 'setup', step: 0 },
  }

  const setupSteps: GuideStep[] =
    effectiveMode === 'naver_direct'
      ? [
          installStep,
          {
            title: 'Calentask 연동 일정이 바로 표시됩니다',
            content:
              '네이버 캘린더가 **Calentask에 직접 연동**되어 있으므로 별도의 Google 계정을 추가할 필요가 없습니다.\n\n네이버 캘린더 앱을 아래로 당겨 새로고침한 뒤, 보이지 않으면 좌측 상단 **메뉴(≡)** 에서 **연동된 캘린더 체크박스**가 켜져 있는지 확인해 주세요.\n\n*일정이 보이면 바로 위젯을 배치할 수 있습니다.*',
            mockup: { kind: 'setup', step: 2 },
          },
        ]
      : effectiveMode === 'both'
        ? [
            installStep,
            {
              title: '주의: 네이버 앱에 Google 계정을 추가하지 마세요',
              content:
                'Calentask가 **Google**과 **네이버**에 각각 직접 동기화하고 있습니다.\n\n네이버 캘린더 앱에 Google 계정까지 구독 연결하면 같은 일정이 **2개씩 중복 표시**될 수 있습니다.\n\n*이미 네이버 앱에 Google 계정이 연결되어 있다면 [설정 → 외부 캘린더]에서 해제해 주세요.*',
              mockup: { kind: 'warning', step: 0 },
            },
            {
              title: '네이버 앱에서 일정을 확인해 주세요',
              content:
                '네이버 캘린더 앱을 열고 아래로 당겨 새로고침한 뒤, 좌측 상단 **메뉴(≡)** 에서 **연동 캘린더 체크박스**가 선택되어 있는지 확인해 주세요.\n\n*일정이 중복 없이 보이면 위젯 설정 준비가 완료되었습니다.*',
              mockup: { kind: 'setup', step: 2 },
            },
          ]
        : [
            installStep,
            {
              title: '구글 캘린더와 연결해 주세요',
              content:
                '네이버 캘린더 앱에서 아래 순서대로 진행해 주세요.\n\n1. 왼쪽 상단 **메뉴** 아이콘을 누릅니다.\n2. 메뉴 하단의 **설정**을 누릅니다.\n3. **캘린더 계정 추가하기**를 누릅니다.\n4. 목록에서 **Google**을 선택합니다.\n5. Calentask에 연동한 **동일한 구글 계정**으로 로그인합니다.\n\n*반드시 Calentask에 연결한 구글 계정과 같은 계정으로 로그인하셔야 합니다.*',
              mockup: { kind: 'setup', step: 1 },
            },
            {
              title: '일정이 표시되는지 확인해 주세요',
              content:
                '연동이 완료되면 네이버 캘린더 앱으로 돌아가 주세요.\nCalentask에서 등록한 일정이 네이버 캘린더에 표시되어야 합니다.\n\n첫 동기화에는 **1~2분 정도** 걸릴 수 있으니, 잠시 기다린 뒤 앱을 아래로 당겨 새로고침해 보세요.\n\n*일정이 보이면 연동이 완료된 것입니다.*',
              mockup: { kind: 'setup', step: 2 },
            },
          ]

  if (platform === 'ios') {
    const calendarPickPhrase =
      effectiveMode === 'naver_direct'
        ? '**Calentask와 연동한 네이버 캘린더**'
        : '**구글 연동 캘린더(Calentask)**'
    return {
      icon: 'panelLeft',
      title: 'iOS 위젯 연동 가이드',
      steps: [
        ...setupSteps,
        {
          title: '홈 화면을 편집 모드로 전환해 주세요',
          content:
            '아이폰 홈 화면에서 **아이콘이 없는 빈 공간**을 **2초 정도 길게** 눌러 주세요.\n\n앱 아이콘들이 흔들리기 시작하면 편집 모드에 진입한 것입니다.\n화면 왼쪽 상단에 나타나는 **[+] 버튼**을 눌러 주세요.',
          mockup: { kind: 'ios', step: 0 },
        },
        {
          title: "위젯 목록에서 '네이버 캘린더'를 찾아 주세요",
          content:
            "위젯 갤러리가 열리면 상단 **검색창**에 **'네이버 캘린더'**라고 입력합니다.\n\n검색 결과에서 **네이버 캘린더** 앱을 선택하면 사용 가능한 위젯 목록이 나타납니다.",
          mockup: { kind: 'ios', step: 1 },
        },
        {
          title: '마음에 드는 위젯을 골라 주세요',
          content:
            '좌우로 넘기면서 원하는 형태를 선택해 주세요.\n\n• **목록형** — 오늘의 일정 리스트\n• **미니 달력** — 작은 월간 달력\n• **달력형** — 큰 월간 달력 + 일정 표시\n• **D-day** — 남은 일수 표시',
          mockup: { kind: 'ios', step: 2 },
        },
        {
          title: '위젯을 배치하고 캘린더를 선택해 주세요',
          content: `위젯이 홈 화면에 추가되었습니다.\n원하는 위치로 **끌어서 이동**시켜 주세요.\n\n1. 추가한 위젯을 **길게 누릅니다**.\n2. 메뉴에서 **위젯 편집**을 선택합니다.\n3. 표시할 캘린더 목록에서 ${calendarPickPhrase}를 체크합니다.\n\n*이제 홈 화면에서 바로 일정을 확인할 수 있습니다.*`,
          mockup: { kind: 'ios', step: 3 },
        },
      ],
    }
  }

  if (platform === 'android') {
    return {
      icon: 'panelLeft',
      title: 'Android 위젯 연동 가이드',
      steps: [
        ...setupSteps,
        {
          title: '홈 화면에서 위젯 메뉴를 열어 주세요',
          content:
            '스마트폰 홈 화면에서 **아이콘이 없는 빈 공간**을 **2초 정도 길게** 눌러 주세요.\n\n화면 하단에 메뉴가 나타나면 **위젯** 버튼을 눌러 주세요.',
          mockup: { kind: 'android', step: 0 },
        },
        {
          title: '네이버 캘린더 위젯을 찾아 주세요',
          content:
            "위젯 목록이 열리면 아래로 스크롤하거나 검색창에 **'네이버 캘린더'**를 입력하고 터치합니다.",
          mockup: { kind: 'android', step: 1 },
        },
        {
          title: '위젯을 홈 화면에 배치해 주세요',
          content:
            '원하는 위젯 스타일을 선택한 뒤 **길게 눌러서 홈 화면**으로 끌어다 놓으세요.\n\n*가장 추천하는 크기는 **월별 달력 (4×4)**입니다.*',
          mockup: { kind: 'android', step: 2 },
        },
        {
          title: '위젯의 디자인을 꾸며 보세요',
          content:
            '**스타일** — 기본형, 라이트, 유리, 다크 등\n**투명도** — 0%~100% 조절\n\n설정이 끝나면 **확인** 버튼을 눌러 완료해 주세요.\n\n*이제 홈 화면에서 바로 일정을 확인할 수 있습니다.*',
          mockup: { kind: 'android', step: 3 },
        },
      ],
    }
  }

  return {
    icon: 'monitor',
    title: '데스크톱 연동 가이드',
    steps: [
      ...setupSteps,
      {
        title: '컴퓨터에서 네이버 캘린더를 열어 주세요',
        content:
          '컴퓨터에서 **Chrome** 또는 **Edge** 브라우저를 실행하고 주소창에 **calendar.naver.com**을 입력한 뒤 로그인해 주세요.',
        mockup: { kind: 'desktop', step: 0 },
      },
      {
        title: "네이버 캘린더를 '앱'으로 설치해 주세요",
        content:
          '브라우저 오른쪽 상단의 **더보기 메뉴**를 눌러 **페이지를 앱으로 설치**를 선택해 주세요.',
        mockup: { kind: 'desktop', step: 1 },
      },
      {
        title: '바탕화면에 아이콘이 생겼는지 확인해 주세요',
        content:
          '설치가 완료되면 바탕화면(또는 Launchpad/시작 메뉴)에 **네이버 캘린더 아이콘**이 생성됩니다.',
        mockup: { kind: 'desktop', step: 2 },
      },
      {
        title: '자주 쓰려면 고정해 두세요',
        content:
          '작업 표시줄이나 Dock에 고정해 두면 클릭 한 번으로 일정을 확인할 수 있습니다.',
        mockup: { kind: 'desktop', step: 3 },
      },
    ],
  }
}

function PhoneFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative w-[252px] h-[492px] rounded-[2.6rem] p-2 bg-[var(--ct-cta-bg)] border-2 border-[var(--ct-border-strong)] shadow-[var(--ct-shadow-modal)] flex flex-col mx-auto overflow-hidden">
      <div className="absolute top-3 left-1/2 -translate-x-1/2 w-16 h-4 bg-[var(--ct-cta-bg)] rounded-full z-30 border border-[var(--ct-border-hairline)]" />
      <div className="relative flex-1 bg-[var(--ct-bg-canvas)] rounded-[2.1rem] overflow-hidden flex flex-col">
        {children}
      </div>
    </div>
  )
}

const NaverCalendarDuplicateWarningMockup = () => (
  <PhoneFrame>
    <div className="h-16 bg-[var(--ct-success)] flex items-end px-4 pb-2.5">
      <span className="text-[var(--ct-accent-fg)] font-semibold text-[12.5px] whitespace-nowrap">
        외부 캘린더 설정
      </span>
    </div>
    <div className="flex-1 p-4 flex flex-col justify-center gap-3">
      <div className="rounded-[var(--ct-radius-card)] bg-[var(--ct-warning-soft)] border border-[var(--ct-border-hairline)] p-3.5 text-center space-y-1.5">
        <div className="size-8 rounded-full bg-[var(--ct-bg-canvas)] text-[var(--ct-warning)] flex items-center justify-center mx-auto border border-[var(--ct-border-hairline)]">
          <UiIcon name="alert" size={16} />
        </div>
        <p className="text-[12px] font-semibold text-[var(--ct-text-primary)]">
          Google 구독 중복 주의
        </p>
        <p className="text-[11px] text-[var(--ct-text-secondary)] leading-relaxed">
          Calentask가 Google과 네이버 양쪽에 직접 동기화하고 있어요.
        </p>
      </div>
      <div className="rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-danger-soft)] px-3 py-2 flex items-center justify-between gap-2">
        <span className="text-[11.5px] font-semibold text-[var(--ct-text-primary)] truncate min-w-0">
          Google 계정 구독
        </span>
        <Badge variant="danger" className="whitespace-nowrap shrink-0">해제 필요</Badge>
      </div>
      <div className="rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-success-soft)] px-3 py-2 flex items-center justify-between gap-2">
        <span className="text-[11.5px] font-semibold text-[var(--ct-text-primary)] truncate min-w-0">
          네이버 직접 연동
        </span>
        <Badge variant="success" className="whitespace-nowrap shrink-0">사용 중</Badge>
      </div>
    </div>
  </PhoneFrame>
)

const NaverCalendarSetupMockup = ({ step }: { step: number }) => (
  <PhoneFrame>
    <div className="h-16 bg-[var(--ct-success)] flex items-end px-4 pb-2.5">
      <span className="text-[var(--ct-accent-fg)] font-semibold text-[12.5px] whitespace-nowrap">
        네이버 캘린더
      </span>
    </div>

    <AnimatePresence mode="wait">
      {step === 0 && (
        <motion.div
          key="setup-0"
          initial={{ opacity: 0, scale: 0.94 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.94 }}
          className="flex-1 flex flex-col items-center justify-center gap-4 px-5"
        >
          <div className="size-20 rounded-[var(--ct-radius-panel)] bg-[var(--ct-bg-well)] border border-[var(--ct-border-hairline)] shadow-[var(--ct-shadow-xs)] flex items-center justify-center">
            <MacIcon kind="naver" size={52} alt="네이버 캘린더" />
          </div>
          <div className="text-center">
            <p className="font-semibold text-[var(--ct-text-primary)] text-[13.5px]">네이버 캘린더</p>
            <p className="text-[11px] text-[var(--ct-text-muted)] mt-0.5">NAVER Corp.</p>
          </div>
          <motion.div
            animate={{ scale: [1, 1.04, 1] }}
            transition={{ repeat: Infinity, duration: 2, ease: 'easeInOut' }}
            className="px-7 py-2 bg-[var(--ct-success)] rounded-full text-[var(--ct-accent-fg)] text-[11.5px] font-semibold whitespace-nowrap"
          >
            설치
          </motion.div>
        </motion.div>
      )}

      {step === 1 && (
        <motion.div
          key="setup-1"
          initial={{ opacity: 0, x: 24 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -24 }}
          className="flex-1 flex flex-col px-4 pt-4 gap-2.5"
        >
          <div className="flex items-center gap-2 mb-1">
            <UiIcon name="chevronLeft" size={14} className="text-[var(--ct-text-muted)]" />
            <span className="text-[12px] font-semibold text-[var(--ct-text-primary)]">설정</span>
          </div>

          <div className="w-full h-7 bg-[var(--ct-bg-well)] rounded-[var(--ct-radius-control)] px-2.5 flex items-center border border-[var(--ct-border-hairline)]">
            <span className="text-[11px] text-[var(--ct-text-muted)]">알림 설정</span>
          </div>
          <div className="w-full h-7 bg-[var(--ct-bg-well)] rounded-[var(--ct-radius-control)] px-2.5 flex items-center border border-[var(--ct-border-hairline)]">
            <span className="text-[11px] text-[var(--ct-text-muted)]">디스플레이</span>
          </div>

          <div className="w-full h-9 bg-[var(--ct-success-soft)] border border-[var(--ct-success)] rounded-[var(--ct-radius-control)] px-2.5 flex items-center gap-1.5">
            <UiIcon name="calendarPlus" size={13} className="text-[var(--ct-success)]" />
            <span className="text-[11.5px] font-semibold text-[var(--ct-success)] whitespace-nowrap">
              캘린더 계정 추가하기
            </span>
          </div>

          <div className="mt-1 space-y-2">
            <div className="w-full h-11 bg-[var(--ct-bg-canvas)] border border-[var(--ct-accent)] rounded-[var(--ct-radius-card)] px-2.5 flex items-center gap-2.5 shadow-[var(--ct-shadow-xs)]">
              <MacIcon kind="google" size={24} alt="Google" />
              <span className="text-[11.5px] font-semibold text-[var(--ct-text-primary)]">Google</span>
              <span className="ml-auto size-4 rounded-full bg-[var(--ct-accent)] text-[var(--ct-accent-fg)] flex items-center justify-center">
                <UiIcon name="check" size={10} />
              </span>
            </div>
            <div className="w-full h-9 bg-[var(--ct-bg-well)] rounded-[var(--ct-radius-card)] px-2.5 flex items-center gap-2.5 border border-[var(--ct-border-hairline)]">
              <div className="size-5 bg-[var(--ct-bg-subtle)] rounded-full" />
              <span className="text-[11px] text-[var(--ct-text-muted)]">Apple</span>
            </div>
          </div>
        </motion.div>
      )}

      {step === 2 && (
        <motion.div
          key="setup-2"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="flex-1 flex flex-col px-3 pt-3"
        >
          <div className="flex items-center justify-between px-1.5 mb-2">
            <span className="text-[11.5px] font-semibold text-[var(--ct-text-primary)] ct-tnum">
              2026년 6월
            </span>
            <div className="flex gap-1">
              <div className="size-3.5 rounded bg-[var(--ct-bg-well)]" />
              <div className="size-3.5 rounded bg-[var(--ct-bg-well)]" />
            </div>
          </div>
          <div className="grid grid-cols-7 gap-1 px-1 mb-1">
            {['일', '월', '화', '수', '목', '금', '토'].map((d) => (
              <div
                key={d}
                className={cn(
                  'text-[11px] text-center font-semibold leading-tight',
                  d === '일'
                    ? 'text-[var(--ct-danger)]'
                    : d === '토'
                      ? 'text-[var(--ct-accent)]'
                      : 'text-[var(--ct-text-muted)]',
                )}
              >
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1 px-1">
            {[...Array(28)].map((_, i) => (
              <div
                key={i}
                className={cn(
                  'aspect-square flex items-center justify-center text-[11px] leading-none rounded ct-tnum',
                  i === 21
                    ? 'bg-[var(--ct-success)] text-[var(--ct-accent-fg)] font-bold'
                    : 'text-[var(--ct-text-secondary)]',
                )}
              >
                {i + 1}
              </div>
            ))}
          </div>

          <div className="mt-2.5 space-y-1.5 px-1">
            {[
              { hex: SWATCH_HEX.cobalt, text: '팀 미팅', time: '10:00' },
              { hex: SWATCH_HEX.eucalyptus, text: '점심 약속', time: '12:30' },
              { hex: SWATCH_HEX.violet, text: '기획 리뷰', time: '15:00' },
            ].map((item) => (
              <div
                key={item.text}
                className="flex items-center gap-2 px-2 py-1.5 bg-[var(--ct-bg-well)] rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)]"
              >
                <div className="w-1 h-4 rounded-full shrink-0" style={{ backgroundColor: item.hex }} />
                <div className="min-w-0 flex-1 flex items-center justify-between gap-2">
                  <p className="text-[11px] font-semibold text-[var(--ct-text-primary)] truncate">
                    {item.text}
                  </p>
                  <p className="text-[11px] text-[var(--ct-text-muted)] ct-tnum shrink-0">
                    {item.time}
                  </p>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-3 mx-auto px-3.5 py-1 bg-[var(--ct-success)] rounded-full flex items-center gap-1 text-[var(--ct-accent-fg)] whitespace-nowrap shrink-0">
            <UiIcon name="check" size={11} />
            <span className="text-[11px] font-semibold">동기화 완료</span>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  </PhoneFrame>
)

const IPhoneMockup = ({ step }: { step: number }) => (
  <PhoneFrame>
    <div className="relative flex-1 bg-[var(--ct-bg-sidebar)] pt-9 px-3 pb-4 flex flex-col">
      <AnimatePresence mode="wait">
        {step === 0 && (
          <motion.div
            key="ios-0"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="flex-1 relative"
          >
            <motion.div
              animate={{ scale: [1, 1.2, 1] }}
              transition={{ repeat: Infinity, duration: 1.5 }}
              className="absolute top-0 left-1 size-6 bg-[var(--ct-bg-elevated)] border border-[var(--ct-border-strong)] rounded-full flex items-center justify-center z-10 text-[var(--ct-text-primary)]"
            >
              <UiIcon name="plus" size={12} />
            </motion.div>

            <div className="grid grid-cols-4 gap-2.5 mt-9">
              {[...Array(16)].map((_, i) => {
                const sw = SEQUOIA_CATEGORY_SWATCHES[i % SEQUOIA_CATEGORY_SWATCHES.length]
                return (
                  <motion.div
                    key={i}
                    animate={{ rotate: [-1.5, 1.5, -1.5] }}
                    transition={{ repeat: Infinity, duration: 0.2, delay: i * 0.03 }}
                    className="relative"
                  >
                    <div
                      className="size-10 rounded-[10px] border border-[var(--ct-border-hairline)] opacity-85"
                      style={{ backgroundColor: sw.hex }}
                    />
                  </motion.div>
                )
              })}
            </div>
          </motion.div>
        )}

        {step === 1 && (
          <motion.div
            key="ios-1"
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="flex-1 flex flex-col gap-3"
          >
            <div className="text-center text-[12px] font-semibold text-[var(--ct-text-primary)] mt-1">
              위젯 검색
            </div>
            <div className="w-full h-8 bg-[var(--ct-bg-canvas)] rounded-[var(--ct-radius-control)] px-2.5 flex items-center gap-1.5 border border-[var(--ct-border-hairline)]">
              <UiIcon name="search" size={12} className="text-[var(--ct-text-muted)]" />
              <span className="text-[11.5px] font-medium text-[var(--ct-text-primary)]">
                네이버 캘린더
              </span>
            </div>
            <div className="bg-[var(--ct-bg-canvas)] rounded-[var(--ct-radius-card)] p-3 border border-[var(--ct-border-hairline)] flex items-center gap-2.5">
              <MacIcon kind="naver" size={34} alt="네이버 캘린더" />
              <div className="min-w-0">
                <p className="text-[11.5px] font-semibold text-[var(--ct-text-primary)] truncate">
                  네이버 캘린더
                </p>
                <p className="text-[11px] text-[var(--ct-text-muted)]">캘린더 · 위젯</p>
              </div>
            </div>
          </motion.div>
        )}

        {step === 2 && (
          <motion.div
            key="ios-2"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="flex-1 flex flex-col items-center justify-center gap-4"
          >
            <p className="text-[11.5px] font-semibold text-[var(--ct-text-muted)]">위젯 크기 선택</p>
            <div className="flex gap-2 items-center justify-center w-full">
              <div className="w-16 h-[72px] bg-[var(--ct-bg-canvas)] rounded-[var(--ct-radius-card)] p-2 flex flex-col items-center justify-center border border-[var(--ct-border-hairline)] shrink-0">
                <div className="text-[15px] font-bold text-[var(--ct-success)] ct-tnum leading-tight">
                  22
                </div>
                <div className="text-[11px] text-[var(--ct-text-muted)] whitespace-nowrap">오늘</div>
              </div>
              <div className="w-[146px] min-h-[128px] bg-[var(--ct-bg-canvas)] rounded-[var(--ct-radius-card)] p-2 flex flex-col border-2 border-[var(--ct-success)] shrink-0 relative">
                <span className="absolute -top-2.5 right-2 px-1.5 py-0.5 bg-[var(--ct-success)] rounded-full text-[11px] leading-none font-semibold text-[var(--ct-accent-fg)] whitespace-nowrap">
                  추천
                </span>
                <div className="text-[11px] font-semibold text-[var(--ct-text-secondary)] mb-1 ct-tnum">
                  2026.06
                </div>
                <div className="grid grid-cols-7 gap-x-0.5 gap-y-1 flex-1">
                  {[...Array(28)].map((_, i) => (
                    <div
                      key={i}
                      className={cn(
                        'flex items-center justify-center text-[11px] leading-none tracking-tighter ct-tnum',
                        i === 21
                          ? 'bg-[var(--ct-success)] text-[var(--ct-accent-fg)] rounded-sm font-bold'
                          : 'text-[var(--ct-text-muted)]',
                      )}
                    >
                      {i + 1}
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <div className="px-5 py-1.5 bg-[var(--ct-success)] rounded-full text-[var(--ct-accent-fg)] text-[11.5px] font-semibold whitespace-nowrap">
              위젯 추가
            </div>
          </motion.div>
        )}

        {step === 3 && (
          <motion.div
            key="ios-3"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="flex-1 flex flex-col items-center pt-3 gap-3"
          >
            <div className="w-[196px] bg-[var(--ct-bg-canvas)] rounded-[var(--ct-radius-card)] p-2.5 border border-[var(--ct-border-hairline)] shadow-[var(--ct-shadow-xs)]">
              <div className="flex justify-between items-center mb-1.5">
                <span className="text-[11px] font-semibold text-[var(--ct-text-primary)] ct-tnum">
                  2026년 6월
                </span>
                <div className="size-2.5 bg-[var(--ct-success)] rounded-full" />
              </div>
              <div className="grid grid-cols-7 gap-y-1 mb-2">
                {[...Array(28)].map((_, i) => (
                  <div
                    key={i}
                    className={cn(
                      'text-[11px] leading-tight tracking-tighter text-center ct-tnum',
                      i === 21
                        ? 'bg-[var(--ct-success)] text-[var(--ct-accent-fg)] rounded-sm font-bold'
                        : 'text-[var(--ct-text-muted)]',
                    )}
                  >
                    {i + 1}
                  </div>
                ))}
              </div>
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <div className="w-1 h-3 rounded-full shrink-0" style={{ backgroundColor: SWATCH_HEX.cobalt }} />
                  <span className="text-[11px] text-[var(--ct-text-secondary)] truncate">
                    팀 미팅 10:00
                  </span>
                </div>
                <div className="flex items-center gap-1.5 min-w-0">
                  <div
                    className="w-1 h-3 rounded-full shrink-0"
                    style={{ backgroundColor: SWATCH_HEX.eucalyptus }}
                  />
                  <span className="text-[11px] text-[var(--ct-text-secondary)] truncate">
                    점심 약속 12:30
                  </span>
                </div>
              </div>
            </div>

            <div className="px-3.5 py-1 bg-[var(--ct-accent)] rounded-full text-[11px] font-semibold text-[var(--ct-accent-fg)] flex items-center gap-1 whitespace-nowrap">
              <UiIcon name="check" size={11} />
              설정 완료
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  </PhoneFrame>
)

const AndroidMockup = ({ step }: { step: number }) => (
  <PhoneFrame>
    <div className="relative flex-1 bg-[var(--ct-bg-sidebar)] pt-9 px-3 pb-4 flex flex-col">
      <AnimatePresence mode="wait">
        {step === 0 && (
          <motion.div
            key="android-0"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="flex-1 relative"
          >
            <div className="grid grid-cols-4 gap-2.5 mt-3 opacity-60">
              {[...Array(12)].map((_, i) => (
                <div
                  key={i}
                  className="size-10 rounded-[10px] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)]"
                />
              ))}
            </div>
            <div className="absolute bottom-0 inset-x-0 bg-[var(--ct-bg-canvas)] rounded-t-[var(--ct-radius-panel)] p-4 border-t border-[var(--ct-border-hairline)]">
              <div className="w-8 h-1 bg-[var(--ct-border-strong)] rounded-full mx-auto mb-3" />
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="flex flex-col items-center gap-1.5">
                  <div className="size-9 rounded-full bg-[var(--ct-bg-well)] border border-[var(--ct-border-hairline)] flex items-center justify-center text-[var(--ct-text-muted)]">
                    <UiIcon name="home" size={14} />
                  </div>
                  <span className="text-[11px] text-[var(--ct-text-muted)] whitespace-nowrap">
                    홈 화면
                  </span>
                </div>
                <div className="flex flex-col items-center gap-1.5">
                  <div className="size-9 rounded-full bg-[var(--ct-success-soft)] border border-[var(--ct-success)] flex items-center justify-center text-[var(--ct-success)]">
                    <UiIcon name="grid" size={14} />
                  </div>
                  <span className="text-[11px] font-semibold text-[var(--ct-text-primary)] whitespace-nowrap">
                    위젯
                  </span>
                </div>
                <div className="flex flex-col items-center gap-1.5">
                  <div className="size-9 rounded-full bg-[var(--ct-bg-well)] border border-[var(--ct-border-hairline)] flex items-center justify-center text-[var(--ct-text-muted)]">
                    <UiIcon name="settings" size={14} />
                  </div>
                  <span className="text-[11px] text-[var(--ct-text-muted)] whitespace-nowrap">
                    배경화면
                  </span>
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {step === 1 && (
          <motion.div
            key="android-1"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="flex-1 flex flex-col gap-2 pt-1"
          >
            <div className="w-full h-8 bg-[var(--ct-bg-canvas)] rounded-[var(--ct-radius-control)] px-2.5 flex items-center gap-1.5 border border-[var(--ct-border-hairline)]">
              <UiIcon name="search" size={12} className="text-[var(--ct-text-muted)]" />
              <span className="text-[11.5px] text-[var(--ct-text-muted)]">위젯 검색</span>
            </div>
            <div className="w-full bg-[var(--ct-bg-canvas)] rounded-[var(--ct-radius-card)] p-2.5 flex items-center gap-2.5 border-2 border-[var(--ct-success)]">
              <MacIcon kind="naver" size={28} alt="네이버 캘린더" />
              <div className="min-w-0">
                <p className="text-[11.5px] font-semibold text-[var(--ct-text-primary)] truncate">
                  네이버 캘린더
                </p>
                <p className="text-[11px] text-[var(--ct-text-muted)]">6개의 위젯 사용 가능</p>
              </div>
            </div>
          </motion.div>
        )}

        {step === 2 && (
          <motion.div
            key="android-2"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="flex-1 flex items-center justify-center"
          >
            <div className="w-[196px] min-h-[140px] bg-[var(--ct-bg-canvas)] rounded-[var(--ct-radius-card)] border-2 border-dashed border-[var(--ct-success)] p-2.5">
              <div className="text-[11px] font-semibold text-[var(--ct-text-primary)] mb-1.5 ct-tnum">
                2026년 6월
              </div>
              <div className="grid grid-cols-7 gap-y-1">
                {[...Array(28)].map((_, i) => (
                  <div
                    key={i}
                    className={cn(
                      'text-[11px] leading-tight tracking-tighter text-center py-0.5 ct-tnum',
                      i === 21
                        ? 'bg-[var(--ct-success)] text-[var(--ct-accent-fg)] rounded-sm font-bold'
                        : 'text-[var(--ct-text-muted)]',
                    )}
                  >
                    {i + 1}
                  </div>
                ))}
              </div>
            </div>
          </motion.div>
        )}

        {step === 3 && (
          <motion.div
            key="android-3"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="flex-1 flex flex-col pt-2 px-1 gap-3"
          >
            <div className="text-[11.5px] font-semibold text-[var(--ct-text-primary)] text-center">
              위젯 스타일 설정
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { name: '기본형', active: true },
                { name: '투명', active: false },
                { name: '다크', active: false },
              ].map((s) => (
                <div
                  key={s.name}
                  className={cn(
                    'p-1.5 rounded-[var(--ct-radius-control)] border flex flex-col items-center gap-1 bg-[var(--ct-bg-canvas)]',
                    s.active ? 'border-[var(--ct-success)]' : 'border-[var(--ct-border-hairline)]',
                  )}
                >
                  <div className="w-full h-8 bg-[var(--ct-bg-well)] rounded" />
                  <span className="text-[11px] font-medium text-[var(--ct-text-secondary)] whitespace-nowrap">
                    {s.name}
                  </span>
                </div>
              ))}
            </div>
            <div>
              <div className="flex justify-between items-center mb-1.5 text-[11px]">
                <span className="font-semibold text-[var(--ct-text-secondary)]">투명도</span>
                <span className="font-semibold text-[var(--ct-success)] ct-tnum">40%</span>
              </div>
              <div className="w-full h-2 bg-[var(--ct-bg-subtle)] rounded-full overflow-hidden">
                <div className="h-full w-2/5 bg-[var(--ct-success)] rounded-full" />
              </div>
            </div>
            <div className="w-full py-2 bg-[var(--ct-success)] rounded-[var(--ct-radius-control)] text-center text-[11.5px] font-semibold text-[var(--ct-accent-fg)] mt-auto whitespace-nowrap">
              설정 완료
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  </PhoneFrame>
)

const DesktopMockup = ({ step }: { step: number }) => (
  <div className="relative w-[310px] h-[228px] bg-[var(--ct-bg-elevated)] rounded-[var(--ct-radius-panel)] flex flex-col shadow-[var(--ct-shadow-modal)] border border-[var(--ct-border-strong)] mx-auto overflow-hidden">
    <div className="h-7 bg-[var(--ct-bg-sidebar)] border-b border-[var(--ct-border-hairline)] flex items-center justify-between px-2.5 shrink-0">
      <div className="flex gap-1">
        <div className="size-2 rounded-full bg-[var(--ct-border-strong)]" />
        <div className="size-2 rounded-full bg-[var(--ct-border-strong)]" />
        <div className="size-2 rounded-full bg-[var(--ct-border-strong)]" />
      </div>
      <span className="text-[11px] text-[var(--ct-text-muted)] font-medium">calendar.naver.com</span>
      <div className="w-4" />
    </div>

    <div className="flex-1 relative bg-[var(--ct-bg-canvas)] overflow-hidden">
      <AnimatePresence mode="wait">
        {step === 0 && (
          <motion.div
            key="desktop-0"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 flex flex-col"
          >
            <div className="h-7 bg-[var(--ct-success)] flex items-center px-3 gap-2">
              <span className="text-[var(--ct-accent-fg)] font-bold text-[11px]">N</span>
              <span className="text-[var(--ct-accent-fg)] text-[11px] font-semibold whitespace-nowrap">
                네이버 캘린더
              </span>
            </div>
            <div className="flex-1 p-2.5 flex gap-2">
              <div className="w-16 bg-[var(--ct-bg-well)] rounded p-1.5 space-y-1 border border-[var(--ct-border-hairline)] shrink-0">
                <div className="w-full h-2.5 bg-[var(--ct-bg-subtle)] rounded-sm" />
                <div className="w-full h-2.5 bg-[var(--ct-success-soft)] rounded-sm" />
              </div>
              <div className="flex-1 grid grid-cols-7 gap-px p-1 bg-[var(--ct-bg-well)] rounded border border-[var(--ct-border-hairline)]">
                {[...Array(28)].map((_, i) => (
                  <div
                    key={i}
                    className={cn(
                      'text-[11px] leading-tight tracking-tighter flex items-center justify-center ct-tnum',
                      i === 21
                        ? 'bg-[var(--ct-success)] text-[var(--ct-accent-fg)] rounded-sm font-bold'
                        : 'text-[var(--ct-text-muted)]',
                    )}
                  >
                    {i + 1}
                  </div>
                ))}
              </div>
            </div>
          </motion.div>
        )}

        {step === 1 && (
          <motion.div
            key="desktop-1"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 p-2 bg-[var(--ct-bg-well)]"
          >
            <div className="ml-auto w-40 bg-[var(--ct-bg-elevated)] rounded-[var(--ct-radius-control)] shadow-[var(--ct-shadow-popover)] border border-[var(--ct-border-hairline)] p-1.5 space-y-1">
              <div className="px-2 py-1 text-[11px] text-[var(--ct-text-muted)] whitespace-nowrap">
                새 탭
              </div>
              <div className="px-2 py-1 text-[11px] text-[var(--ct-text-muted)] whitespace-nowrap">
                북마크
              </div>
              <div className="h-px bg-[var(--ct-border-hairline)]" />
              <div className="px-2 py-1 rounded bg-[var(--ct-success-soft)] border border-[var(--ct-success)] text-[11px] font-semibold text-[var(--ct-success)] flex items-center gap-1 whitespace-nowrap">
                <UiIcon name="download" size={11} />
                앱으로 설치
              </div>
            </div>
          </motion.div>
        )}

        {step === 2 && (
          <motion.div
            key="desktop-2"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-[var(--ct-bg-sidebar)] flex flex-col items-center justify-center gap-2"
          >
            <MacIcon kind="naver" size={44} alt="네이버 캘린더" />
            <span className="text-[11.5px] font-semibold text-[var(--ct-text-primary)]">
              네이버 캘린더
            </span>
          </motion.div>
        )}

        {step === 3 && (
          <motion.div
            key="desktop-3"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 bg-[var(--ct-bg-sidebar)] flex flex-col items-center justify-end p-2.5 gap-2.5"
          >
            <div className="w-[208px] bg-[var(--ct-bg-canvas)] rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] overflow-hidden">
              <div className="h-5 bg-[var(--ct-success)] flex items-center px-2">
                <span className="text-[var(--ct-accent-fg)] font-semibold text-[11px] whitespace-nowrap">
                  네이버 캘린더
                </span>
              </div>
              <div className="p-1.5 grid grid-cols-7 gap-y-0.5">
                {[...Array(21)].map((_, i) => (
                  <div
                    key={i}
                    className={cn(
                      'text-[11px] leading-tight tracking-tighter text-center py-0.5 ct-tnum',
                      i === 14
                        ? 'bg-[var(--ct-success)] text-[var(--ct-accent-fg)] rounded-sm font-bold'
                        : 'text-[var(--ct-text-muted)]',
                    )}
                  >
                    {i + 1}
                  </div>
                ))}
              </div>
            </div>
            <div className="h-8 bg-[var(--ct-bg-elevated)] border border-[var(--ct-border-hairline)] rounded-[var(--ct-radius-card)] flex items-center justify-center gap-2 px-3">
              <div className="size-5 rounded bg-[var(--ct-bg-subtle)]" />
              <MacIcon kind="naver" size={20} alt="네이버 캘린더" />
              <div className="size-5 rounded bg-[var(--ct-bg-subtle)]" />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  </div>
)

export function WidgetGuideModal({
  type,
  syncMode = 'google_only',
  isOpen,
  onClose,
}: Props) {
  const stepResetKey = `${isOpen ? 'open' : 'closed'}:${type ?? ''}:${syncMode}`
  const [stepState, setStepState] = useState<{ key: string; step: number }>({
    key: stepResetKey,
    step: 0,
  })
  const currentStep = stepState.key === stepResetKey ? stepState.step : 0

  const data = type ? buildGuideSteps(type, syncMode) : null
  const totalSteps = data?.steps.length || 0
  const isLast = currentStep === totalSteps - 1

  const handleNext = () => {
    if (!isLast) setStepState({ key: stepResetKey, step: currentStep + 1 })
    else onClose()
  }

  const handlePrev = () => {
    if (currentStep > 0) setStepState({ key: stepResetKey, step: currentStep - 1 })
  }

  const [touchStart, setTouchStart] = useState<{ x: number; y: number } | null>(null)
  const [touchEnd, setTouchEnd] = useState<{ x: number; y: number } | null>(null)
  const minSwipeDistance = 50

  const onTouchStart = (e: React.TouchEvent) => {
    setTouchEnd(null)
    setTouchStart({ x: e.targetTouches[0].clientX, y: e.targetTouches[0].clientY })
  }

  const onTouchMove = (e: React.TouchEvent) => {
    setTouchEnd({ x: e.targetTouches[0].clientX, y: e.targetTouches[0].clientY })
  }

  const onTouchEnd = () => {
    if (!touchStart || !touchEnd) return
    const distanceX = touchStart.x - touchEnd.x
    const distanceY = Math.abs(touchStart.y - touchEnd.y)
    if (distanceY > Math.abs(distanceX)) return
    if (distanceX > minSwipeDistance) handleNext()
    else if (distanceX < -minSwipeDistance) handlePrev()
  }

  const renderContent = (text: string) => {
    const parts = text.split(/(\*\*.*?\*\*|\*.*?\*)/g)
    return parts.map((part, i) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return (
          <strong key={i} className="font-semibold text-[var(--ct-text-primary)]">
            {part.slice(2, -2)}
          </strong>
        )
      }
      if (part.startsWith('*') && part.endsWith('*') && !part.startsWith('**')) {
        return (
          <em key={i} className="text-[var(--ct-text-muted)] not-italic text-ct-meta">
            {part.slice(1, -1)}
          </em>
        )
      }
      return <span key={i}>{part}</span>
    })
  }

  const renderMockup = () => {
    const spec = data?.steps[currentStep]?.mockup
    if (!spec) return null
    switch (spec.kind) {
      case 'setup':
        return <NaverCalendarSetupMockup step={spec.step} />
      case 'warning':
        return <NaverCalendarDuplicateWarningMockup />
      case 'ios':
        return <IPhoneMockup step={spec.step} />
      case 'android':
        return <AndroidMockup step={spec.step} />
      case 'desktop':
        return <DesktopMockup step={spec.step} />
    }
  }

  return (
    <AnimatePresence>
      {isOpen && type && data && (
        <div className="fixed inset-0 z-[100] overflow-y-auto overflow-x-hidden">
          <div className="flex min-h-full items-center justify-center p-4 sm:p-6">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-[var(--ct-bg-backdrop)] backdrop-blur-sm"
              onClick={onClose}
            />

            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              transition={{ duration: 0.18 }}
              className="relative w-full max-w-4xl ct-modal-surface rounded-[var(--ct-radius-panel)] overflow-hidden flex flex-col md:flex-row min-h-[520px] max-h-[calc(100dvh-2rem)] md:max-h-none"
              onTouchStart={onTouchStart}
              onTouchMove={onTouchMove}
              onTouchEnd={onTouchEnd}
            >
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={onClose}
                aria-label="가이드 닫기"
                className="absolute top-3.5 right-3.5 z-[60] text-[var(--ct-text-muted)] hover:text-[var(--ct-text-primary)]"
              >
                <UiIcon name="close" size={16} />
              </Button>

              {/* 좌측: 기기 목업 무대 */}
              <div className="relative w-full md:w-[44%] h-[34dvh] min-h-[250px] md:h-auto md:min-h-[500px] flex items-center justify-center p-5 bg-[var(--ct-bg-sidebar)] border-b md:border-b-0 md:border-r border-[var(--ct-border-hairline)] overflow-hidden shrink-0">
                <div className="transform scale-[0.55] sm:scale-[0.68] md:scale-[0.9] origin-center">
                  {renderMockup()}
                </div>
              </div>

              {/* 우측: 설명 및 컨트롤 */}
              <div className="relative w-full md:w-[56%] flex flex-col shrink-0 h-[62dvh] min-h-[280px] md:h-auto md:min-h-0 overflow-hidden bg-[var(--ct-bg-elevated)]">
                <div className="flex-1 p-6 md:p-8 overflow-y-auto">
                  <div className="flex items-center gap-2.5 mb-6 pr-8">
                    <span className="inline-flex size-8 items-center justify-center rounded-[var(--ct-radius-control)] border border-[var(--ct-border-hairline)] bg-[var(--ct-bg-well)] text-[var(--ct-accent)] shrink-0">
                      <UiIcon name={data.icon} size={16} />
                    </span>
                    <h3 className="font-display text-ct-toolbar font-bold tracking-[-0.015em] text-[var(--ct-text-primary)]">
                      {data.title}
                    </h3>
                  </div>

                  <div className="flex-1 flex flex-col justify-center min-h-[190px]">
                    <AnimatePresence mode="wait">
                      <motion.div
                        key={currentStep}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.2 }}
                        className="w-full"
                      >
                        <Badge variant="accent" className="mb-3 ct-tnum">
                          단계 {currentStep + 1} / {totalSteps}
                        </Badge>
                        <h4 className="font-display text-[20px] md:text-[22px] font-bold text-[var(--ct-text-primary)] mb-4 leading-snug tracking-[-0.02em]">
                          {data.steps[currentStep]?.title}
                        </h4>
                        <div className="text-ct-body text-[var(--ct-text-secondary)] leading-relaxed whitespace-pre-line">
                          {renderContent(data.steps[currentStep]?.content || '')}
                        </div>
                      </motion.div>
                    </AnimatePresence>
                  </div>
                </div>

                {/* 하단 고정 푸터 */}
                <div className="shrink-0 px-6 py-4 border-t border-[var(--ct-border-hairline)] flex items-center justify-between bg-[var(--ct-bg-sidebar)]">
                  <div className="hidden sm:flex items-center gap-1.5">
                    {data.steps.map((_, i) => (
                      <div
                        key={i}
                        className={cn(
                          'h-1.5 rounded-full transition-all duration-300',
                          i === currentStep
                            ? 'w-7 bg-[var(--ct-accent)]'
                            : i < currentStep
                              ? 'w-2.5 bg-[var(--ct-accent-border)]'
                              : 'w-2.5 bg-[var(--ct-border-strong)]',
                        )}
                      />
                    ))}
                  </div>
                  <div className="sm:hidden text-ct-control-sm font-semibold text-[var(--ct-text-muted)] ct-tnum">
                    {currentStep + 1} / {totalSteps}
                  </div>

                  <div className="flex items-center gap-2 ml-auto">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handlePrev}
                      disabled={currentStep === 0}
                      className="whitespace-nowrap shrink-0"
                    >
                      <UiIcon name="chevronLeft" size={14} />
                      이전
                    </Button>
                    <Button
                      type="button"
                      variant={isLast ? 'default' : 'accent'}
                      size="sm"
                      onClick={handleNext}
                      className="whitespace-nowrap shrink-0"
                    >
                      {isLast ? '설정 완료' : '다음 단계'}
                      {!isLast && <UiIcon name="chevronRight" size={14} />}
                    </Button>
                  </div>
                </div>
              </div>
            </motion.div>
          </div>
        </div>
      )}
    </AnimatePresence>
  )
}
