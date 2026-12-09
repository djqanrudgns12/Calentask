/**
 * ShookShok PostHog ClickHouse/HogQL 타입 안전 빌더.
 *
 * PostHog ClickHouse에서는 미수신 속성이나 String/Array/Bool 혼재 속성을
 * 직접 비교(`properties.x = true`)하면 `NO_COMMON_TYPE` 400 오류가 발생한다.
 * 모든 표현식은 명시적 캐스팅 + non-nullable fallback을 강제한다.
 */

const PROP_NAME_RE = /^[a-zA-Z_$][a-zA-Z0-9_]*$/;

function assertProp(prop: string): string {
  if (!PROP_NAME_RE.test(prop)) {
    throw new Error(`Invalid HogQL property name: ${prop}`);
  }
  return `properties.${prop}`;
}

function sqlString(value: string): string {
  return `'${value.replaceAll('\\', '\\\\').replaceAll("'", "\\'")}'`;
}

/** 문자열 속성 (빈 문자열/NULL → fallback, 항상 Non-Nullable String 반환) */
export function hogqlStr(prop: string, fallback = ''): string {
  const ref = assertProp(prop);
  return `coalesce(nullIf(toString(${ref}), ''), ${sqlString(fallback)})`;
}

/** 불리언 속성 (String 'true'/'false' 또는 Bool 혼재 모두 안전 비교) */
export function hogqlBool(prop: string): string {
  const ref = assertProp(prop);
  return `coalesce(lower(toString(${ref})), '') = 'true'`;
}

/** 수치 속성 (파싱 실패/NULL → fallback) */
export function hogqlNum(prop: string, fallback = 0): string {
  const ref = assertProp(prop);
  return `coalesce(toFloat64OrNull(toString(${ref})), ${Number.isFinite(fallback) ? fallback : 0})`;
}

/** 정수 속성 (없거나 정수 파싱 불가 → NULL). 옛 판(v1)과 새 판(v2)을 구분할 때 쓴다. */
export function hogqlIntOrNull(prop: string): string {
  const ref = assertProp(prop);
  return `toInt64OrNull(toString(${ref}))`;
}

/** 배열 속성 정렬 CSV (['arrow','pen']과 ['pen','arrow'] 정규화, 빈 배열/NULL → fallback) */
export function hogqlSortedArrayCsv(prop: string, fallback = 'none'): string {
  const ref = assertProp(prop);
  return `coalesce(nullIf(arrayStringConcat(arraySort(JSONExtract(coalesce(nullIf(toString(${ref}), ''), '[]'), 'Array(String)')), ','), ''), ${sqlString(fallback)})`;
}
