import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { DynamicAnniversaryForm } from './DynamicAnniversaryForm';
import { AnniversaryTimeline } from './AnniversaryTimeline';
import { Plus, Trash2, Pencil, LayoutGrid, List } from 'lucide-react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { createClient } from '@/lib/supabase/client';
import type { Anniversary } from '@/utils/anniversaryCalculator';
import { parseBaseDate } from '@/utils/anniversaryDate';

export function AnniversarySettingsView() {
  const [viewMode, setViewMode] = useState<'grid' | 'timeline'>('grid');
  const [isAdding, setIsAdding] = useState(false);
  const [editingAnn, setEditingAnn] = useState<Anniversary | null>(null);
  const supabase = createClient();
  const queryClient = useQueryClient();

  // 인증 서버 왕복 없이 로컬 세션에서 사용자 ID를 얻는다(권한은 RLS가 판단).
  const getSessionUserId = async () => {
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user?.id) throw new Error('다시 로그인해 주세요.');
    return session.user.id;
  };

  // 기념일이 바뀌면 설정 목록·오버레이·다가오는 기념일(['anniversaries'] 아래)과 월 보기 스냅샷을 함께 갱신한다.
  const invalidateAnniversaryViews = () => {
    queryClient.invalidateQueries({ queryKey: ['anniversaries_list'] });
    queryClient.invalidateQueries({ queryKey: ['anniversaries'] });
    queryClient.invalidateQueries({ queryKey: ['calendar-month'] });
  };

  const { data: anniversaries } = useQuery({
    queryKey: ['anniversaries_list'],
    queryFn: async () => {
      const userId = await getSessionUserId();
      const { data, error } = await supabase.from('anniversaries').select('*').eq('user_id', userId).is('deleted_at', null);
      if (error) throw error;
      return data as Anniversary[];
    }
  });

  const addMutation = useMutation({
    mutationFn: async (newAnn: Partial<Anniversary>) => {
      const userId = await getSessionUserId();
      const { error } = await supabase.from('anniversaries').insert([{ ...newAnn, user_id: userId }]);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidateAnniversaryViews();
      setIsAdding(false);
    },
    onError: (err) => {
      console.error('Mutation error:', err);
      alert('저장 중 오류가 발생했습니다: ' + err.message);
    }
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from('anniversaries').update({ deleted_at: new Date().toISOString() }).eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidateAnniversaryViews();
    },
    onError: (err) => {
      alert('삭제 중 오류가 발생했습니다: ' + err.message);
    }
  });

  const editMutation = useMutation({
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    mutationFn: async (updatedAnn: any) => {
      const userId = await getSessionUserId();
      const { error } = await supabase.from('anniversaries').update({
        preset_type: updatedAnn.preset_type,
        title: updatedAnn.title,
        base_date: updatedAnn.base_date,
        is_lunar: updatedAnn.is_lunar,
        calculation_rule: updatedAnn.calculation_rule
      }).eq('id', updatedAnn.id).eq('user_id', userId);
      if (error) throw error;
    },
    onSuccess: () => {
      invalidateAnniversaryViews();
      setEditingAnn(null);
    },
    onError: (err) => {
      alert('수정 중 오류가 발생했습니다: ' + err.message);
    }
  });

  return (
    <AnimatePresence>
      <motion.div 
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -10 }}
        transition={{ type: 'spring', damping: 25, stiffness: 200 }}
        className="h-full overflow-y-auto"
      >
        <div className="max-w-5xl mx-auto py-6 h-full flex flex-col">
          <AnimatePresence mode="wait">
            {isAdding || editingAnn ? (
              <motion.div 
                key="form"
                className="flex-1 flex items-center justify-center"
              >
                <DynamicAnniversaryForm 
                  initialData={editingAnn}
                  onSubmit={(data) => {
                    // 저장 중 다시 누르면 같은 기념일이 두 번 만들어졌다.
                    if (addMutation.isPending || editMutation.isPending) return;
                    if (editingAnn) editMutation.mutate(data);
                    else addMutation.mutate(data);
                  }} 
                  onCancel={() => { setIsAdding(false); setEditingAnn(null); }} 
                />
              </motion.div>
            ) : (
              <motion.div 
                key="grid"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="flex-1"
              >
                {/* Header Actions */}
                <div className="flex justify-end mb-6 space-x-2">
                  <button 
                    onClick={() => setViewMode('grid')}
                    className={`p-2 rounded-xl transition-colors ${viewMode === 'grid' ? 'bg-slate-200 text-foreground' : 'text-muted-foreground hover:bg-muted'}`}
                    title="그리드 뷰"
                  >
                    <LayoutGrid className="w-5 h-5" />
                  </button>
                  <button 
                    onClick={() => setViewMode('timeline')}
                    className={`p-2 rounded-xl transition-colors ${viewMode === 'timeline' ? 'bg-slate-200 text-foreground' : 'text-muted-foreground hover:bg-muted'}`}
                    title="타임라인 뷰"
                  >
                    <List className="w-5 h-5" />
                  </button>
                </div>

                {viewMode === 'grid' ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                  
                  {/* Add New Button Card */}
                  <motion.button
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => setIsAdding(true)}
                    className="h-[220px] border-2 border-dashed border-slate-300 bg-muted/50 hover:bg-muted/50 hover:border-slate-400 rounded-3xl flex flex-col items-center justify-center text-foreground transition-colors shadow-sm"
                  >
                    <div className="w-14 h-14 bg-card rounded-2xl shadow-sm flex items-center justify-center mb-4 text-muted-foreground">
                      <Plus className="w-8 h-8" />
                    </div>
                    <span className="font-bold text-lg">새로운 기념일</span>
                  </motion.button>

                  {/* Anniversary Cards */}
                  {anniversaries?.map((ann) => {
                    // Styles & Logic
                    let gradientClass = 'from-slate-900 to-slate-800 shadow-slate-900/20 text-slate-50 ring-slate-500/30';
                    let presetLabel = '✨ 기념일';
                    
                    if (ann.preset_type === 'COUPLE') {
                      gradientClass = 'from-slate-900 to-rose-950/90 shadow-rose-900/20 text-rose-50 ring-rose-500/30';
                      presetLabel = '💕 연인/커플';
                    } else if (ann.preset_type === 'BIRTHDAY' || ann.preset_type === 'LUNAR_BIRTHDAY') {
                      gradientClass = 'from-slate-900 to-amber-950/90 shadow-amber-900/20 text-amber-50 ring-amber-500/30';
                      presetLabel = '🎂 생일';
                    } else if (ann.preset_type === 'EXAM') {
                      gradientClass = 'from-slate-900 to-red-950/90 shadow-red-900/20 text-red-50 ring-red-500/30';
                      presetLabel = '📝 시험/디데이';
                    } else if (ann.preset_type === 'PAYDAY') {
                      gradientClass = 'from-slate-900 to-emerald-950/90 shadow-emerald-900/20 text-emerald-50 ring-emerald-500/30';
                      presetLabel = '💰 월급/정기일';
                    } else if (ann.preset_type === 'CUSTOM') {
                      gradientClass = 'from-slate-900 to-indigo-950/90 shadow-indigo-900/20 text-indigo-50 ring-indigo-500/30';
                      presetLabel = '✨ 직접 설정';
                    }

                    // Simple Hero text logic
                    const baseDate = parseBaseDate(ann.base_date);
                    const today = new Date();
                    today.setHours(0,0,0,0);
                    const diffDays = Math.floor((today.getTime() - baseDate.getTime()) / (1000 * 60 * 60 * 24));
                    
                    let heroText = '';
                    if (ann.preset_type === 'COUPLE' || ann.preset_type === 'CUSTOM') {
                      heroText = diffDays < 0 ? `D${diffDays}` : `D+${diffDays + 1}`;
                    } else if (ann.preset_type === 'EXAM') {
                      heroText = diffDays > 0 ? `D+${diffDays}` : (diffDays === 0 ? 'D-Day' : `D${diffDays}`);
                    } else if (ann.preset_type === 'PAYDAY') {
                      heroText = '매월 정기일';
                    } else {
                      heroText = '매년 반복';
                    }

                    return (
                      <motion.div 
                        key={ann.id}
                        initial={{ opacity: 0, scale: 0.95, y: 10 }}
                        animate={{ opacity: 1, scale: 1, y: 0 }}
                        whileHover={{ y: -5, scale: 1.02 }}
                        className={`h-[220px] bg-gradient-to-br ${gradientClass} rounded-[2rem] p-6 shadow-xl relative group flex flex-col justify-between overflow-hidden ring-1 ring-inset`}
                      >
                        {/* Background Overlay Glow */}
                        <div className="absolute top-0 left-0 w-full h-full bg-card/5 opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none" />

                        <div className="relative z-10 flex justify-between items-start">
                          <div className="px-3 py-1 bg-black/20 backdrop-blur-md text-white/90 text-xs font-bold rounded-full tracking-wider border border-transparent/10 shadow-inner">
                            {presetLabel}
                          </div>
                          
                          {/* Hover Action Buttons */}
                          <div className="opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-300 flex items-center space-x-2 bg-black/40 backdrop-blur-md p-1.5 rounded-2xl border border-transparent/10">
                            <button 
                              onClick={() => setEditingAnn(ann)}
                              className="w-8 h-8 rounded-xl flex items-center justify-center text-white/70 hover:text-white hover:bg-card/20 transition-colors"
                              title="수정"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button 
                              onClick={() => deleteMutation.mutate(ann.id)}
                              className="w-8 h-8 rounded-xl flex items-center justify-center text-white/70 hover:text-rose-400 hover:bg-rose-500/20 transition-colors"
                              title="삭제"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>

                        <div className="relative z-10 mt-auto space-y-3">
                          <h3 className="text-4xl font-black text-white tracking-tighter drop-shadow-md">
                            {heroText}
                          </h3>
                          <div className="space-y-1">
                            <p className="text-lg font-bold text-white/90 leading-tight line-clamp-1">{ann.title}</p>
                            <p className="text-sm font-medium text-white/50 flex items-center">
                              <span className="w-2 h-2 rounded-full bg-card/30 mr-2" />
                              {ann.is_lunar ? '음력 ' : ''}{ann.base_date}
                            </p>
                          </div>
                        </div>
                      </motion.div>
                    );
                  })}
                </div>
                ) : (
                  <div className="bg-muted/50 rounded-3xl p-6 border border-border">
                    <AnniversaryTimeline 
                      anniversaries={anniversaries || []}
                      onEdit={setEditingAnn}
                      onDelete={(id) => deleteMutation.mutate(id)}
                    />
                  </div>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    </AnimatePresence>
  );
}
