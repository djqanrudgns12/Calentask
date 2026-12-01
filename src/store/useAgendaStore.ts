import { create } from 'zustand';
import { fetchAgendaTasksDirect } from '@/lib/agendaQueries';
import { 
  createAgendaTask, 
  updateAgendaTask, 
  hardDeleteAgendaTask, 
  createAgendaSubtask, 
  updateAgendaSubtask, 
  deleteAgendaSubtask,
  TaskStatus,
  AgendaTask,
  AgendaSubtask
} from '@/app/actions/agenda';

export type AgendaViewMode = 'list' | 'kanban' | 'matrix';

export type { TaskStatus, AgendaTask, AgendaSubtask };

interface AgendaState {
  tasks: AgendaTask[];
  isLoading: boolean;
  isInitialized: boolean;
  viewMode: AgendaViewMode;
  isAddDialogOpen: boolean;
  prefillData: Partial<AgendaTask> | null;
  setViewMode: (mode: AgendaViewMode) => void;
  openAddDialog: (data?: Partial<AgendaTask>) => void;
  closeAddDialog: () => void;
  fetchTasks: () => Promise<void>;
  addTask: (task: { title: string; memo?: string | null; deadline?: string | null; category_id?: string | null; subtasks?: string[]; is_important?: boolean }) => Promise<void>;
  updateTask: (id: string, updates: Partial<AgendaTask>) => Promise<void>;
  deleteTask: (id: string) => Promise<void>; // Hard delete
  setTaskStatus: (id: string, status: TaskStatus) => Promise<void>;
  addSubtask: (taskId: string, title: string) => Promise<void>;
  updateSubtask: (taskId: string, subtaskId: string, updates: Partial<AgendaSubtask>) => Promise<void>;
  deleteSubtask: (taskId: string, subtaskId: string) => Promise<void>;
}

// 동시에 여러 번 불러도 요청은 하나로 합치고(포커스·가시성 복귀 이중 호출 등),
// 늦게 끝난 이전 요청이 최신 결과를 덮지 않도록 마지막 요청 번호만 반영한다.
let tasksRequest: Promise<void> | undefined;
let tasksRequestSeq = 0;

export const useAgendaStore = create<AgendaState>()((set, get) => ({
  tasks: [],
  isLoading: false,
  isInitialized: false,
  viewMode: 'list',
  isAddDialogOpen: false,
  prefillData: null,

  setViewMode: (mode) => set({ viewMode: mode }),
  openAddDialog: (data) => set({ isAddDialogOpen: true, prefillData: data || null }),
  closeAddDialog: () => set({ isAddDialogOpen: false, prefillData: null }),

  fetchTasks: async () => {
    if (tasksRequest) return tasksRequest;
    const seq = ++tasksRequestSeq;
    set({ isLoading: true });
    const task = (async () => {
      try {
        const data = await fetchAgendaTasksDirect();
        if (seq === tasksRequestSeq) set({ tasks: data, isInitialized: true });
      } catch (error) {
        console.error('Failed to fetch agenda tasks:', error);
      } finally {
        if (seq === tasksRequestSeq) set({ isLoading: false });
      }
    })().finally(() => { tasksRequest = undefined; });
    tasksRequest = task;
    return task;
  },

  addTask: async (task) => {
    try {
      const newTask = await createAgendaTask(task);
      set((state) => ({ tasks: [newTask, ...state.tasks] }));
    } catch (error) {
      console.error('Failed to add task:', error);
    }
  },

  updateTask: async (id, updates) => {
    // 낙관적 업데이트
    const previousTasks = get().tasks;
    set((state) => ({
      tasks: state.tasks.map(t => t.id === id ? { ...t, ...updates } : t)
    }));

    try {
      const updatedTask = await updateAgendaTask(id, updates);
      // 서버 데이터로 덮어쓰기
      set((state) => ({
        tasks: state.tasks.map(t => t.id === id ? updatedTask : t)
      }));
    } catch (error) {
      console.error('Failed to update task:', error);
      set({ tasks: previousTasks }); // 롤백
    }
  },

  deleteTask: async (id) => {
    const previousTasks = get().tasks;
    set((state) => ({ tasks: state.tasks.filter(t => t.id !== id) }));
    try {
      await hardDeleteAgendaTask(id);
    } catch (error) {
      console.error('Failed to delete task:', error);
      set({ tasks: previousTasks });
    }
  },

  setTaskStatus: async (id, status) => {
    const previousTasks = get().tasks;
    set((state) => ({
      tasks: state.tasks.map(t => {
        if (t.id === id) {
          const completed_at = status === 'done' ? new Date().toISOString() : (status === t.status ? t.completed_at : null);
          return { ...t, status, completed_at };
        }
        return t;
      })
    }));
    try {
      const updatedTask = await updateAgendaTask(id, { status });
      set((state) => ({
        tasks: state.tasks.map(t => t.id === id ? updatedTask : t)
      }));
    } catch (error) {
      console.error('Failed to set task status:', error);
      set({ tasks: previousTasks });
    }
  },

  addSubtask: async (taskId, title) => {
    try {
      const newSubtask = await createAgendaSubtask(taskId, title);
      set((state) => ({
        tasks: state.tasks.map(t => {
          if (t.id === taskId) {
            return { ...t, subtasks: [...(t.subtasks || []), newSubtask] };
          }
          return t;
        })
      }));
    } catch (error) {
      console.error('Failed to add subtask:', error);
    }
  },

  updateSubtask: async (taskId, subtaskId, updates) => {
    const previousTasks = get().tasks;
    set((state) => ({
      tasks: state.tasks.map(t => {
        if (t.id === taskId) {
          return { ...t, subtasks: t.subtasks?.map(s => s.id === subtaskId ? { ...s, ...updates } : s) || [] };
        }
        return t;
      })
    }));

    try {
      const updatedSubtask = await updateAgendaSubtask(subtaskId, updates);
      set((state) => ({
        tasks: state.tasks.map(t => {
          if (t.id === taskId) {
            return { ...t, subtasks: t.subtasks?.map(s => s.id === subtaskId ? updatedSubtask : s) || [] };
          }
          return t;
        })
      }));
    } catch (error) {
      console.error('Failed to update subtask:', error);
      set({ tasks: previousTasks });
    }
  },

  deleteSubtask: async (taskId, subtaskId) => {
    const previousTasks = get().tasks;
    set((state) => ({
      tasks: state.tasks.map(t => {
        if (t.id === taskId) {
          return { ...t, subtasks: t.subtasks?.filter(s => s.id !== subtaskId) || [] };
        }
        return t;
      })
    }));

    try {
      await deleteAgendaSubtask(subtaskId);
    } catch (error) {
      console.error('Failed to delete subtask:', error);
      set({ tasks: previousTasks });
    }
  }
}));
