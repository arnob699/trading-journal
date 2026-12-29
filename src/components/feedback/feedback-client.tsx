"use client";

import React, { useEffect, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Flag,
  Lock,
} from "lucide-react";
import { formatCountdown, formatDhakaDisplay } from "@/lib/time/dhaka";
import {
  getActiveFeedbackWindow,
  isFeedbackRequiredForDate,
} from "@/lib/feedback/window";
import type {
  DailyFeedback,
  DisciplineFlag,
  LoginStreakState,
  Profile,
} from "@/lib/types/database";

export function FeedbackClient({
  profile,
  initialFeedback,
  initialFlags,
  initialStreak,
  tradesOpenedOnActiveDate,
}: {
  profile: Profile;
  initialFeedback: DailyFeedback[];
  initialFlags: DisciplineFlag[];
  initialStreak: LoginStreakState | null;
  tradesOpenedOnActiveDate: number;
}) {
  const [feedbackList, setFeedbackList] =
    useState<DailyFeedback[]>(initialFeedback);
  const [flags] = useState<DisciplineFlag[]>(initialFlags);
  const [streak, setStreak] = useState<LoginStreakState | null>(initialStreak);
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  const win = getActiveFeedbackWindow(now);
  const existingForActive = feedbackList.find(
    (f) => f.feedback_date === win.activeDate
  );

  const isRequired = isFeedbackRequiredForDate(
    win.activeDate,
    profile.first_feedback_required_date,
    tradesOpenedOnActiveDate
  );

  const countdownMs = win.isOpen
    ? win.closesAt.getTime() - now.getTime()
    : win.opensAt.getTime() - now.getTime();

  // Form state
  const [followedPlan, setFollowedPlan] = useState<boolean>(
    existingForActive?.followed_plan ?? true
  );
  const [followedRisk, setFollowedRisk] = useState<boolean>(
    existingForActive?.followed_risk_management ?? true
  );
  const [mood, setMood] = useState<number>(existingForActive?.mood ?? 4);
  const [whatWentWell, setWhatWentWell] = useState(
    existingForActive?.what_went_well ?? ""
  );
  const [mistakes, setMistakes] = useState(existingForActive?.mistakes ?? "");
  const [lesson, setLesson] = useState(existingForActive?.lesson ?? "");
  const [planForTomorrow, setPlanForTomorrow] = useState(
    existingForActive?.plan_for_tomorrow ?? ""
  );
  const [noTradeNote, setNoTradeNote] = useState(
    existingForActive?.no_trade_note ?? ""
  );

  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submitFeedback = async (submissionType: "full" | "no_trade") => {
    setError(null);
    setSavedNotice(null);
    setSaving(true);
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          feedback_date: win.activeDate,
          submission_type: submissionType,
          followed_plan: submissionType === "full" ? followedPlan : null,
          followed_risk_management:
            submissionType === "full" ? followedRisk : null,
          mood: submissionType === "full" ? mood : null,
          what_went_well: submissionType === "full" ? whatWentWell : null,
          mistakes: submissionType === "full" ? mistakes : null,
          lesson: submissionType === "full" ? lesson : null,
          plan_for_tomorrow:
            submissionType === "full" ? planForTomorrow : null,
          no_trade_note: submissionType === "no_trade" ? noTradeNote : null,
        }),
      });

      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Failed to save daily feedback");
        setSaving(false);
        return;
      }

      setFeedbackList((prev) => {
        const filtered = prev.filter(
          (f) => f.feedback_date !== json.feedback.feedback_date
        );
        return [json.feedback, ...filtered];
      });
      if (json.streak) {
        setStreak(json.streak);
      }
      setSavedNotice(
        submissionType === "no_trade"
          ? `No Trade Today recorded for ${win.activeDate}. Editable until 02:00 BST.`
          : `Daily feedback saved for ${win.activeDate}. Editable until 02:00 BST.`
      );
      setSaving(false);
    } catch {
      setError("Network error while saving feedback.");
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4 max-w-4xl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-base font-semibold text-[var(--text)]">
            Daily Feedback &amp; Discipline
          </h1>
          <p className="text-xs text-[var(--muted)]">
            Window opens 23:00 and closes 02:00 BST (Mon–Fri, plus weekends with trades opened).
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs tabular">
          <div className="px-2.5 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]">
            <span className="text-[var(--muted)]">Feedback Streak: </span>
            <strong className="text-[var(--text)]">
              {streak?.current_feedback_streak ?? 0}d
            </strong>
            <span className="text-[var(--muted)]">
              {" "}
              (best {streak?.longest_feedback_streak ?? 0}d)
            </span>
          </div>
          <div className="px-2.5 py-1 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]">
            <span className="text-[var(--muted)]">Flags: </span>
            <strong className={flags.length > 0 ? "text-[var(--warn)]" : "text-[var(--text)]"}>
              {flags.length}
            </strong>
          </div>
        </div>
      </div>

      {/* Live 3-Hour Window Countdown Card */}
      <div
        className={`border rounded-[6px] p-4 flex flex-wrap items-center justify-between gap-3 text-xs ${
          win.isOpen
            ? "border-[var(--accent-border)] bg-[var(--accent-tint)]"
            : "border-[var(--border)] bg-[var(--surface)]"
        }`}
      >
        <div className="space-y-1">
          <div className="font-semibold text-[var(--text)] flex items-center gap-1.5">
            <Clock className="w-4 h-4 text-[var(--accent)]" />
            <span>
              {win.isOpen
                ? `Feedback Window Open for ${win.activeDate}`
                : `Next Feedback Window (${win.activeDate})`}
            </span>
          </div>
          <div className="text-[var(--text-2)]">
            {win.activeDate < profile.first_feedback_required_date
              ? `Exempt (feedback requirement begins on ${profile.first_feedback_required_date}, first full day after registration).`
              : isRequired
              ? tradesOpenedOnActiveDate > 0
                ? `${tradesOpenedOnActiveDate} trade(s) opened on ${win.activeDate} — full feedback required.`
                : `No trades opened on ${win.activeDate} — submit full feedback or one-tap No Trade Today.`
              : `Weekend with no trades opened — feedback is optional today.`}
          </div>
        </div>

        <div className="text-right tabular">
          <div className="text-[11px] text-[var(--muted)]">
            {win.isOpen ? "Closes at 02:00 BST" : "Opens at 23:00 BST"}
          </div>
          <div className="text-base font-semibold text-[var(--accent)]">
            {formatCountdown(countdownMs)}
          </div>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-[4px] border border-[var(--warn-border)] bg-[var(--warn-bg)] text-[var(--warn)] text-xs flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {savedNotice && (
        <div className="p-3 rounded-[4px] border border-[var(--accent-border)] bg-[var(--accent-tint)] text-[var(--text)] text-xs flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
          <span>{savedNotice}</span>
        </div>
      )}

      {/* Submission Controls (Only active 23:00 - 02:00 BST) */}
      {win.isOpen ? (
        <div className="space-y-4">
          {tradesOpenedOnActiveDate === 0 && (
            <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-4 space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-[var(--text)]">
                    No Trades Opened on {win.activeDate}
                  </div>
                  <div className="text-[var(--muted)]">
                    Submit with one tap and an optional note.
                  </div>
                </div>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => submitFeedback("no_trade")}
                  className="px-3.5 py-2 rounded-[4px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] font-medium disabled:opacity-60"
                >
                  {saving ? "Saving..." : "No Trade Today"}
                </button>
              </div>
              <input
                type="text"
                value={noTradeNote}
                onChange={(e) => setNoTradeNote(e.target.value)}
                placeholder="Optional note (e.g. waited for London setup, no clean trigger)"
                className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]"
              />
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              submitFeedback("full");
            }}
            className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-4 space-y-3.5 text-xs"
          >
            <div className="flex items-center justify-between border-b border-[var(--border-soft)] pb-2">
              <span className="font-semibold text-[var(--text)]">
                Daily Reflection ({win.activeDate})
              </span>
              {existingForActive && (
                <span className="text-[11px] text-[var(--accent)]">
                  Editable until 02:00 BST
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-medium text-[var(--text-2)] mb-1">
                  Followed the plan?
                </label>
                <div className="grid grid-cols-2 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] p-0.5">
                  {([true, false] as const).map((v) => (
                    <button
                      key={String(v)}
                      type="button"
                      onClick={() => setFollowedPlan(v)}
                      className={`py-1.5 rounded-[3px] font-medium ${
                        followedPlan === v
                          ? "bg-[var(--surface)] text-[var(--text)] border border-[var(--border)]"
                          : "text-[var(--muted)]"
                      }`}
                    >
                      {v ? "Yes" : "No"}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-medium text-[var(--text-2)] mb-1">
                  Followed risk management?
                </label>
                <div className="grid grid-cols-2 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] p-0.5">
                  {([true, false] as const).map((v) => (
                    <button
                      key={String(v)}
                      type="button"
                      onClick={() => setFollowedRisk(v)}
                      className={`py-1.5 rounded-[3px] font-medium ${
                        followedRisk === v
                          ? "bg-[var(--surface)] text-[var(--text)] border border-[var(--border)]"
                          : "text-[var(--muted)]"
                      }`}
                    >
                      {v ? "Yes" : "No"}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block font-medium text-[var(--text-2)] mb-1">
                  Mood (1 to 5)
                </label>
                <div className="grid grid-cols-5 rounded-[4px] border border-[var(--border)] bg-[var(--subtle)] p-0.5 tabular">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setMood(n)}
                      className={`py-1.5 rounded-[3px] font-medium ${
                        mood === n
                          ? "bg-[var(--surface)] text-[var(--text)] border border-[var(--border)]"
                          : "text-[var(--muted)]"
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-medium text-[var(--text-2)] mb-1">
                  What went well
                </label>
                <textarea
                  rows={2}
                  value={whatWentWell}
                  onChange={(e) => setWhatWentWell(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
                />
              </div>
              <div>
                <label className="block font-medium text-[var(--text-2)] mb-1">
                  Mistakes
                </label>
                <textarea
                  rows={2}
                  value={mistakes}
                  onChange={(e) => setMistakes(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
                />
              </div>
              <div>
                <label className="block font-medium text-[var(--text-2)] mb-1">
                  Lesson
                </label>
                <textarea
                  rows={2}
                  value={lesson}
                  onChange={(e) => setLesson(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
                />
              </div>
              <div>
                <label className="block font-medium text-[var(--text-2)] mb-1">
                  Plan for tomorrow
                </label>
                <textarea
                  rows={2}
                  value={planForTomorrow}
                  onChange={(e) => setPlanForTomorrow(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-[4px] border border-[var(--border)] bg-[var(--surface)]"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving}
                className="px-4 py-2 rounded-[4px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-[var(--accent-fg)] font-medium disabled:opacity-60"
              >
                {saving
                  ? "Saving..."
                  : existingForActive
                  ? "Update Daily Feedback"
                  : "Submit Daily Feedback"}
              </button>
            </div>
          </form>
        </div>
      ) : (
        <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] p-4 text-xs flex items-center gap-2 text-[var(--muted)]">
          <Lock className="w-4 h-4 shrink-0" />
          <span>
            Feedback submission is locked outside 23:00–02:00 BST. Come back at 23:00 BST to log {win.activeDate}.
          </span>
        </div>
      )}

      {/* Permanent Discipline Flags */}
      {flags.length > 0 && (
        <div className="border border-[var(--warn-border)] bg-[var(--warn-bg)] rounded-[6px] p-3.5 space-y-2 text-xs">
          <div className="font-semibold text-[var(--warn)] flex items-center gap-1.5">
            <Flag className="w-4 h-4" />
            <span>Discipline Flags ({flags.length})</span>
          </div>
          <div className="space-y-1 tabular">
            {flags.map((fl) => (
              <div key={fl.id} className="text-[var(--warn)] flex items-center gap-2">
                <Flag className="w-3.5 h-3.5 shrink-0" />
                <span>{fl.message}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Past Feedback History */}
      <div className="border border-[var(--border)] bg-[var(--surface)] rounded-[6px] overflow-hidden text-xs">
        <div className="px-3.5 py-2.5 bg-[var(--subtle)] border-b border-[var(--border-soft)] font-semibold text-[var(--text)]">
          Feedback History
        </div>
        {feedbackList.length === 0 ? (
          <div className="p-5 text-center text-[var(--muted)]">
            No feedback entries yet.
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-soft)]">
            {feedbackList.map((fb) => (
              <div key={fb.id} className="p-3 space-y-1.5 tabular">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-semibold text-[var(--text)]">
                    {fb.feedback_date}{" "}
                    <span className="ml-1.5 px-1.5 py-0.5 rounded-[3px] border border-[var(--border)] bg-[var(--subtle)] font-normal text-[11px]">
                      {fb.submission_type === "no_trade"
                        ? "No Trade Today"
                        : `Plan: ${fb.followed_plan ? "Yes" : "No"} · Risk: ${
                            fb.followed_risk_management ? "Yes" : "No"
                          } · Mood ${fb.mood}/5`}
                    </span>
                  </div>
                  <span className="text-[11px] text-[var(--muted)]">
                    {formatDhakaDisplay(fb.submitted_at)}
                  </span>
                </div>
                {fb.submission_type === "no_trade" ? (
                  fb.no_trade_note && (
                    <div className="text-[var(--text-2)]">{fb.no_trade_note}</div>
                  )
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[var(--text-2)]">
                    {fb.what_went_well && (
                      <div>
                        <span className="text-[var(--muted)]">Well: </span>
                        {fb.what_went_well}
                      </div>
                    )}
                    {fb.mistakes && (
                      <div>
                        <span className="text-[var(--muted)]">Mistakes: </span>
                        {fb.mistakes}
                      </div>
                    )}
                    {fb.lesson && (
                      <div>
                        <span className="text-[var(--muted)]">Lesson: </span>
                        {fb.lesson}
                      </div>
                    )}
                    {fb.plan_for_tomorrow && (
                      <div>
                        <span className="text-[var(--muted)]">Tomorrow: </span>
                        {fb.plan_for_tomorrow}
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
