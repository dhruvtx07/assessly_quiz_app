import { create } from "zustand";
import { api } from "../lib/api";
import { cache } from "../lib/cache";
import type { Quiz, Question, QuizPage, QuizPageMeta } from "../types";

export interface FetchQuizParams {
  page?: number;
  limit?: number;
  search?: string;
  category?: string;
  status?: "published" | "draft";
  sort?: "newest" | "oldest" | "title";
}

interface QuizState {
  quizzes: Quiz[];
  meta: QuizPageMeta | null;
  currentQuiz: Quiz | null;
  loading: boolean;
  error: string | null;
  fetchQuizzes: (params?: FetchQuizParams) => Promise<void>;
  fetchQuiz: (id: string) => Promise<void>;
  createQuiz: (data: Partial<Quiz>) => Promise<Quiz>;
  updateQuiz: (id: string, data: Partial<Quiz>) => Promise<Quiz>;
  deleteQuiz: (id: string) => Promise<void>;
  addQuestion: (quizId: string, data: Partial<Question>) => Promise<Question>;
  updateQuestion: (id: string, data: Partial<Question>) => Promise<Question>;
  deleteQuestion: (id: string) => Promise<void>;
  clearCurrent: () => void;
}

function buildQuery(params: FetchQuizParams): string {
  const query = new URLSearchParams();
  if (params.page) query.set("page", String(params.page));
  if (params.limit) query.set("limit", String(params.limit));
  if (params.search?.trim()) query.set("search", params.search.trim());
  if (params.category?.trim()) query.set("category", params.category.trim());
  if (params.status) query.set("status", params.status);
  if (params.sort) query.set("sort", params.sort);
  return query.toString();
}

export const useQuizStore = create<QuizState>((set) => ({
  quizzes: [],
  meta: null,
  currentQuiz: null,
  loading: false,
  error: null,

  fetchQuizzes: async (params = {}) => {
    const query = buildQuery(params);
    const cacheKey = `quizzes:list:${query || "default"}`;
    const stale = cache.get<QuizPage>(cacheKey);
    if (stale) {
      set({ quizzes: stale.items, meta: stale.meta, loading: false });
    } else {
      set({ loading: true, error: null });
    }

    const unsub = cache.subscribe<QuizPage>(cacheKey, (fresh) => {
      set({ quizzes: fresh.items, meta: fresh.meta });
      unsub();
    });
    try {
      const data = await cache.fetch<QuizPage>(cacheKey, () =>
        api.get<QuizPage>(`/quizzes${query ? `?${query}` : ""}`)
      );
      set({ quizzes: data.items, meta: data.meta, loading: false });
    } catch (err) {
      set({ error: (err as Error).message, loading: false });
      unsub();
    }
  },

  fetchQuiz: async (id: string) => {
    const stale = cache.get<Quiz>(`quiz:${id}`);
    if (stale) {
      set({ currentQuiz: stale, loading: false });
    } else {
      set({ loading: true, error: null });
    }
    const unsub = cache.subscribe<Quiz>(`quiz:${id}`, (fresh) => {
      set({ currentQuiz: fresh });
      unsub();
    });
    try {
      const quiz = await cache.fetch<Quiz>(`quiz:${id}`, () => api.get<Quiz>(`/quizzes/${id}`));
      set({ currentQuiz: quiz, loading: false });
    } catch (err) {
      set({ error: (err as Error).message, loading: false });
      unsub();
    }
  },

  createQuiz: async (data: Partial<Quiz>) => {
    const quiz = await api.post<Quiz>("/quizzes", data as Record<string, unknown>);
    set((state) => ({ quizzes: [quiz, ...state.quizzes] }));
    cache.invalidate("teacher:dashboard");
    cache.invalidatePrefix("quizzes:list");
    cache.invalidatePrefix("quizzes:student:");
    return quiz;
  },

  updateQuiz: async (id: string, data: Partial<Quiz>) => {
    const quiz = await api.put<Quiz>(`/quizzes/${id}`, data as Record<string, unknown>);
    set((state) => ({
      quizzes: state.quizzes.map((q) => (q.id === id ? { ...q, ...quiz } : q)),
      currentQuiz: quiz,
    }));
    cache.invalidate("teacher:dashboard");
    cache.invalidate("teacher:overview");
    cache.invalidatePrefix("quizzes:list");
    cache.invalidate(`quiz:${id}`);
    cache.invalidatePrefix("quizzes:student:");
    return quiz;
  },

  deleteQuiz: async (id: string) => {
    await api.delete(`/quizzes/${id}`);
    set((state) => ({
      quizzes: state.quizzes.filter((q) => q.id !== id),
    }));
    cache.invalidate("teacher:dashboard");
    cache.invalidate("teacher:overview");
    cache.invalidatePrefix("quizzes:list");
    cache.invalidate(`quiz:${id}`);
    cache.invalidatePrefix("quizzes:student:");
    cache.invalidate(`leaderboard:${id}`);
    cache.invalidate(`analytics:${id}`);
    cache.invalidate(`students:${id}`);
  },

  addQuestion: async (quizId: string, data: Partial<Question>) => {
    return api.post<Question>(`/${quizId}/questions`, data as Record<string, unknown>);
  },

  updateQuestion: async (id: string, data: Partial<Question>) => {
    return api.put<Question>(`/questions/${id}`, data as Record<string, unknown>);
  },

  deleteQuestion: async (id: string) => {
    await api.delete(`/questions/${id}`);
  },

  clearCurrent: () => set({ currentQuiz: null }),
}));
