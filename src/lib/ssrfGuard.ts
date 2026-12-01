import { isIP } from 'node:net'

/**
 * 서버가 사용자 입력 URL로 요청을 보낼 때(링크 미리보기 등) 내부망·예약 대역으로 가지 않게 막는 판정 함수.
 * DNS가 돌려준 실제 주소를 검사한다(호스트 이름 문자열 검사만으로는 우회된다).
 * IPv6는 여덟 워드로 펼친 뒤 판단한다(::ffff:a9fe:a9fe, 0:0:0:0:0:0:0:1 같은 다른 표기로 우회되지 않게).
 */
export function isPrivateAddress(address: string): boolean {
  const version = isIP(address)
  if (version === 4) return isPrivateIPv4(address)
  if (version === 6) {
    const words = expandIPv6(address)
    return words === null ? true : isPrivateIPv6(words)
  }
  return true // 주소 형식이 아니면 막는다
}

function isPrivateIPv4(address: string): boolean {
  const [a, b, c] = address.split('.').map(Number)
  return a === 0
    || a === 10
    || a === 127
    || (a === 100 && b >= 64 && b <= 127) // CGNAT 100.64.0.0/10
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 192 && b === 0 && (c === 0 || c === 2)) // 192.0.0.0/24 프로토콜 할당, 192.0.2.0/24 문서용
    || (a === 198 && (b === 18 || b === 19))          // 벤치마크 대역
    || (a === 198 && b === 51 && c === 100)           // 문서용
    || (a === 203 && b === 0 && c === 113)            // 문서용
    || a >= 224                                       // 멀티캐스트·예약·브로드캐스트
}

/** IPv6 주소를 16비트 워드 8개로 펼친다(영역 표기 %eth0과 끝의 IPv4 점 표기 포함). 형식이 틀리면 null. */
function expandIPv6(address: string): number[] | null {
  let value = address.toLowerCase()
  const zoneIndex = value.indexOf('%')
  if (zoneIndex >= 0) value = value.slice(0, zoneIndex)

  const dotted = value.match(/(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/)
  if (dotted) {
    if (isIP(dotted[1]) !== 4) return null
    const [a, b, c, d] = dotted[1].split('.').map(Number)
    value = `${value.slice(0, -dotted[1].length)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`
  }

  const halves = value.split('::')
  if (halves.length > 2) return null
  const head = halves[0] ? halves[0].split(':') : []
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : []
  const missing = 8 - head.length - tail.length
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null

  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...tail]
  if (groups.length !== 8 || groups.some(group => !/^[0-9a-f]{1,4}$/.test(group))) return null
  return groups.map(group => parseInt(group, 16))
}

function embeddedIPv4(high: number, low: number): string {
  return `${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`
}

function isPrivateIPv6(w: number[]): boolean {
  const allZero = (from: number, to: number) => w.slice(from, to).every(word => word === 0)

  if (allZero(0, 6)) return isPrivateIPv4(embeddedIPv4(w[6], w[7]))                                // ::/96(::, ::1, IPv4 호환 표기)
  if (allZero(0, 5) && w[5] === 0xffff) return isPrivateIPv4(embeddedIPv4(w[6], w[7]))              // ::ffff:0:0/96 IPv4 매핑
  if (allZero(0, 4) && w[4] === 0xffff && w[5] === 0) return isPrivateIPv4(embeddedIPv4(w[6], w[7])) // ::ffff:0:0:0/96 IPv4 변환
  if (w[0] === 0x64 && w[1] === 0xff9b) {
    // 64:ff9b::/96 NAT64는 안에 든 IPv4로 판단하고, 64:ff9b:1::/48 같은 사설 NAT64는 막는다.
    return allZero(2, 6) ? isPrivateIPv4(embeddedIPv4(w[6], w[7])) : true
  }
  if (w[0] === 0x2002) return isPrivateIPv4(embeddedIPv4(w[1], w[2])) // 2002::/16 6to4
  if (w[0] === 0x2001 && w[1] === 0) return true                     // 2001::/32 Teredo(안에 든 주소를 믿을 수 없다)
  if (w[0] === 0x2001 && w[1] === 0xdb8) return true                 // 2001:db8::/32 문서용
  if (w[0] === 0x100 && allZero(1, 4)) return true                   // 100::/64 폐기용
  if ((w[0] & 0xfe00) === 0xfc00) return true                        // fc00::/7 고유 로컬
  if ((w[0] & 0xffc0) === 0xfe80) return true                        // fe80::/10 링크 로컬
  if ((w[0] & 0xffc0) === 0xfec0) return true                        // fec0::/10 옛 사이트 로컬
  if ((w[0] & 0xff00) === 0xff00) return true                        // ff00::/8 멀티캐스트
  return false
}

/** 호스트 이름 단계에서 바로 거를 수 있는 것(로컬 이름, 사설 IP 리터럴). */
export function isBlockedHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true
  if (isIP(host)) return isPrivateAddress(host)
  return false
}
