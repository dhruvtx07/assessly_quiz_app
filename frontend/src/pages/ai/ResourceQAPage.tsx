import { useState } from "react";
import { BookOpen, Sparkles, Key, Loader2 } from "lucide-react";
import { api } from "../../lib/api";
import { Button } from "../../components/ui/button";
import { Input } from "../../components/ui/input";
import { Select } from "../../components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "../../components/ui/card";
import { aiFrontendConfig } from "../../config/ai";

export default function ResourceQAPage() {
  const [resourceText, setResourceText] = useState("");
  const [mode, setMode] = useState<"qa_pairs" | "ask">("qa_pairs");
  const [question, setQuestion] = useState("");
  const [count, setCount] = useState(5);
  const [provider, setProvider] = useState<"gemini" | "openai">(aiFrontendConfig.provider);
  const [apiKey, setApiKey] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pairs, setPairs] = useState<Array<{ question: string; answer: string }>>([]);
  const [singleAnswer, setSingleAnswer] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const data = await api.post<{
        pairs?: Array<{ question: string; answer: string }>;
        answer?: string;
      }>("/ai/resource-qa", {
        resourceText,
        mode,
        question: mode === "ask" ? question : undefined,
        count: mode === "qa_pairs" ? count : undefined,
        provider,
        ...(aiFrontendConfig.enableBYOK && apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
      });
      setPairs(data.pairs ?? []);
      setSingleAnswer(data.answer ?? null);
    } catch (err: unknown) {
      setError((err as Error).message || "Failed to process resource");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold flex items-center gap-2">
          <BookOpen className="h-6 w-6 text-primary" />
          AI Study Resource Q&amp;A
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Paste lecture notes, articles, or study material to generate revision Q&amp;A pairs or ask specific questions.
        </p>
      </div>

      {(aiFrontendConfig.enableModelSelection || aiFrontendConfig.enableBYOK) && <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Key className="h-4 w-4 text-primary" />
            AI Provider (Optional Bring-Your-Own-Key)
          </CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-medium text-muted-foreground">Provider</label>
            {aiFrontendConfig.enableModelSelection && <Select
              value={provider}
              onChange={(v) => setProvider(v as "gemini" | "openai")}
              className="mt-1"
              options={[
                { value: "gemini", label: "Google Gemini" },
                { value: "openai", label: "OpenAI / Compatible" },
              ]}
            />}
          </div>
          {aiFrontendConfig.enableBYOK && <div>
            <label className="text-xs font-medium text-muted-foreground">
              Your API Key (bypasses platform limits)
            </label>
            <Input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="Leave blank to use platform key"
              className="mt-1"
            />
          </div>}
        </CardContent>
      </Card>}

      <Card>
        <CardContent className="pt-6">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="text-sm font-medium">Study Resource / Notes</label>
              <textarea
                value={resourceText}
                onChange={(e) => setResourceText(e.target.value)}
                rows={7}
                required
                placeholder="Paste your notes, textbook excerpt, or article here..."
                className="mt-1.5 w-full rounded-md border border-border bg-input p-3 text-sm"
              />
            </div>

            <div className="flex flex-wrap gap-3 items-center">
              <Button
                type="button"
                variant={mode === "qa_pairs" ? "default" : "outline"}
                size="sm"
                onClick={() => setMode("qa_pairs")}
              >
                Generate Q&amp;A Pairs
              </Button>
              <Button
                type="button"
                variant={mode === "ask" ? "default" : "outline"}
                size="sm"
                onClick={() => setMode("ask")}
              >
                Ask a Question
              </Button>

              {mode === "qa_pairs" && (
                <div className="flex items-center gap-2 ml-auto text-sm">
                  <span className="text-muted-foreground">Count:</span>
                  <Input
                    type="number"
                    min={1}
                    max={15}
                    value={count}
                    onChange={(e) => setCount(Number(e.target.value))}
                    className="w-20 h-8"
                  />
                </div>
              )}
            </div>

            {mode === "ask" && (
              <div>
                <label className="text-sm font-medium">Your Question</label>
                <Input
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="What does this resource say about..."
                  className="mt-1"
                  required
                />
              </div>
            )}

            {error && <p className="text-sm text-destructive">{error}</p>}

            <Button type="submit" disabled={loading} className="gap-2">
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              {mode === "qa_pairs" ? "Generate Q&A" : "Get Answer"}
            </Button>
          </form>
        </CardContent>
      </Card>

      {singleAnswer && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Answer</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm whitespace-pre-wrap leading-relaxed">{singleAnswer}</p>
          </CardContent>
        </Card>
      )}

      {pairs.length > 0 && (
        <div className="space-y-3">
          <h2 className="font-semibold text-lg">Generated Q&amp;A ({pairs.length})</h2>
          {pairs.map((p, idx) => (
            <Card key={idx}>
              <CardContent className="pt-4 space-y-1.5">
                <p className="font-medium text-sm">
                  Q{idx + 1}: {p.question}
                </p>
                <p className="text-sm text-muted-foreground">{p.answer}</p>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
