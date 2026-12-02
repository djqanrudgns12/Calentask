'use client'

import { useFormStatus } from 'react-dom'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'

export function AuthSubmitButton({ label, loadingLabel }: { label: string; loadingLabel: string }) {
  const { pending } = useFormStatus()

  return (
    <Button
      type="submit"
      disabled={pending}
      className="w-full h-10 rounded-[var(--ct-radius-control)] bg-[var(--ct-cta-bg)] text-[var(--ct-cta-fg)] text-ct-control font-semibold hover:opacity-90 active:scale-[0.98] transition-all shadow-[var(--ct-shadow-xs)] disabled:opacity-55 disabled:cursor-not-allowed"
    >
      {pending ? (
        <>
          <Loader2 className="w-4 h-4 mr-2 animate-spin" />
          {loadingLabel}
        </>
      ) : (
        label
      )}
    </Button>
  )
}
