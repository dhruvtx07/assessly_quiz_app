import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { api } from "../../lib/api";
import { cache } from "../../lib/cache";
import QuizCard from "../../components/quiz/QuizCard";
import LoadingSpinner from "../../components/common/LoadingSpinner";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Select } from "../../components/ui/select";
import { BookOpen, ChevronLeft, ChevronRight, Search } from "lucide-react";
import type { QuizPage, QuizPageMeta } from "../../types";

const PAGE_SIZE = 12;
type SortOption = "newest" | "oldest" | "title";

function buildCacheKey(page: number, search: string, category: string, sort: SortOption): string {
  const params = new URLSearchParams({ page: String(page), limit: String(PAGE_SIZE), sort });
  if (search.trim()) params.set("search", search.trim());
  if (category.trim()) params.set("category", category.trim());
  return `quizzes:student:${params.toString()}`;
}

const INITIAL_CACHE_KEY = buildCacheKey(1, "", "", "newest");

export default function QuizListPage() {
  const [quizzes, setQuizzes] = useState(() => cache.get<QuizPage>(INITIAL_CACHE_KEY)?.items ?? []);
  const [meta, setMeta] = useState<QuizPageMeta | null>(
    () => cache.get<QuizPage>(INITIAL_CACHE_KEY)?.meta ?? null
  );
  const [loading, setLoading] = useState<boolean>(() => !cache.get<QuizPage>(INITIAL_CACHE_KEY));
  const [error, setError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [categoryInput, setCategoryInput] = useState("");
  const [category, setCategory] = useState("");
  const [sort, setSort] = useState<SortOption>("newest");
  // Keep one subscription per active cache key. The stale-while-revalidate
  // cache returns cached data first and refreshes in the background, so the
  // subscription must stay alive long enough to receive that fresh data.
  const unsubscribeRef = useRef<(() => void) | null>(null);

  const loadPage = useCallback(
    async (targetPage: number, targetSearch: string, targetCategory: string, targetSort: SortOption) => {
      const params = new URLSearchParams({ page: String(targetPage), limit: String(PAGE_SIZE), sort: targetSort });
      if (targetSearch.trim()) params.set("search", targetSearch.trim());
      if (targetCategory.trim()) params.set("category", targetCategory.trim());
      const cacheKey = buildCacheKey(targetPage, targetSearch, targetCategory, targetSort);

      unsubscribeRef.current?.();
      unsubscribeRef.current = null;

      const stale = cache.get<QuizPage>(cacheKey);
      if (stale) {
        setQuizzes(stale.items);
        setMeta(stale.meta);
        setLoading(false);
      } else {
        setLoading(true);
      }
      setError(null);

      unsubscribeRef.current = cache.subscribe<QuizPage>(cacheKey, (fresh) => {
        setQuizzes(fresh.items);
        setMeta(fresh.meta);
        setLoading(false);
      });

      try {
        const data = await cache.fetch<QuizPage>(cacheKey, () =>
          api.get<QuizPage>(`/quizzes?${params.toString()}`)
        );
        setQuizzes(data.items);
        setMeta(data.meta);
        setLoading(false);
      } catch (err) {
        setError((err as Error).message);
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    loadPage(page, search, category, sort);
  }, [page, search, category, sort, loadPage]);

  useEffect(
    () => () => {
      unsubscribeRef.current?.();
      unsubscribeRef.current = null;
    },
    []
  );

  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
    setCategory(categoryInput.trim());
  };

  const clearFilters = () => {
    setSearchInput("");
    setCategoryInput("");
    setSearch("");
    setCategory("");
    setSort("newest");
    setPage(1);
  };

  const hasFilters = Boolean(search || category || sort !== "newest");

  if (loading) return <LoadingSpinner className="mt-20" />;

  return (
    <div className="space-y-6 animate-slide-up">
      <div>
        <div className="flex items-center gap-2 mb-1">
          <BookOpen className="h-4 w-4 text-primary" />
          <span className="text-xs font-display font-semibold uppercase tracking-wider text-primary">
            Library
          </span>
        </div>
        <h1 className="font-display text-2xl font-bold">Available Quizzes</h1>
        <p className="text-muted-foreground mt-1">Choose a quiz to test your knowledge</p>
      </div>

      <form onSubmit={submitSearch} className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search quizzes…"
            className="pl-9"
            aria-label="Search quizzes"
          />
        </div>
        <Input
          value={categoryInput}
          onChange={(event) => setCategoryInput(event.target.value)}
          placeholder="Category"
          className="sm:w-40"
          aria-label="Filter by category"
        />
        <Select
          value={sort}
          onChange={(val) => {
            setSort(val as SortOption);
            setPage(1);
          }}
          className="sm:w-40"
          aria-label="Sort quizzes"
          options={[
            { value: "newest", label: "Newest first" },
            { value: "oldest", label: "Oldest first" },
            { value: "title", label: "Title A-Z" },
          ]}
        />
        <Button type="submit" variant="outline">Search</Button>
      </form>

      {error && (
        <div className="rounded-lg border border-destructive/20 bg-destructive/10 p-3 text-sm text-destructive">
          {error}
        </div>
      )}

      {quizzes.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-16 text-center">
          <BookOpen className="mx-auto h-10 w-10 text-muted-foreground/40 mb-3" />
          <p className="text-muted-foreground">
            {hasFilters ? "No quizzes match your filters." : "No quizzes available yet. Check back later!"}
          </p>
          {hasFilters && (
            <Button variant="outline" className="mt-4" onClick={clearFilters}>
              Clear filters
            </Button>
          )}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {quizzes.map((quiz) => (
            <QuizCard key={quiz.id} quiz={quiz} />
          ))}
        </div>
      )}

      {meta && meta.totalPages > 1 && (
        <div className="flex items-center justify-between pt-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPage((prev) => Math.max(prev - 1, 1))}
            disabled={page <= 1}
          >
            <ChevronLeft className="h-4 w-4 mr-1" /> Previous
          </Button>
          <span className="text-sm text-muted-foreground font-medium">
            Page {meta.page} of {meta.totalPages}
          </span>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPage((prev) => Math.min(prev + 1, meta.totalPages))}
            disabled={page >= meta.totalPages}
          >
            Next <ChevronRight className="h-4 w-4 ml-1" />
          </Button>
        </div>
      )}
    </div>
  );
}
