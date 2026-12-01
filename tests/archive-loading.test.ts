import assert from 'node:assert/strict';
import { after, before, beforeEach, mock, test } from 'node:test';
import type { Database } from '../src/types/supabase';

type Tab = Database['public']['Tables']['archive_tabs']['Row'];
type Note = Database['public']['Tables']['notes']['Row'];
const tab = { id: 'tab-a', name: '기존 문서', board_type: 'list', position: 0 } as Tab;
const note = { id: 'note-a', tab_id: tab.id, content_data: { title: '기존 문서', content: '보존할 내용' }, tags: [], created_at: '2026-09-30T00:00:00Z' } as unknown as Note;
const tabs = mock.fn(async (): Promise<Tab[] | null> => [tab]);
const notes = mock.fn(async (): Promise<Note[] | null> => [note]);
const fallbackTabs = mock.fn(async (): Promise<Tab[]> => [tab]);
const fallbackNotes = mock.fn(async (): Promise<Note[]> => [note]);

// 외부 조회만 대체하고 실제 저장소의 초기화·탭 전환·오류 처리를 실행한다.
const updateNoteDirect = mock.fn(async () => {});
mock.module('../src/lib/archive-queries.ts', { namedExports: {
  fetchTabsDirect: tabs, fetchNotesDirect: notes,
  updateNoteDirect, updateTabDirect: async () => {},
} });
const createNote = mock.fn(async (): Promise<Note> => note);
mock.module('../src/app/actions/archive.ts', { namedExports: {
  getArchiveTabs: fallbackTabs, getArchiveNotes: fallbackNotes,
  createArchiveTab: async () => tab, createArchiveNote: createNote,
  updateArchiveTab: async () => {}, deleteArchiveTab: async () => {},
  updateArchiveNote: async () => {}, deleteArchiveNote: async () => {},
} });
let useArchiveStore: typeof import('../src/store/useArchiveStore').useArchiveStore;
const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
before(async () => {
  const saved = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (name: string) => saved.get(name) ?? null,
    setItem: (name: string, value: string) => { saved.set(name, value); },
    removeItem: (name: string) => { saved.delete(name); },
  } });
  ({ useArchiveStore } = await import('../src/store/useArchiveStore'));
});
after(() => {
  mock.restoreAll();
  if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
  else Reflect.deleteProperty(globalThis, 'localStorage');
});

beforeEach(() => {
  for (const fn of [tabs, notes, fallbackTabs, fallbackNotes]) fn.mock.resetCalls();
  tabs.mock.mockImplementation(async () => [tab]);
  notes.mock.mockImplementation(async () => [note]);
  fallbackTabs.mock.mockImplementation(async () => [tab]);
  fallbackNotes.mock.mockImplementation(async () => [note]);
  updateNoteDirect.mock.resetCalls();
  createNote.mock.resetCalls();
  createNote.mock.mockImplementation(async () => note);
  useArchiveStore.setState({ tabs: [], items: {}, activeTabId: null, isPrefetched: false, loadError: null, itemLoadErrors: {}, lockPhase: 'unlocked', isPinLocked: false });
});

test('2차 비밀번호를 풀기 전에는 노트를 조회하지 않는다', async () => {
  useArchiveStore.setState({ lockPhase: 'checking', isPinLocked: true });
  await useArchiveStore.getState().fetchTabs();
  assert.equal(await useArchiveStore.getState().fetchItems(tab.id), false);
  assert.equal(tabs.mock.callCount(), 0);
  assert.equal(notes.mock.callCount(), 0);
  assert.equal(useArchiveStore.getState().isPrefetched, false);

  useArchiveStore.getState().setPinLocked(true);
  assert.equal(useArchiveStore.getState().lockPhase, 'locked');
  await useArchiveStore.getState().fetchTabs();
  assert.equal(tabs.mock.callCount(), 0);

  useArchiveStore.getState().setPinLocked(false);
  assert.equal(useArchiveStore.getState().lockPhase, 'unlocked');
  assert.equal(useArchiveStore.getState().isPinLocked, false);
  await useArchiveStore.getState().fetchTabs();
  assert.equal(tabs.mock.callCount(), 1);
  assert.equal(useArchiveStore.getState().items[tab.id][0].content, '보존할 내용');
});

test('기억해 둔 활성 탭은 탭 목록과 본문을 동시에 요청한다', async () => {
  useArchiveStore.setState({ activeTabId: tab.id });
  let releaseTabs: () => void = () => {};
  tabs.mock.mockImplementation(() => new Promise(resolve => { releaseTabs = () => resolve([tab]); }));
  const pending = useArchiveStore.getState().fetchTabs();
  await Promise.resolve();
  // 탭 목록 응답 전에 본문 조회가 이미 시작됐다.
  assert.equal(notes.mock.callCount(), 1);
  releaseTabs();
  await pending;
  assert.equal(notes.mock.callCount(), 1);
  assert.equal(useArchiveStore.getState().items[tab.id][0].content, '보존할 내용');
});

test('홈 사전 로딩 없이 노트에 직접 진입해도 문서 로딩을 완료한다', async () => {
  await useArchiveStore.getState().fetchTabs();
  const state = useArchiveStore.getState();
  assert.equal(state.isPrefetched, true);
  assert.equal(state.activeTabId, tab.id);
  assert.equal(state.items[tab.id][0].content, '보존할 내용');
  assert.equal(state.loadError, null);
});

test('삭제된 활성 탭은 첫 탭으로 복구하고 노트가 없으면 선택을 해제한다', async () => {
  useArchiveStore.setState({ activeTabId: '삭제된 탭' });
  await useArchiveStore.getState().fetchTabs();
  assert.equal(useArchiveStore.getState().activeTabId, tab.id);
  tabs.mock.mockImplementation(async () => []);
  await useArchiveStore.getState().fetchTabs();
  assert.equal(useArchiveStore.getState().activeTabId, null);
  assert.equal(useArchiveStore.getState().isPrefetched, true);
});

test('동시 초기화와 같은 탭 조회는 기존 요청을 공유한다', async () => {
  await Promise.all([useArchiveStore.getState().fetchTabs(), useArchiveStore.getState().fetchTabs()]);
  assert.equal(tabs.mock.callCount(), 1);
  assert.equal(notes.mock.callCount(), 1);
  notes.mock.resetCalls();
  await Promise.all([useArchiveStore.getState().fetchItems(tab.id), useArchiveStore.getState().fetchItems(tab.id)]);
  assert.equal(notes.mock.callCount(), 1);
});

test('노트 조회 실패는 빈 문서로 바꾸지 않고, 탭 바는 연 채 그 탭만 재시도로 복구한다', async () => {
  const log = mock.method(console, 'error', () => {});
  try {
    notes.mock.mockImplementation(async () => null);
    fallbackNotes.mock.mockImplementation(async () => { throw new Error('연결 실패'); });
    await useArchiveStore.getState().fetchTabs();
    // 본문 하나가 실패해도 탭 바 전체가 스켈레톤에 갇히지 않는다(다른 탭으로 옮길 수 있음).
    assert.equal(useArchiveStore.getState().isPrefetched, true);
    assert.deepEqual(useArchiveStore.getState().tabs.map(t => t.id), [tab.id]);
    assert.equal(useArchiveStore.getState().loadError, null);
    assert.equal(useArchiveStore.getState().items[tab.id], undefined);
    assert.ok(useArchiveStore.getState().itemLoadErrors[tab.id]);
    notes.mock.mockImplementation(async () => [note]);
    assert.equal(await useArchiveStore.getState().fetchItems(tab.id), true);
    assert.equal(useArchiveStore.getState().itemLoadErrors[tab.id], undefined);
    assert.equal(useArchiveStore.getState().items[tab.id][0].content, '보존할 내용');
  } finally { log.mock.restore(); }
});

test('탭 목록 조회가 실패하면 전체 오류로 알리고 다시 불러오면 복구한다', async () => {
  const log = mock.method(console, 'error', () => {});
  try {
    tabs.mock.mockImplementation(async () => null);
    fallbackTabs.mock.mockImplementation(async () => { throw new Error('연결 실패'); });
    await useArchiveStore.getState().fetchTabs();
    assert.equal(useArchiveStore.getState().isPrefetched, false);
    assert.ok(useArchiveStore.getState().loadError);
    tabs.mock.mockImplementation(async () => [tab]);
    await useArchiveStore.getState().fetchTabs();
    assert.equal(useArchiveStore.getState().isPrefetched, true);
    assert.equal(useArchiveStore.getState().loadError, null);
  } finally { log.mock.restore(); }
});

test('탭 전환은 해당 탭 조회가 성공한 뒤에만 빈 결과를 확정한다', async () => {
  await useArchiveStore.getState().fetchTabs();
  useArchiveStore.getState().setActiveTabId('tab-b');
  assert.equal(useArchiveStore.getState().items['tab-b'], undefined);
  notes.mock.mockImplementation(async () => []);
  assert.equal(await useArchiveStore.getState().fetchItems('tab-b'), true);
  assert.deepEqual(useArchiveStore.getState().items['tab-b'], []);
  assert.equal(useArchiveStore.getState().items[tab.id][0].content, '보존할 내용');
});

test('직접 조회 실패 시 서버 조회로 문서 내용을 복구한다', async () => {
  tabs.mock.mockImplementation(async () => null);
  notes.mock.mockImplementation(async () => null);
  await useArchiveStore.getState().fetchTabs();
  assert.equal(fallbackTabs.mock.callCount(), 1);
  assert.equal(fallbackNotes.mock.callCount(), 1);
  assert.equal(useArchiveStore.getState().isPrefetched, true);
  assert.equal(useArchiveStore.getState().items[tab.id][0].content, '보존할 내용');
});

test('서버 폴백이 응답하지 않아도 제한 시간 뒤에 오류로 복구한다', async () => {
  const log = mock.method(console, 'error', () => {});
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    notes.mock.mockImplementation(async () => null);
    fallbackNotes.mock.mockImplementation(() => new Promise(() => {}));
    const pending = useArchiveStore.getState().fetchItems(tab.id);
    await Promise.resolve();
    mock.timers.tick(15_000);
    assert.equal(await pending, false);
    assert.equal(useArchiveStore.getState().items[tab.id], undefined);
    assert.ok(useArchiveStore.getState().itemLoadErrors[tab.id]);
  } finally { mock.timers.reset(); log.mock.restore(); }
});

test('새 노트의 첫 입력은 생성이 끝난 뒤에 저장한다(직접 저장이 생성보다 먼저 도착하지 않게)', async () => {
  let resolveCreate: (value: Note) => void = () => {};
  createNote.mock.mockImplementation(() => new Promise<Note>(resolve => { resolveCreate = resolve; }));
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    useArchiveStore.setState({ items: { [tab.id]: [] } });
    const adding = useArchiveStore.getState().addItem(tab.id, { id: 'new-note', title: '새 노트' });
    void useArchiveStore.getState().updateItem(tab.id, 'new-note', { content: '첫 입력' });
    mock.timers.tick(500);
    for (let i = 0; i < 5; i++) await Promise.resolve();
    assert.equal(updateNoteDirect.mock.callCount(), 0, '생성 응답 전에는 저장하지 않는다');

    resolveCreate({ ...note, id: 'new-note' } as Note);
    await adding;
    for (let i = 0; i < 10; i++) await Promise.resolve();
    assert.equal(updateNoteDirect.mock.callCount(), 1);
    const [savedId, updates] = updateNoteDirect.mock.calls[0].arguments as unknown as [string, { content_data: { content: string } }];
    assert.equal(savedId, 'new-note');
    assert.equal(updates.content_data.content, '첫 입력');
  } finally { mock.timers.reset(); }
});

test('잠금 직전 저장(flush)은 생성 응답을 기다린 뒤의 최신 내용을 보낸다', async () => {
  let resolveCreate: (value: Note) => void = () => {};
  createNote.mock.mockImplementation(() => new Promise<Note>(resolve => { resolveCreate = resolve; }));
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    useArchiveStore.setState({ items: { [tab.id]: [] } });
    const adding = useArchiveStore.getState().addItem(tab.id, { id: 'flush-note', title: '새 노트' });
    void useArchiveStore.getState().updateItem(tab.id, 'flush-note', { content: '첫 입력' });
    const flushing = useArchiveStore.getState().flushPendingUpdates();
    // 생성 응답을 기다리는 사이 내용이 더 바뀐다.
    useArchiveStore.setState(state => ({ items: { ...state.items, [tab.id]: state.items[tab.id].map(item => item.id === 'flush-note' ? { ...item, content: '마지막 입력' } : item) } }));
    resolveCreate({ ...note, id: 'flush-note' } as Note);
    await adding;
    await flushing;
    const calls = updateNoteDirect.mock.calls.filter(call => (call.arguments as unknown[])[0] === 'flush-note');
    assert.equal(calls.length, 1, '비운 타이머는 다시 저장하지 않는다');
    const [, updates] = calls[0].arguments as unknown as [string, { content_data: { content: string } }];
    assert.equal(updates.content_data.content, '마지막 입력');
  } finally {
    mock.timers.reset();
    createNote.mock.mockImplementation(async () => note);
  }
});
