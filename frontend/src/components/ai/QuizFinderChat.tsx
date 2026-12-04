import { useState } from "react";
import { Link } from "react-router-dom";
import { MessageSquare, Send, X, Sparkles, Loader2 } from "lucide-react";
import { api } from "../../lib/api";
import { Button } from "../ui/button";
import { Input } from "../ui/input";

interface RecommendedQuiz {
  id: string;
  title: string;
  category?: string | null;
  questionCount: number;
  attemptCount: number;
}

interface ChatMessage {
  role: "user" | "assistant";
  text: string;
  quizzes?: RecommendedQuiz[];
}

export default function QuizFinderChat() {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      role: "assistant",
      text: "Hi! Ask me to find a quiz by topic, category, or keyword (e.g., 'Find me a JavaScript or science quiz').",
    },
  ]);

  const sendMessage = async () => {
    const q = input.trim();
    if (!q || loading) return;
    setMessages((prev) => [...prev, { role: "user", text: q }]);
    setInput("");
    setLoading(true);
    try {
      const data = await api.post<{ reply: string; quizzes?: RecommendedQuiz[] }>("/ai/chat", { message: q });
      setMessages((prev) => [
        ...prev,
        { role: "assistant", text: data.reply, quizzes: data.quizzes ?? [] },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        { role: "assistant", text: "Sorry, I couldn't search quizzes right now. Please try again." },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed bottom-5 right-5 z-40">
      {!open ? (
        <Button
          onClick={() => setOpen(true)}
          className="rounded-full h-12 px-4 shadow-lg gap-2"
        >
          <Sparkles className="h-4 w-4" />
          <span className="text-sm font-medium">Quiz Finder AI</span>
        </Button>
      ) : (
        <div className="w-[calc(100vw-2rem)] sm:w-96 rounded-xl border border-border bg-card shadow-2xl flex flex-col overflow-hidden">
          <div className="px-4 py-3 bg-primary/10 border-b border-border flex items-center justify-between">
            <div className="flex items-center gap-2 font-semibold text-sm">
              <MessageSquare className="h-4 w-4 text-primary" />
              Quiz Finder Assistant
            </div>
            <button onClick={() => setOpen(false)} className="text-muted-foreground hover:text-foreground">
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="p-3 space-y-3 max-h-80 overflow-y-auto text-sm">
            {messages.map((m, i) => (
              <div key={i} className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}>
                <div
                  className={`rounded-lg px-3 py-2 max-w-[85%] ${
                    m.role === "user"
                      ? "bg-primary text-primary-foreground"
                      : "bg-muted text-foreground"
                  }`}
                >
                  <p className="whitespace-pre-wrap">{m.text}</p>
                </div>
                {m.quizzes && m.quizzes.length > 0 && (
                  <div className="mt-2 space-y-1.5 w-full">
                    {m.quizzes.map((qz) => (
                      <Link
                        key={qz.id}
                        to={`/student/quizzes/${qz.id}`}
                        onClick={() => setOpen(false)}
                        className="block rounded-md border border-border bg-background/70 p-2 hover:border-primary transition-colors"
                      >
                        <div className="font-medium text-xs text-foreground">{qz.title}</div>
                        <div className="text-[11px] text-muted-foreground">
                          {qz.category || "General"} · {qz.questionCount} questions · {qz.attemptCount} attempts
                        </div>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            ))}
            {loading && (
              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Searching quizzes...
              </div>
            )}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage();
            }}
            className="p-2.5 border-t border-border flex gap-2"
          >
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Find a quiz on..."
              className="h-9 text-sm"
            />
            <Button type="submit" size="sm" disabled={loading || !input.trim()} className="h-9 px-3">
              <Send className="h-4 w-4" />
            </Button>
          </form>
        </div>
      )}
    </div>
  );
}
