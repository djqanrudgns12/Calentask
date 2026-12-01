export interface CrosslinkSatelliteInput {
  id: string
  boardId: string
  keywords: string[]
}

export interface GraphCrosslink {
  source: string
  target: string
  value: number
  type: 'crosslink'
  commonWords: string[]
}

/**
 * 역색인 기반으로 서로 다른 보드(boardId)에 속한 위성 노드 간의 키워드 크로스링크를 O(N×W + E)로 생성한다.
 * 기존 O(N²×W²) 이중 루프와 달리 위성 인덱스를 오름차순(i < j)으로 수집해 중복 없는 쌍을 한 번씩만 연결한다.
 */
export function buildGraphCrosslinks(
  satellites: readonly CrosslinkSatelliteInput[],
): GraphCrosslink[] {
  const n = satellites.length
  if (n < 2) return []

  const keywordToIndices = new Map<string, number[]>()
  for (let i = 0; i < n; i++) {
    const seenKeywords = new Set<string>()
    for (const keyword of satellites[i].keywords) {
      if (!keyword || seenKeywords.has(keyword)) continue
      seenKeywords.add(keyword)
      let bucket = keywordToIndices.get(keyword)
      if (!bucket) {
        bucket = []
        keywordToIndices.set(keyword, bucket)
      }
      bucket.push(i)
    }
  }

  const pairCommonWords = new Map<number, string[]>()
  for (const [keyword, indices] of keywordToIndices) {
    if (indices.length < 2) continue
    for (let p = 0; p < indices.length; p++) {
      const i = indices[p]
      const boardA = satellites[i].boardId
      for (let q = p + 1; q < indices.length; q++) {
        const j = indices[q]
        if (boardA === satellites[j].boardId) continue
        const pairCode = i * n + j
        let words = pairCommonWords.get(pairCode)
        if (!words) {
          words = []
          pairCommonWords.set(pairCode, words)
        }
        words.push(keyword)
      }
    }
  }

  const sortedPairCodes = Array.from(pairCommonWords.keys()).sort((a, b) => a - b)
  return sortedPairCodes.map((pairCode) => {
    const i = Math.floor(pairCode / n)
    const j = pairCode % n
    return {
      source: satellites[i].id,
      target: satellites[j].id,
      value: 0.1,
      type: 'crosslink',
      commonWords: pairCommonWords.get(pairCode)!,
    }
  })
}
