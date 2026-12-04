import { useEffect, useState, type FormEvent } from "react";
import { useQuizStore } from "../../stores/quizStore";
import { useNavigate } from "react-router-dom";
import QuizCard from "../../components/quiz/QuizCard";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Select } from "../../components/ui/select";
import LoadingSpinner from "../../components/common/LoadingSpinner";
import { PlusCircle, BookOpen, Search, ChevronLeft, ChevronRight } from "lucide-react";
import { toast } from "../../hooks/useToast";
import ConfirmDialog from "../../components/common/ConfirmDialog";

type StatusFilter = "" | "published" | "draft";
type SortOption = "newest" | "oldest" | "title";

export default function QuizManagePage() {
  const { quizzes, meta, loading, fetchQuizzes, updateQuiz, deleteQuiz } = useQuizStore();
  const navigate = useNavigate();

  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<StatusFilter>("");
  const [sort, setSort] = useState<SortOption>("newest");
  const [page, setPage] = useState(1);
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [publishConfirmQuiz, setPublishConfirmQuiz] = useState<{ id: string; title: string; isPublished: boolean } | null>(null);
  const [deleteConfirmQuiz, setDeleteConfirmQuiz] = useState<{ id: string; title: string } | null>(null);

  useEffect(() => {
    fetchQuizzes({
      page,
      search: search || undefined,
      status: status || undefined,
      sort,
    });
  }, [fetchQuizzes, page, search, status, sort]);

  const submitSearch = (event: FormEvent) => {
    event.preventDefault();
    setPage(1);
    setSearch(searchInput.trim());
  };

  const togglePublish = async (quiz: { id: string; isPublished: boolean; title: string }) => {
    const current = quizzes.find((item) => item.id === quiz.id);
    if (quiz.isPublished || (current?.isLocked && !quiz.isPublished)) {
      setPublishConfirmQuiz({ id: quiz.id, title: quiz.title, isPublished: quiz.isPublished });
      return;
    }
    await applyPublish(quiz);
  };

  const applyPublish = async (quiz: { id: string; isPublished: boolean; title: string }) => {
    setPublishingId(quiz.id);
    try {
      await updateQuiz(quiz.id, { isPublished: !quiz.isPublished });
      toast.success(quiz.isPublished ? "Quiz unpublished" : "Quiz published!", quiz.title);
    } catch (err) {
      toast.error("Failed to update quiz", (err as Error).message);
    } finally {
      setPublishingId(null);
    }
  };

  const handleDelete = async (quiz: { id: string; title: string }) => {
    setDeleteConfirmQuiz(quiz);
  };

  const deleteQuizNow = async (quiz: { id: string; title: string }) => {
    setDeletingId(quiz.id);
    try {
      await deleteQuiz(quiz.id);
      toast.success("Quiz deleted", quiz.title);
    } catch (err) {
      toast.error("Failed to delete quiz", (err as Error).message);
    } finally {
      setDeletingId(null);
    }
  };

  const hasFilters = Boolean(search || status || sort !== "newest");

  return (
    <div className="space-y-6 animate-slide-up">
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <BookOpen className="h-4 w-4 text-primary" />
            <span className="text-xs font-display font-semibold uppercase tracking-wider text-primary">
              Quizzes
            </span>
          </div>
          <h1 className="font-display text-2xl font-bold">My Quizzes</h1>
          <p className="text-muted-foreground mt-1">Create and manage your quizzes</p>
        </div>
        <Button onClick={() => navigate("/teacher/create")} className="shrink-0">
          <PlusCircle className="h-4 w-4 mr-2" /> Create Quiz
        </Button>
      </div>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <form onSubmit={submitSearch} className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchInput}
            onChange={(event) => setSearchInput(event.target.value)}
            placeholder="Search quizzes…"
            className="pl-9"
            aria-label="Search quizzes"
          />
        </form>
        <Select
          value={status}
          onChange={(val) => {
            setStatus(val as StatusFilter);
            setPage(1);
          }}
          className="sm:w-36"
          aria-label="Filter by status"
          options={[
            { value: "", label: "All statuses" },
            { value: "published", label: "Published" },
            { value: "draft", label: "Drafts" },
          ]}
        />
        <Select
          value={sort}
          onChange={(val) => {
            setSort(val as SortOption);
            setPage(1);
          }}
          className="sm:w-36"
          aria-label="Sort quizzes"
          options={[
            { value: "newest", label: "Newest first" },
            { value: "oldest", label: "Oldest first" },
            { value: "title", label: "Title A-Z" },
          ]}
        />
      </div>

      {loading && quizzes.length === 0 ? (
        <LoadingSpinner className="mt-20" />
      ) : quizzes.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border p-16 text-center">
          <BookOpen className="mx-auto h-10 w-10 text-muted-foreground/40 mb-3" />
          <p className="text-muted-foreground mb-4">
            {hasFilters ? "No quizzes match your filters." : "No quizzes yet. Create your first one!"}
          </p>
          {hasFilters ? (
            <Button
              variant="outline"
              onClick={() => {
                setSearchInput("");
                setSearch("");
                setStatus("");
                setSort("newest");
                setPage(1);
              }}
            >
              Clear filters
            </Button>
          ) : (
            <Button onClick={() => navigate("/teacher/create")}>
              <PlusCircle className="h-4 w-4 mr-2" /> Create Quiz
            </Button>
          )}
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {quizzes.map((quiz) => (
            <QuizCard
              key={quiz.id}
              quiz={quiz}
              isTeacher
              onTogglePublish={togglePublish}
              publishing={publishingId === quiz.id}
              onDelete={handleDelete}
              deleting={deletingId === quiz.id}
            />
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
      <ConfirmDialog
        open={Boolean(publishConfirmQuiz)}
        onOpenChange={(open) => !open && setPublishConfirmQuiz(null)}
        title={publishConfirmQuiz?.isPublished ? "Unpublish quiz?" : "Republish locked quiz?"}
        description={publishConfirmQuiz?.isPublished ? `“${publishConfirmQuiz.title}” will no longer be available to students until it is published again.` : publishConfirmQuiz ? `“${publishConfirmQuiz.title}” has already started or has attempts. Structural editing will remain locked. Do you want to publish it anyway?` : ""}
        confirmLabel={publishConfirmQuiz?.isPublished ? "Unpublish quiz" : "Publish anyway"}
        variant="default"
        onConfirm={() => {
          if (publishConfirmQuiz) void applyPublish(publishConfirmQuiz);
          setPublishConfirmQuiz(null);
        }}
      />
      <ConfirmDialog
        open={Boolean(deleteConfirmQuiz)}
        onOpenChange={(open) => !open && setDeleteConfirmQuiz(null)}
        title="Delete quiz?"
        description={deleteConfirmQuiz ? `This permanently deletes “${deleteConfirmQuiz.title}”, including attempts and questions.` : ""}
        confirmLabel="Delete quiz"
        onConfirm={() => {
          if (deleteConfirmQuiz) void deleteQuizNow(deleteConfirmQuiz);
          setDeleteConfirmQuiz(null);
        }}
      />
    </div>
  );
}
