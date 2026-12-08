import assert from 'node:assert/strict'
import test from 'node:test'
import {
  TIME_RANGE_BLOCKS,
  formatTypingDraft,
  getCurrentTime24,
  getSlotsForBlock,
  getTimeRangeBlockIndex,
  isValidTime24,
  normalizeTimeInput,
  setTimeMinute,
  stepTimeMinutes,
} from '@/lib/timeSelect'

test('isValidTime24는 24시간제 HH:mm만 유효하게 판정한다', () => {
  assert.equal(isValidTime24('00:00'), true)
  assert.equal(isValidTime24('09:30'), true)
  assert.equal(isValidTime24('23:59'), true)

  assert.equal(isValidTime24('24:00'), false)
  assert.equal(isValidTime24('17:60'), false)
  assert.equal(isValidTime24('오후 05:00'), false)
  assert.equal(isValidTime24('9:00'), false)
  assert.equal(isValidTime24(''), false)
})

test('normalizeTimeInput은 다양한 숫자 및 구분자 입력을 24시간제 HH:mm으로 정규화한다', () => {
  assert.equal(normalizeTimeInput('9'), '09:00')
  assert.equal(normalizeTimeInput('17'), '17:00')
  assert.equal(normalizeTimeInput('930'), '09:30')
  assert.equal(normalizeTimeInput('1730'), '17:30')
  assert.equal(normalizeTimeInput('17.30'), '17:30')
  assert.equal(normalizeTimeInput('9:5'), '09:05')
  assert.equal(normalizeTimeInput(' 08:15 '), '08:15')

  assert.equal(normalizeTimeInput('25:00'), null)
  assert.equal(normalizeTimeInput('1760'), null)
  assert.equal(normalizeTimeInput('abc'), null)
  assert.equal(normalizeTimeInput(''), null)
})

test('formatTypingDraft는 입력 시 콜론을 보정하고 삭제 시에는 방해하지 않는다', () => {
  assert.equal(formatTypingDraft('173', '17'), '17:3')
  assert.equal(formatTypingDraft('930', '93'), '09:30')
  assert.equal(formatTypingDraft('1730', ''), '17:30')
  assert.equal(formatTypingDraft('17.3', '17'), '17:3')

  // Backspace 삭제 중에는 강제로 콜론을 다시 넣지 않음
  assert.equal(formatTypingDraft('17:', '17:3'), '17:')
  assert.equal(formatTypingDraft('17', '17:'), '17')
})

test('stepTimeMinutes는 분 단위 증감 및 자정 경계를 순환 처리한다', () => {
  assert.equal(stepTimeMinutes('09:00', 15), '09:15')
  assert.equal(stepTimeMinutes('09:00', -15), '08:45')
  assert.equal(stepTimeMinutes('00:00', -15), '23:45')
  assert.equal(stepTimeMinutes('23:50', 15), '00:05')
  assert.equal(stepTimeMinutes('', 15), '09:15')
})

test('setTimeMinute, getTimeRangeBlockIndex, getSlotsForBlock이 24시간제 4구간을 일관되게 계산한다', () => {
  assert.equal(setTimeMinute('17:10', 45), '17:45')
  assert.equal(setTimeMinute('', 30, 14), '14:30')

  assert.equal(getTimeRangeBlockIndex('00:00'), 0)
  assert.equal(getTimeRangeBlockIndex('05:30'), 0)
  assert.equal(getTimeRangeBlockIndex('06:00'), 1)
  assert.equal(getTimeRangeBlockIndex('12:00'), 2)
  assert.equal(getTimeRangeBlockIndex('17:30'), 2)
  assert.equal(getTimeRangeBlockIndex('18:00'), 3)
  assert.equal(getTimeRangeBlockIndex('23:30'), 3)

  const allSlots = TIME_RANGE_BLOCKS.flatMap((block) => getSlotsForBlock(block.id))
  assert.equal(allSlots.length, 48)
  assert.equal(allSlots[0], '00:00')
  assert.equal(allSlots[allSlots.length - 1], '23:30')

  for (const slot of allSlots) {
    assert.equal(isValidTime24(slot), true)
    assert.equal(slot.includes('오전'), false)
    assert.equal(slot.includes('오후'), false)
  }
  for (const block of TIME_RANGE_BLOCKS) {
    assert.equal(block.label.includes('오전'), false)
    assert.equal(block.label.includes('오후'), false)
  }

  assert.equal(getCurrentTime24(new Date('2026-12-08T17:05:00+09:00')), '17:05')
})
