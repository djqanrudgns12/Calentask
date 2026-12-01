import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { getSecurityPinStatus, setupSecurityPin, verifySecurityPin, verifySecurityAnswer, updateSecurityPin } from '@/app/actions/security'

import { createClient } from '@/lib/supabase/client'

export function useSecurityPinStatus() {
  return useQuery({
    queryKey: ['securityPinStatus'],
    queryFn: async () => {
      const supabase = createClient()
      const { data: { session } } = await supabase.auth.getSession()
      
      if (!session?.user) {
        throw new Error('Not authenticated')
      }

      const { data, error } = await supabase
        .from('user_security_pin')
        .select('enabled, security_question')
        .eq('user_id', session.user.id)
        .single()

      if (error && error.code !== 'PGRST116') {
        throw new Error('Failed to get status')
      }

      return {
        isSetup: !!data?.enabled,
        question: data?.security_question || null
      }
    },
    staleTime: 1000 * 60 * 5, // Cache for 5 minutes
    retry: 1,
  })
}

export function useSetupSecurityPin() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ pin, question, answer }: { pin: string, question: string, answer: string }) => {
      return setupSecurityPin(pin, question, answer)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['securityPinStatus'] })
    }
  })
}

// 프로필의 PIN 변경은 "현재 PIN 확인 → 새 PIN 입력" 두 단계다. 서버가 변경할 때 현재 PIN을 다시 확인할 수 있게
// 확인에 성공한 해시를 메모리에만 잠시 보관해 변경 요청에 함께 보낸다(저장소·화면에는 남기지 않는다).
const VERIFIED_PIN_TTL_MS = 10 * 60 * 1000
let verifiedPin: { hash: string; at: number } | null = null

export function useVerifyPin() {
  return useMutation({
    mutationFn: async (pin: string) => {
      verifiedPin = null
      const result = await verifySecurityPin(pin)
      if (result.success) verifiedPin = { hash: pin, at: Date.now() }
      return result
    }
  })
}

export function useVerifySecurityAnswer() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (answer: string) => {
      return verifySecurityAnswer(answer)
    },
    onSuccess: (data) => {
      if (data.success) {
        queryClient.invalidateQueries({ queryKey: ['securityPinStatus'] })
      }
    }
  })
}

export function useUpdateSecurityPin() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (pin: string) => {
      const current = verifiedPin && Date.now() - verifiedPin.at < VERIFIED_PIN_TTL_MS ? verifiedPin.hash : null
      if (!current) {
        verifiedPin = null
        return { success: false, error: '확인한 지 오래되었습니다. 취소한 뒤 현재 2차 비밀번호를 다시 확인해 주세요.' }
      }
      const result = await updateSecurityPin(current, pin)
      if (result.success) verifiedPin = null
      return result
    },
    onSuccess: (data) => {
      if (data.success) {
        queryClient.invalidateQueries({ queryKey: ['securityPinStatus'] })
      }
    }
  })
}

// --- 세션 관련 훅 ---
import { getUserSessions, deleteUserSession, signOutOtherDevices } from '@/app/actions/sessions'

export function useUserSessions() {
  return useQuery({
    queryKey: ['userSessions'],
    queryFn: () => getUserSessions(),
    staleTime: 1000 * 30, // 30 seconds
    refetchOnWindowFocus: true,
  })
}

export function useDeleteSession() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (sessionId: string) => deleteUserSession(sessionId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['userSessions'] })
    }
  })
}

export function useSignOutOtherDevices() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: () => signOutOtherDevices(),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['userSessions'] })
    }
  })
}
