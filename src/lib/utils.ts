import { clsx, type ClassValue } from "clsx"
import { extendTailwindMerge } from "tailwind-merge"

const customTwMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [
        {
          text: [
            "ct-micro",
            "ct-meta",
            "ct-control-sm",
            "ct-control",
            "ct-nav-group",
            "ct-nav",
            "ct-body",
            "ct-panel",
            "ct-toolbar",
            "ct-page",
            "ct-kpi",
          ],
        },
      ],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return customTwMerge(clsx(inputs))
}
