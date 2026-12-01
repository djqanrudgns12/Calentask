'use client'

import { MutationCache, QueryCache, QueryClientProvider } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { AppQueryClient } from '@/lib/queryDependencies'
import { handleDeploymentSkew } from '@/lib/deploymentSkew'

export function QueryProvider({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new AppQueryClient({
        // 배포 직후 열려 있던 탭은 이전 빌드의 서버 액션 ID로 호출해 실패한다. 이때는 새로고침 안내를 한 번 띄운다.
        queryCache: new QueryCache({ onError: error => { handleDeploymentSkew(error) } }),
        mutationCache: new MutationCache({ onError: error => { handleDeploymentSkew(error) } }),
        defaultOptions: {
          queries: {
            staleTime: 60 * 1000, // 1 minute
            // Realtime 구독과 화면별 복귀 처리가 있으므로 포커스 시 전체 쿼리 폭주를 막는다.
            // 네트워크가 실제로 끊겼다가 복구된 경우에는 최신 데이터를 다시 가져온다.
            refetchOnWindowFocus: false,
            refetchOnReconnect: true,
          },
        },
      })
  )

  // React Query 밖(스토어 등)에서 처리되지 않은 서버 액션 실패도 같은 안내로 받는다.
  useEffect(() => {
    const onUnhandledRejection = (event: PromiseRejectionEvent) => { handleDeploymentSkew(event.reason) }
    window.addEventListener('unhandledrejection', onUnhandledRejection)
    return () => window.removeEventListener('unhandledrejection', onUnhandledRejection)
  }, [])

  return (
    <QueryClientProvider client={queryClient}>
      {children}
    </QueryClientProvider>
  )
}
