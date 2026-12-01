export const DOCUMENT_FONT_STYLES = [] as const;

export function loadDocumentFonts(target: Document = document): void {
  const entries = DOCUMENT_FONT_STYLES as readonly (readonly [string, string])[];
  for (const [id, href] of entries) {
    if (target.getElementById(id)) continue;
    const link = target.createElement('link');
    link.id = id;
    link.rel = 'stylesheet';
    link.href = href;
    // 글꼴은 선택적인 장식이다. 로딩을 기다리거나 실패를 편집기 오류로 전달하지 않는다.
    target.head.append(link);
  }
}
