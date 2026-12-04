import { useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Check,
  Clock,
  FileSpreadsheet,
  Lock,
  Radio,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { Button } from "../components/ui/button";
import PublicNavbar from "../components/layout/PublicNavbar";
import { AssessLyLogo } from "../components/common/AssessLyLogo";
import { cn } from "../lib/utils";

const PREVIEW_OPTIONS = [
  { id: "a", label: "Mutex lock around the critical section" },
  { id: "b", label: "Hardware atomic compare-and-swap (CAS)" },
  { id: "c", label: "Unsynchronized volatile reads" },
];

export default function HomePage() {
  const [workbenchTab, setWorkbenchTab] = useState<"exam" | "ai" | "waiting">("exam");
  const [selectedOpts, setSelectedOpts] = useState<string[]>(["a", "b"]);
  const [aiStatus, setAiStatus] = useState<"pending" | "accepted" | "declined">("pending");
  const [admittedStudents, setAdmittedStudents] = useState<string[]>(["Aarav M."]);

  const toggleOpt = (id: string) => {
    setSelectedOpts((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col overflow-x-hidden">
      <PublicNavbar showSectionLinks />

      <main className="flex-1">
        {/* Centered Hero + Grid Overlay */}
        <section className="relative overflow-hidden border-b border-border">
          <div className="pointer-events-none absolute inset-0 bg-grid-overlay opacity-55 [mask-image:radial-gradient(ellipse_at_center,black_40%,transparent_80%)]" />

          <div className="relative mx-auto max-w-6xl px-4 sm:px-8 pt-16 pb-20 lg:pt-24 lg:pb-24">
            <div className="mx-auto max-w-3xl text-center space-y-6 animate-slide-up">
              <div className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-3.5 py-1 text-xs font-medium text-muted-foreground shadow-xs">
                <span className="h-2 w-2 rounded-full bg-primary" />
                Built for serious assessments &amp; live classrooms
              </div>

              <h1 className="font-display text-4xl sm:text-6xl font-extrabold tracking-tight text-foreground leading-[1.06]">
                Assessments engineered for{" "}
                <span className="text-primary">precision</span> and control.
              </h1>

              <p className="text-base sm:text-lg text-muted-foreground leading-relaxed max-w-2xl mx-auto">
                Author sectioned exams, host live sessions with manual waiting rooms, monitor fullscreen proctoring, and review AI-generated questions before publishing.
              </p>

              <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                <Link to="/register">
                  <Button size="lg" className="gap-2 px-7 shadow-md">
                    Create free exam <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
                <Link to="/login">
                  <Button size="lg" variant="outline" className="px-7">
                    Sign in
                  </Button>
                </Link>
              </div>
            </div>

            {/* 3-Pane Interactive Product Workbench */}
            <div className="mt-14 mx-auto max-w-5xl rounded-2xl border border-border bg-card surface-elevated overflow-hidden animate-fade-in">
              {/* Top Window Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-muted/50 px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-border" />
                  <span className="h-2.5 w-2.5 rounded-full bg-border" />
                  <span className="h-2.5 w-2.5 rounded-full bg-border" />
                  <span className="ml-2 font-mono-label text-[11px] text-muted-foreground">
                    CS-301 · Systems Midterm
                  </span>
                </div>

                <div className="inline-flex rounded-lg border border-border bg-background p-0.5">
                  {(
                    [
                      { id: "exam", label: "Exam View" },
                      { id: "ai", label: "AI Review" },
                      { id: "waiting", label: "Waiting Room" },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setWorkbenchTab(tab.id)}
                      className={cn(
                        "rounded-md px-3 py-1 text-xs font-medium transition-all duration-150",
                        workbenchTab === tab.id
                          ? "bg-primary text-primary-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 3-Pane Body */}
              <div className="grid grid-cols-1 md:grid-cols-12 divide-y md:divide-y-0 md:divide-x divide-border min-h-[300px]">
                {/* Left Rail: Sections */}
                <div className="md:col-span-3 min-w-0 p-4 bg-muted/20 space-y-4">
                  <p className="font-mono-label text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                    Exam Sections
                  </p>
                  <div className="space-y-1.5 text-xs">
                    <div className="rounded-lg border border-primary/40 bg-primary/10 px-3 py-2 font-medium text-foreground flex items-center justify-between">
                      <span>A · Concurrency</span>
                      <span className="font-mono-label text-[10px] text-primary">4/4</span>
                    </div>
                    <div className="rounded-lg border border-border bg-card px-3 py-2 text-muted-foreground flex items-center justify-between">
                      <span>B · Storage</span>
                      <span className="font-mono-label text-[10px]">2/5</span>
                    </div>
                    <div className="rounded-lg border border-border bg-card px-3 py-2 text-muted-foreground flex items-center justify-between">
                      <span>C · Networking</span>
                      <span className="font-mono-label text-[10px]">0/3</span>
                    </div>
                  </div>
                </div>

                {/* Center Interactive Canvas */}
                <div className="md:col-span-6 min-w-0 p-5 sm:p-6">
                  {workbenchTab === "exam" && (
                    <div key="exam" className="space-y-4 animate-fade-in">
                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span className="rounded bg-secondary px-2 py-0.5 font-mono-label text-[10px] uppercase text-secondary-foreground">
                          Multi-Select · 2 pts (-0.5)
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono-label">
                          <Clock className="h-3.5 w-3.5 text-primary" /> 24:18
                        </span>
                      </div>

                      <p className="text-sm sm:text-base font-semibold text-foreground leading-snug">
                        Which synchronization primitives prevent race conditions when multiple threads update a shared counter?
                      </p>

                      <div className="space-y-2">
                        {PREVIEW_OPTIONS.map((opt) => {
                          const active = selectedOpts.includes(opt.id);
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => toggleOpt(opt.id)}
                              className={cn(
                                "w-full flex items-center justify-between rounded-lg border px-3.5 py-2.5 text-left text-xs transition-all duration-150",
                                active
                                  ? "border-primary bg-primary/10 text-foreground font-medium shadow-xs"
                                  : "border-border bg-background/60 text-muted-foreground hover:border-foreground/25",
                              )}
                            >
                              <span>{opt.label}</span>
                              {active && <Check className="h-3.5 w-3.5 text-primary shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {workbenchTab === "ai" && (
                    <div key="ai" className="space-y-4 animate-fade-in">
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary">
                          <Sparkles className="h-3.5 w-3.5" /> AI Question Suggestion
                        </span>
                        <span className="font-mono-label text-[10px] uppercase text-muted-foreground">
                          BYO Key · Gemini / OpenAI
                        </span>
                      </div>

                      <div className="rounded-xl border border-border bg-background/70 p-4 space-y-2.5 text-xs">
                        <p className="text-sm font-semibold text-foreground">
                          Explain why Write-Ahead Logging (WAL) guarantees durability even after an unexpected crash.
                        </p>
                        <p className="text-muted-foreground">
                          Type: <strong className="text-foreground">Short Answer</strong> · Section: <strong className="text-foreground">Storage</strong>
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs text-muted-foreground">
                          Status:{" "}
                          <strong className="text-foreground capitalize">{aiStatus}</strong>
                        </span>
                        <div className="flex items-center gap-2">
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-8 text-xs gap-1"
                            onClick={() => setAiStatus("pending")}
                          >
                            <RefreshCw className="h-3 w-3" /> Regenerate
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-8 text-xs gap-1 text-destructive"
                            onClick={() => setAiStatus("declined")}
                          >
                            <X className="h-3 w-3" /> Decline
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            className="h-8 text-xs gap-1"
                            onClick={() => setAiStatus("accepted")}
                          >
                            <Check className="h-3 w-3" /> Accept
                          </Button>
                        </div>
                      </div>
                    </div>
                  )}

                  {workbenchTab === "waiting" && (
                    <div key="waiting" className="space-y-4 animate-fade-in">
                      <div className="flex items-center justify-between">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                          <Radio className="h-3.5 w-3.5 text-primary" /> Live Waiting Room
                        </span>
                        <span className="font-mono-label text-[10px] uppercase rounded bg-secondary px-2 py-0.5">
                          Code: K8M4P2
                        </span>
                      </div>

                      <div className="space-y-2 text-xs">
                        {["Aarav M.", "Priya S.", "Rohan K."].map((student) => {
                          const admitted = admittedStudents.includes(student);
                          return (
                            <div
                              key={student}
                              className="flex items-center justify-between rounded-lg border border-border bg-background/70 px-3 py-2"
                            >
                              <span className="font-medium text-foreground">{student}</span>
                              {admitted ? (
                                <span className="text-[11px] font-medium text-success">Admitted</span>
                              ) : (
                                <Button
                                  type="button"
                                  size="sm"
                                  className="h-7 text-xs px-2.5"
                                  onClick={() => setAdmittedStudents((prev) => [...prev, student])}
                                >
                                  Admit
                                </Button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {/* Right Rail: Telemetry */}
                <div className="md:col-span-3 min-w-0 p-4 bg-muted/20 space-y-3 text-xs">
                  <p className="font-mono-label text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                    Live Telemetry
                  </p>
                  <div className="rounded-lg border border-border bg-card p-3 space-y-1">
                    <span className="text-muted-foreground flex items-center gap-1.5">
                      <ShieldAlert className="h-3.5 w-3.5 text-primary" /> Anti-Cheat
                    </span>
                    <p className="font-semibold text-foreground">Fullscreen Locked</p>
                  </div>
                  <div className="rounded-lg border border-border bg-card p-3 space-y-1">
                    <span className="text-muted-foreground flex items-center gap-1.5">
                      <Lock className="h-3.5 w-3.5 text-primary" /> Attempt Policy
                    </span>
                    <p className="font-semibold text-foreground">Max 2 · Auto-Lock</p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Asymmetric Bento Grid */}
        <section id="whats-inside" className="mx-auto max-w-6xl px-4 sm:px-8 py-20 space-y-10">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="space-y-2">
              <p className="font-mono-label text-[11px] uppercase tracking-[0.14em] text-primary">
                Platform Architecture
              </p>
              <h2 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-foreground">
                Every control an assessment needs.
              </h2>
            </div>
            <p className="text-sm text-muted-foreground max-w-sm">
              Designed for educators, bootcamps, and technical teams - without bloated clutter.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {/* Wide Bento Card 1 */}
            <div className="md:col-span-2 rounded-2xl border border-border bg-card p-7 surface-elevated card-lift space-y-4">
              <div className="flex items-center justify-between">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-primary/12 text-primary">
                  <Sparkles className="h-4.5 w-4.5" />
                </span>
                <span className="font-mono-label text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                  Gemini &amp; OpenAI · BYO Key
                </span>
              </div>
              <h3 className="font-display text-xl font-bold text-foreground">
                Review-First AI Question Studio
              </h3>
              <p className="text-sm text-muted-foreground leading-relaxed max-w-xl">
                Generate full exams from a topic, turn study notes into Q&amp;A, or rephrase a single question. Every AI suggestion can be accepted, regenerated, or declined individually.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                {["MCQ", "Multi-Select", "True/False", "Fill-Blank", "Short Answer", "Numeric"].map((t) => (
                  <span key={t} className="rounded-md border border-border bg-background px-2.5 py-1 text-xs font-medium text-foreground">
                    {t}
                  </span>
                ))}
              </div>
            </div>

            {/* Dark Contrast Bento Card 2 */}
            <div className="rounded-2xl border border-border bg-[var(--color-forest)] text-[var(--color-forest-foreground)] p-7 shadow-xl space-y-4">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <ShieldAlert className="h-4.5 w-4.5" />
              </span>
              <h3 className="font-display text-xl font-bold">
                Proctoring &amp; Locks
              </h3>
              <p className="text-sm opacity-80 leading-relaxed">
                Enforce fullscreen mode, log tab switches and copy/paste attempts, schedule start/close windows, and lock edits once an exam goes live.
              </p>
              <div className="pt-2 border-t border-white/10 font-mono-label text-[11px] uppercase tracking-[0.1em] text-primary">
                Server-Enforced Deadlines
              </div>
            </div>

            {/* Bento Card 3 */}
            <div className="rounded-2xl border border-border bg-card p-7 surface-elevated card-lift space-y-4">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-primary/12 text-primary">
                <Users className="h-4.5 w-4.5" />
              </span>
              <h3 className="font-display text-xl font-bold text-foreground">
                Live Waiting Rooms
              </h3>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Share a 6-character code, admit or remove students before starting, and sync every question with server-driven auto-timers.
              </p>
            </div>

            {/* Wide Bento Card 4 */}
            <div className="md:col-span-2 rounded-2xl border border-border bg-card p-7 surface-elevated card-lift space-y-4">
              <div className="flex items-center justify-between">
                <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-primary/12 text-primary">
                  <FileSpreadsheet className="h-4.5 w-4.5" />
                </span>
                <span className="font-mono-label text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
                  Analytics &amp; Export
                </span>
              </div>
              <h3 className="font-display text-xl font-bold text-foreground">
                Per-Question Timing, Weak Areas &amp; CSV Export
              </h3>
              <p className="text-sm text-muted-foreground leading-relaxed max-w-xl">
                See exact seconds spent per question, track email invite completion and expiry, hold results until a scheduled release date, and export complete CSV scorecards.
              </p>
            </div>
          </div>
        </section>

        {/* How It Works - Teacher & Student Workflows */}
        <section id="how-it-works" className="border-t border-border bg-muted/25">
          <div className="mx-auto max-w-6xl px-4 sm:px-8 py-20 space-y-10">
            <div className="space-y-2 max-w-2xl">
              <p className="font-mono-label text-[11px] uppercase tracking-[0.14em] text-primary">
                Workflow
              </p>
              <h2 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-foreground">
                Built for both sides of the exam room.
              </h2>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="rounded-2xl border border-border bg-card p-7 surface-elevated space-y-4">
                <span className="font-mono-label text-[11px] uppercase tracking-[0.12em] text-primary">
                  01 · For Teachers &amp; Evaluators
                </span>
                <h3 className="font-display text-xl font-bold text-foreground">
                  Author, schedule, and proctor without friction
                </h3>
                <ul className="space-y-2.5 text-sm text-muted-foreground">
                  <li className="flex items-start gap-2.5">
                    <Check className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                    <span>Generate questions from topics with Gemini or OpenAI (BYO Key supported)</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                    <span>Set start/close windows, max attempts, negative marking, and delayed results</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                    <span>Send tracked email invites and export complete attempt CSVs</span>
                  </li>
                </ul>
              </div>

              <div className="rounded-2xl border border-border bg-card p-7 surface-elevated space-y-4">
                <span className="font-mono-label text-[11px] uppercase tracking-[0.12em] text-primary">
                  02 · For Students &amp; Candidates
                </span>
                <h3 className="font-display text-xl font-bold text-foreground">
                  Focused testing, live rooms, and AI study Q&amp;A
                </h3>
                <ul className="space-y-2.5 text-sm text-muted-foreground">
                  <li className="flex items-start gap-2.5">
                    <Check className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                    <span>Jump across sections and questions with a live navigator palette</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                    <span>Join live sessions with 6-character codes and instant feedback</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <Check className="h-4 w-4 text-primary shrink-0 mt-0.5" />
                    <span>Paste study notes into AI Study Q&amp;A or find quizzes with the assistant</span>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* Analytics & Email Invites Mockup Section */}
        <section id="sample" className="mx-auto max-w-6xl px-4 sm:px-8 py-20 space-y-10">
          <div className="space-y-2 max-w-2xl">
            <p className="font-mono-label text-[11px] uppercase tracking-[0.14em] text-primary">
              Visibility &amp; Reporting
            </p>
            <h2 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight text-foreground">
              Track every invite, second, and weak area.
            </h2>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Email Invites Mockup */}
            <div className="lg:col-span-6 rounded-2xl border border-border bg-card p-6 surface-elevated space-y-4">
              <div className="flex items-center justify-between border-b border-border pb-3">
                <span className="text-sm font-semibold text-foreground">Email Invites &amp; Expiry</span>
                <span className="font-mono-label text-[10px] uppercase text-primary">3 Sent · 2 Attempted</span>
              </div>
              <div className="space-y-2.5 text-xs">
                {[
                  { email: "ananya.rao@uni.edu", status: "18/20 (90%)", meta: "Completed · 14m 12s", done: true },
                  { email: "kabir.mehta@uni.edu", status: "15/20 (75%)", meta: "Completed · 17m 40s", done: true },
                  { email: "dev.patel@uni.edu", status: "Pending", meta: "Expires Dec 4, 18:00", done: false },
                ].map((row) => (
                  <div key={row.email} className="flex items-center justify-between rounded-lg border border-border bg-background/60 px-3.5 py-2.5">
                    <div>
                      <p className="font-medium text-foreground">{row.email}</p>
                      <p className="text-[11px] text-muted-foreground">{row.meta}</p>
                    </div>
                    <span className={row.done ? "font-semibold text-success" : "font-mono-label text-[11px] text-muted-foreground"}>
                      {row.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Per-Question Timing & Weak Areas Mockup */}
            <div className="lg:col-span-6 rounded-2xl border border-border bg-card p-6 surface-elevated space-y-4">
              <div className="flex items-center justify-between border-b border-border pb-3">
                <span className="text-sm font-semibold text-foreground">Section Accuracy &amp; Timing</span>
                <span className="font-mono-label text-[10px] uppercase text-muted-foreground">CSV Export Ready</span>
              </div>
              <div className="space-y-3.5 text-xs">
                {[
                  { label: "Section A · Concurrency & Locks", pct: 86, time: "28s avg" },
                  { label: "Section B · Distributed Consensus", pct: 72, time: "39s avg" },
                  { label: "Section C · Memory Consistency", pct: 54, time: "51s avg" },
                ].map((item) => (
                  <div key={item.label} className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-foreground">{item.label}</span>
                      <span className="font-mono-label text-muted-foreground">{item.pct}% · {item.time}</span>
                    </div>
                    <div className="h-2 w-full rounded-full bg-secondary overflow-hidden">
                      <div className="h-full rounded-full bg-primary" style={{ width: `${item.pct}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Bottom CTA */}
        <section className="mx-auto max-w-6xl px-4 sm:px-8 pb-20">
          <div className="rounded-2xl border border-border bg-[var(--color-forest)] text-[var(--color-forest-foreground)] px-6 py-14 text-center space-y-5 shadow-xl">
            <p className="font-mono-label text-[11px] uppercase tracking-[0.14em] text-primary">
              Get Started
            </p>
            <h2 className="font-display text-3xl sm:text-4xl font-extrabold tracking-tight max-w-xl mx-auto">
              Ready to run your next exam on AssessLy?
            </h2>
            <div className="pt-1 flex flex-wrap justify-center gap-3">
              <Link to="/register">
                <Button size="lg" className="gap-2 px-7">
                  Create account <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
              <Link to="/login">
                <Button size="lg" variant="outline" className="px-7 border-white/20 bg-transparent text-white hover:bg-white/10">
                  Sign in
                </Button>
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-border py-7">
        <div className="mx-auto max-w-6xl px-4 sm:px-8 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-muted-foreground">
          <AssessLyLogo size="sm" />
          <span>Structured assessments &amp; live classroom testing.</span>
          <span className="font-mono-label text-[10px] uppercase tracking-[0.12em]">
            © {new Date().getFullYear()} AssessLy
          </span>
        </div>
      </footer>
    </div>
  );
}
