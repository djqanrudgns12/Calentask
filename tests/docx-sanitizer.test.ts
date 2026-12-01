import assert from 'node:assert/strict'
import { test } from 'node:test'
import { escapeHtmlText, isAllowedDocxImageSource, sanitizeHtmlForDocx, toSafeFileName } from '../src/lib/docxHtmlSanitizer'

const origin = 'https://abc.supabase.co'

test('내부망·외부 주소 이미지는 지우고 data URI와 프로젝트 Storage 공개 객체만 남긴다', () => {
  const html = [
    '<p>본문</p>',
    '<img src="http://169.254.169.254/latest/meta-data/">',
    "<img src='http://localhost:3000/api'>",
    '<img src=https://evil.example/x.png>',
    '<img src="https://abc.supabase.co/storage/v1/object/public/archive_media/doc_images/a.png" srcset="http://10.0.0.1/a 2x">',
    '<img src="https://abc.supabase.co/rest/v1/notes">',
    '<img src="data:image/png;base64,iVBORw0KGgo=">',
  ].join('')
  const result = sanitizeHtmlForDocx(html, origin)
  assert.ok(!result.includes('169.254'))
  assert.ok(!result.includes('localhost'))
  assert.ok(!result.includes('evil.example'))
  assert.ok(!result.includes('/rest/v1/'))
  assert.ok(!result.includes('10.0.0.1'))
  assert.ok(result.includes('/storage/v1/object/public/archive_media/doc_images/a.png'))
  assert.ok(result.includes('data:image/png;base64,'))
  assert.ok(result.includes('<p>본문</p>'))
})

test('외부 자원을 불러오는 태그는 지운다', () => {
  const result = sanitizeHtmlForDocx('<iframe src="http://10.0.0.1"></iframe><link rel="stylesheet" href="http://10.0.0.1/a.css"><video src="http://x"></video><p>남김</p>', origin)
  assert.equal(result, '<p>남김</p>')
})

test('속성 값 안의 src 글자·중복 src·문자 참조·닫히지 않은 태그로 검사를 우회하지 못한다', () => {
  const allowed = 'https://abc.supabase.co/storage/v1/object/public/a.png'
  const cases = [
    `<img alt=" src=${allowed} " src="http://169.254.169.254/x">`,
    `<img title='src="${allowed}"' src=http://10.0.0.1/x>`,
    `<img src="${allowed}" src="http://10.0.0.1/x">`,
    '<img src="http&#58;//10.0.0.1/x">',
    '<img src="&#104;ttp://127.0.0.1/x">',
    `<img src="${allowed}&unknown;">`,
    '<img alt="a>b" src="http://10.0.0.1/x">',
    '<img src="http://10.0.0.1/x" alt="unterminated>',
    '<img/src="http://10.0.0.1/x">',
  ]
  for (const html of cases) {
    const result = sanitizeHtmlForDocx(`<p>a</p>${html}<p>b</p>`, origin)
    assert.ok(!/10\.0\.0\.1|169\.254|127\.0\.0\.1/.test(result), html)
    assert.ok(!/<img\b[^>]*src="(?!https:\/\/abc\.supabase\.co\/storage|data:image)/i.test(result), html)
    assert.ok(result.startsWith('<p>a</p>'), html)
  }
})

test('허용한 이미지는 src·alt·크기·안전한 style만 남겨 다시 만든다', () => {
  const allowed = 'https://abc.supabase.co/storage/v1/object/public/a.png'
  const result = sanitizeHtmlForDocx(`<img data-x="1" onerror="x()" alt='그림 "1"' width="320" height="abc" style="width: 320px" src="${allowed}" srcset="http://10.0.0.1 2x">`, origin)
  assert.equal(result, `<img src="${allowed}" alt="그림 &quot;1&quot;" width="320" style="width: 320px">`)
  const unsafeStyle = sanitizeHtmlForDocx(`<img src="${allowed}" style="background:url(http://10.0.0.1/a)">`, origin)
  assert.equal(unsafeStyle, `<img src="${allowed}">`)
  const escapedStyle = sanitizeHtmlForDocx(`<img src="${allowed}" style="background:\\75rl(http://10.0.0.1/a)">`, origin)
  assert.equal(escapedStyle, `<img src="${allowed}">`)
})

test('SVG image·picture·script 등 다른 경로의 외부 자원도 지운다', () => {
  const result = sanitizeHtmlForDocx('<svg><image href="http://10.0.0.1/a"></image></svg><picture><source srcset="http://10.0.0.1/b"></picture><script>fetch("http://10.0.0.1")</script><style>@import url(http://10.0.0.1/c.css)</style><iframe title=">" src="http://10.0.0.1/d"></iframe><p>남김</p>', origin)
  assert.equal(result, '<p>남김</p>')
})

test('Supabase 주소를 알 수 없으면 data URI만 허용한다', () => {
  assert.equal(isAllowedDocxImageSource('https://abc.supabase.co/storage/v1/object/public/a.png', null), false)
  assert.equal(isAllowedDocxImageSource('data:image/jpeg;base64,AAAA', null), true)
  assert.equal(isAllowedDocxImageSource('data:text/html;base64,AAAA', null), false)
})

test('제목은 HTML로 이스케이프하고 파일명에 쓸 수 없는 문자를 걷어 낸다', () => {
  assert.equal(escapeHtmlText('<script>"a"&\'b\''), '&lt;script&gt;&quot;a&quot;&amp;&#39;b&#39;')
  assert.equal(toSafeFileName('../a/b:c*?"<>|.docx'), '..abc.docx')
  assert.equal(toSafeFileName('   '), 'document')
})

import { isBlockedHostname, isPrivateAddress } from '../src/lib/ssrfGuard'

test('SSRF 판정: 사설·예약·IPv4 매핑 주소와 로컬 이름을 막고 공개 주소는 허용한다', () => {
  for (const address of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.0.1', '169.254.169.254', '100.64.0.1', '100.127.255.255', '0.0.0.0', '224.0.0.1', '192.0.0.1', '192.0.2.1', '198.51.100.1', '203.0.113.1', '::1', '::', 'fc00::1', 'fd12::1', 'fe80::1', 'fe80::1%eth0', '::ffff:10.0.0.1', 'not-an-ip',
    // 같은 주소의 다른 IPv6 표기
    '0:0:0:0:0:0:0:1', '0000:0000:0000:0000:0000:0000:0000:0001', '::ffff:a9fe:a9fe', '::ffff:7f00:1', '0:0:0:0:0:ffff:127.0.0.1', '::ffff:0:10.0.0.1', '::127.0.0.1', '::a00:1',
    '64:ff9b::a9fe:a9fe', '64:ff9b::10.0.0.1', '64:ff9b:1::1', '2002:a9fe:a9fe::1', '2002:7f00:1::', '2001:0:4136:e378:8000:63bf:3fff:fdd2', '2001:db8::1', '100::1', 'fec0::1', 'ff02::1']) {
    assert.equal(isPrivateAddress(address), true, address)
  }
  for (const address of ['8.8.8.8', '1.1.1.1', '100.128.0.1', '172.32.0.1', '192.0.78.9', '2606:4700:4700::1111', '::ffff:8.8.8.8', '::ffff:808:808', '64:ff9b::808:808', '2002:808:808::1', '2404:6800:4004:80f::200e']) {
    assert.equal(isPrivateAddress(address), false, address)
  }
  assert.equal(isBlockedHostname('localhost'), true)
  assert.equal(isBlockedHostname('api.localhost'), true)
  assert.equal(isBlockedHostname('printer.local'), true)
  assert.equal(isBlockedHostname('[::1]'), true)
  assert.equal(isBlockedHostname('[::ffff:a9fe:a9fe]'), true)
  assert.equal(isBlockedHostname('[0:0:0:0:0:0:0:1]'), true)
  assert.equal(isBlockedHostname('10.0.0.1'), true)
  assert.equal(isBlockedHostname('example.com'), false)
})
