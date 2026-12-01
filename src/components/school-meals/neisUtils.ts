export interface SchoolInfo {
  officeCode: string
  schoolCode: string
  schoolName: string
  address: string
  hmpgAdres?: string
}

export interface MealInfo {
  mealType: string // 조식, 중식, 석식
  menuItems: string[]
  calories: string
  allergies: string
}

interface NeisResultBlock {
  CODE?: string
}

interface NeisSchoolRow {
  ATPT_OFCDC_SC_CODE: string
  SD_SCHUL_CODE: string
  SCHUL_NM: string
  ORG_RDNMA: string
  HMPG_ADRES?: string
}

interface NeisMealRow {
  MMEAL_SC_NM: string
  DDISH_NM?: string
  CAL_INFO: string
}

interface NeisSchoolResponse {
  RESULT?: NeisResultBlock
  schoolInfo?: Array<{ row?: NeisSchoolRow[] }>
}

interface NeisMealResponse {
  RESULT?: NeisResultBlock
  mealServiceDietInfo?: Array<{ row?: NeisMealRow[] }>
}

export async function searchSchools(keyword: string): Promise<SchoolInfo[]> {
  if (!keyword.trim()) return []

  // API 키 노출 방지를 위해 내부 프록시(/api/neis)를 경유
  const url = `/api/neis?endpoint=schoolInfo&pIndex=1&pSize=50&SCHUL_NM=${encodeURIComponent(keyword)}`

  const res = await fetch(url)
  if (!res.ok) throw new Error('학교 검색에 실패했습니다.')

  const data = (await res.json()) as NeisSchoolResponse
  if (data.RESULT && data.RESULT.CODE !== 'INFO-000') {
    return []
  }

  const rows = data.schoolInfo?.[1]?.row ?? []
  return rows.map((row) => ({
    officeCode: row.ATPT_OFCDC_SC_CODE,
    schoolCode: row.SD_SCHUL_CODE,
    schoolName: row.SCHUL_NM,
    address: row.ORG_RDNMA,
    hmpgAdres: row.HMPG_ADRES,
  }))
}

export async function getSchoolMeals(
  officeCode: string,
  schoolCode: string,
  dateStr: string,
): Promise<MealInfo[]> {
  const formattedDate = dateStr.replace(/-/g, '')
  const url = `/api/neis?endpoint=mealServiceDietInfo&pIndex=1&pSize=3&ATPT_OFCDC_SC_CODE=${officeCode}&SD_SCHUL_CODE=${schoolCode}&MLSV_YMD=${formattedDate}`

  const res = await fetch(url)
  if (!res.ok) throw new Error('급식 정보를 불러오는데 실패했습니다.')

  const data = (await res.json()) as NeisMealResponse
  if (data.RESULT && data.RESULT.CODE !== 'INFO-000') {
    return []
  }

  const rows = data.mealServiceDietInfo?.[1]?.row ?? []

  return rows.map((row) => {
    const rawMenuString = row.DDISH_NM || ''
    const menuItemsList = rawMenuString
      .split('<br/>')
      .map((m) => m.trim())
      .filter(Boolean)

    const allergySet = new Set<string>()
    const cleanMenuItems: string[] = []

    menuItemsList.forEach((item) => {
      const match = item.match(/\(([\d.]+)\)$/)
      let cleanName = item

      if (match) {
        cleanName = item.replace(/\([\d.]+\)$/, '').trim()
        const numbers = match[1].split('.').filter(Boolean)
        numbers.forEach((n) => allergySet.add(n))
      }
      cleanMenuItems.push(cleanName)
    })

    const allergiesMap: Record<string, string> = {
      '1': '난류',
      '2': '우유',
      '3': '메밀',
      '4': '땅콩',
      '5': '대두',
      '6': '밀',
      '7': '고등어',
      '8': '게',
      '9': '새우',
      '10': '돼지고기',
      '11': '복숭아',
      '12': '토마토',
      '13': '아황산류',
      '14': '호두',
      '15': '닭고기',
      '16': '쇠고기',
      '17': '오징어',
      '18': '조개류',
      '19': '잣',
    }

    const sortedAllergies = Array.from(allergySet)
      .sort((a, b) => parseInt(a, 10) - parseInt(b, 10))
      .map((num) => `${num}. ${allergiesMap[num] || '기타'}`)
      .join('   ')

    return {
      mealType: row.MMEAL_SC_NM,
      menuItems: cleanMenuItems,
      calories: row.CAL_INFO,
      allergies: sortedAllergies,
    }
  })
}
