import { useState, type FormEvent } from "react";
import { api } from "../../lib/api";
import { Card, CardContent } from "../ui/card";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Badge } from "../ui/badge";
import { Select } from "../ui/select";
import { Sparkles, Loader2, Check, X, RefreshCw } from "lucide-react";
import { toast } from "../../hooks/useToast";
import type { DraftQuestion } from "./QuestionEditorCard";
import { aiFrontendConfig } from "../../config/ai";

interface AIQuestionGeneratorCardProps {
  onAppend: (generated: DraftQuestion[]) => void;
  onClose?: () => void;
}

interface RawAIQuestion {
  type: DraftQuestion["type"];
  section?: string | null;
  text: string;
  options?: Array<{ text: string; isCorrect: boolean }> | null;
  correctAnswer?: string | null;
  points: number;
}

function toDraft(q: RawAIQuestion): DraftQuestion {
  return {
    clientId: crypto.randomUUID(),
    type: q.type || "MCQ",
    section: q.section ?? "",
    text: q.text,
    options: (q.options ?? []).map((o) => ({
      text: o.text,
      isCorrect: Boolean(o.isCorrect),
      imageUrl: null,
    })),
    correctAnswer: q.correctAnswer ?? "",
    points: q.points || 1,
    negativePoints: 0,
    imageUrl: null,
    saved: false,
  };
}

export default function AIQuestionGeneratorCard({ onAppend, onClose }: AIQuestionGeneratorCardProps) {
  const [topic, setTopic] = useState("");
  const [count, setCount] = useState(5);
  const [difficulty, setDifficulty] = useState<"easy" | "medium" | "hard">("medium");
  const [provider, setProvider] = useState<"gemini" | "openai">(aiFrontendConfig.provider);
  const [apiKey, setApiKey] = useState("");
  const [generating, setGenerating] = useState(false);
  const [suggestions, setSuggestions] = useState<DraftQuestion[]>([]);
  const [regenIds, setRegenIds] = useState<Set<string>>(new Set());

  const handleGenerate = async (e: FormEvent) => {
    e.preventDefault();
    if (!topic.trim()) return;
    setGenerating(true);
    try {
      const data = await api.post<{ questions: RawAIQuestion[] }>("/ai/generate-questions", {
        topic: topic.trim(),
        count,
        difficulty,
        provider,
        ...(aiFrontendConfig.enableBYOK && apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      });
      const generated = (data.questions ?? []).map(toDraft);
      setSuggestions(generated);
      if (generated.length === 0) {
        toast.error("No questions returned", "Try refining your topic.");
      }
    } catch (err) {
      toast.error("AI generation failed", (err as Error).message);
    } finally {
      setGenerating(false);
    }
  };

  const acceptOne = (clientId: string) => {
    const target = suggestions.find((s) => s.clientId === clientId);
    if (!target) return;
    onAppend([target]);
    setSuggestions((prev) => prev.filter((s) => s.clientId !== clientId));
    toast.success("Question added to quiz");
  };

  const declineOne = (clientId: string) => {
    setSuggestions((prev) => prev.filter((s) => s.clientId !== clientId));
  };

  const regenerateOne = async (q: DraftQuestion) => {
    setRegenIds((prev) => new Set(prev).add(q.clientId));
    try {
      const data = await api.post<{ question: RawAIQuestion }>("/ai/enhance-question", {
        action: "regenerate",
        question: {
          type: q.type,
          text: q.text,
          section: q.section || topic.trim() || null,
          options: q.options.map((o) => ({ text: o.text, isCorrect: o.isCorrect })),
          correctAnswer: q.correctAnswer || null,
          points: q.points,
        },
        provider,
        ...(aiFrontendConfig.enableBYOK && apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      });
      const replacement = toDraft(data.question);
      setSuggestions((prev) => prev.map((s) => (s.clientId === q.clientId ? replacement : s)));
    } catch (err) {
      toast.error("Regenerate failed", (err as Error).message);
    } finally {
      setRegenIds((prev) => {
        const next = new Set(prev);
        next.delete(q.clientId);
        return next;
      });
    }
  };

  const acceptAll = () => {
    if (suggestions.length === 0) return;
    onAppend(suggestions);
    toast.success(`Added ${suggestions.length} AI-generated question(s)`, "Click 'Save all changes' to persist them.");
    setSuggestions([]);
    onClose?.();
  };

  const declineAll = () => {
    setSuggestions([]);
  };

  return (
    <Card className="border-primary/30">
      <CardContent className="pt-5 space-y-4">
        <form onSubmit={handleGenerate} className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-sm flex items-center gap-1.5">
              <Sparkles className="h-4 w-4 text-primary" /> AI Question Generator
            </span>
          </div>
          <Input
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="Topic (e.g. Photosynthesis, React Hooks, World War II)"
            required
          />
          <div className={aiFrontendConfig.enableModelSelection ? "grid grid-cols-3 gap-2" : "grid grid-cols-2 gap-2"}>
            <Input
              type="number"
              min={1}
              max={20}
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
              placeholder="Count"
            />
            <Select
              value={difficulty}
              onChange={(v) => setDifficulty(v as "easy" | "medium" | "hard")}
              options={[
                { value: "easy", label: "Easy" },
                { value: "medium", label: "Medium" },
                { value: "hard", label: "Hard" },
              ]}
            />
            {aiFrontendConfig.enableModelSelection && (
              <Select
                value={provider}
                onChange={(v) => setProvider(v as "gemini" | "openai")}
                options={[
                  { value: "gemini", label: "Gemini" },
                  { value: "openai", label: "OpenAI" },
                ]}
              />
            )}
          </div>
          {aiFrontendConfig.enableBYOK && (
            <Input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="Optional: Your own API key (bypasses usage limits)"
            />
          )}
          <Button type="submit" size="sm" disabled={generating} className="w-full gap-1.5">
            {generating && <Loader2 className="h-4 w-4 animate-spin" />}
            {suggestions.length > 0 ? "Regenerate All" : "Generate Questions"}
          </Button>
        </form>

        {suggestions.length > 0 && (
          <div className="space-y-3 pt-3 border-t border-border">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold uppercase tracking-wider text-primary">
                Review AI Suggestions ({suggestions.length})
              </span>
              <div className="flex gap-1.5">
                <Button type="button" size="sm" variant="outline" onClick={declineAll} className="h-7 text-xs gap-1">
                  <X className="h-3.5 w-3.5" /> Decline All
                </Button>
                <Button type="button" size="sm" onClick={acceptAll} className="h-7 text-xs gap-1">
                  <Check className="h-3.5 w-3.5" /> Accept All
                </Button>
              </div>
            </div>

            <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
              {suggestions.map((q, idx) => {
                const isRegen = regenIds.has(q.clientId);
                return (
                  <div key={q.clientId} className="rounded-lg border border-border bg-background/70 p-3 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-1 flex-1">
                        <div className="flex items-center gap-1.5">
                          <Badge variant="secondary" className="text-[10px]">{q.type}</Badge>
                          {q.section && <Badge variant="outline" className="text-[10px]">{q.section}</Badge>}
                        </div>
                        <p className="font-medium text-sm text-foreground">
                          {idx + 1}. {q.text}
                        </p>
                      </div>
                    </div>

                    {q.options.length > 0 && (
                      <ul className="space-y-0.5 pl-2">
                        {q.options.map((opt, oi) => (
                          <li key={oi} className={opt.isCorrect ? "text-success font-medium" : "text-muted-foreground"}>
                            {opt.isCorrect ? "✓ " : "• "}
                            {opt.text}
                          </li>
                        ))}
                      </ul>
                    )}
                    {q.correctAnswer && (
                      <p className="text-success font-medium">Answer: {q.correctAnswer}</p>
                    )}

                    <div className="flex items-center justify-end gap-1.5 pt-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="h-7 text-xs gap-1"
                        disabled={isRegen}
                        onClick={() => void regenerateOne(q)}
                      >
                        {isRegen ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />}
                        Regenerate
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs gap-1 text-destructive"
                        disabled={isRegen}
                        onClick={() => declineOne(q.clientId)}
                      >
                        <X className="h-3 w-3" /> Decline
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        className="h-7 text-xs gap-1"
                        disabled={isRegen}
                        onClick={() => acceptOne(q.clientId)}
                      >
                        <Check className="h-3 w-3" /> Accept
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
