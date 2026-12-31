import {
  CheckCircle2,
  FileSearch,
  Tags,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiClient } from "../api/client";
import type {
  ApiEnvelope,
  ModerationOcrPage,
  ModerationTopic,
} from "../types/api";
import {
  Banner,
  Button,
  CodePill,
  controlBaseClasses,
  controlStateClasses,
  Skeleton,
  Tag,
  TextAreaField,
  TextField,
  VerificationBadge,
} from "./ui";

type IntelligenceSubView = "ocr" | "topics";

export interface ModerationIntelligenceTabProps {
  refreshKey?: number;
  onNotice?: (notice: { tone: "success" | "error"; text: string }) => void;
}

interface QuestionDraft {
  text: string;
  topicId: string;
}

function formatConfidencePercent(value?: number | null): string | null {
  if (typeof value !== "number" || Number.isNaN(value)) return null;
  const pct = value <= 1 ? value * 100 : value;
  return `${Math.round(pct)}%`;
}

export function ModerationIntelligenceTab({
  refreshKey = 0,
  onNotice,
}: ModerationIntelligenceTabProps) {
  const [subView, setSubView] = useState<IntelligenceSubView>("ocr");

  // OCR pages state
  const [ocrPages, setOcrPages] = useState<ModerationOcrPage[]>([]);
  const [ocrLoaded, setOcrLoaded] = useState(false);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [textDrafts, setTextDrafts] = useState<Record<string, string>>({});
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});

  // Topics & questions state
  const [topics, setTopics] = useState<ModerationTopic[]>([]);
  const [topicsLoaded, setTopicsLoaded] = useState(false);
  const [topicsLoading, setTopicsLoading] = useState(false);
  const [topicsError, setTopicsError] = useState<string | null>(null);
  const [editingTopicId, setEditingTopicId] = useState<string | null>(null);
  const [topicNameDraft, setTopicNameDraft] = useState("");
  const [editingQuestionId, setEditingQuestionId] = useState<string | null>(
    null
  );
  const [questionDraft, setQuestionDraft] = useState<QuestionDraft>({
    text: "",
    topicId: "",
  });

  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [localNotice, setLocalNotice] = useState<{
    tone: "success" | "error";
    text: string;
  } | null>(null);

  const emitNotice = useCallback(
    (next: { tone: "success" | "error"; text: string }) => {
      if (onNotice) {
        onNotice(next);
      } else {
        setLocalNotice(next);
      }
    },
    [onNotice]
  );

  const loadOcrPages = useCallback(async () => {
    setOcrLoading(true);
    setOcrError(null);
    try {
      const res = await apiClient<ApiEnvelope<ModerationOcrPage[]>>(
        "/moderation/ocr-pages"
      );
      const list = Array.isArray(res.data) ? res.data : [];
      setOcrPages(list);
      setTextDrafts((prev) => {
        const next = { ...prev };
        for (const page of list) {
          if (next[page.id] === undefined) {
            next[page.id] = page.text;
          }
        }
        return next;
      });
      setNoteDrafts((prev) => {
        const next = { ...prev };
        for (const page of list) {
          if (next[page.id] === undefined) {
            next[page.id] = page.reviewNote ?? "";
          }
        }
        return next;
      });
      setOcrLoaded(true);
    } catch (err) {
      setOcrError(
        err instanceof Error
          ? err.message
          : "Could not load low-confidence OCR pages."
      );
    } finally {
      setOcrLoading(false);
    }
  }, []);

  const loadTopics = useCallback(async () => {
    setTopicsLoading(true);
    setTopicsError(null);
    try {
      const res = await apiClient<ApiEnvelope<ModerationTopic[]>>(
        "/moderation/topics"
      );
      setTopics(Array.isArray(res.data) ? res.data : []);
      setTopicsLoaded(true);
    } catch (err) {
      setTopicsError(
        err instanceof Error
          ? err.message
          : "Could not load extracted topics and questions."
      );
    } finally {
      setTopicsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (subView === "ocr" && (!ocrLoaded || refreshKey > 0)) {
      void loadOcrPages();
    } else if (subView === "topics" && (!topicsLoaded || refreshKey > 0)) {
      void loadTopics();
    }
  }, [subView, refreshKey, ocrLoaded, topicsLoaded, loadOcrPages, loadTopics]);

  const handleSaveOcrPage = async (page: ModerationOcrPage) => {
    const corrected = (textDrafts[page.id] ?? page.text).trim();
    const note = (noteDrafts[page.id] ?? "").trim();

    if (!corrected) {
      emitNotice({
        tone: "error",
        text: "Corrected text cannot be empty before approving an OCR page.",
      });
      return;
    }

    setBusyKey(`ocr:${page.id}`);
    setLocalNotice(null);
    try {
      await apiClient(`/moderation/ocr-pages/${page.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          text: corrected,
          needsReview: false,
          ...(note ? { reviewNote: note } : {}),
        }),
      });
      setOcrPages((prev) => prev.filter((item) => item.id !== page.id));
      emitNotice({
        tone: "success",
        text: `Approved OCR text for "${page.resource.title}" (p. ${page.pageNo}).`,
      });
    } catch (err) {
      emitNotice({
        tone: "error",
        text:
          err instanceof Error
            ? err.message
            : "Could not save OCR page corrections.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleTopicApproved = async (topic: ModerationTopic) => {
    const nextApproved = !topic.approved;
    setBusyKey(`topic-approve:${topic.id}`);
    setLocalNotice(null);
    try {
      await apiClient(`/moderation/topics/${topic.id}`, {
        method: "PATCH",
        body: JSON.stringify({ approved: nextApproved }),
      });
      setTopics((prev) =>
        prev.map((item) =>
          item.id === topic.id ? { ...item, approved: nextApproved } : item
        )
      );
      emitNotice({
        tone: "success",
        text: nextApproved
          ? `Approved topic "${topic.name}".`
          : `Marked topic "${topic.name}" as unreviewed.`,
      });
    } catch (err) {
      emitNotice({
        tone: "error",
        text:
          err instanceof Error
            ? err.message
            : "Could not update topic approval status.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveTopicRename = async (topic: ModerationTopic) => {
    const trimmed = topicNameDraft.trim();
    if (!trimmed) {
      emitNotice({
        tone: "error",
        text: "Topic name cannot be empty.",
      });
      return;
    }

    setBusyKey(`topic-rename:${topic.id}`);
    setLocalNotice(null);
    try {
      const res = await apiClient<
        ApiEnvelope<{ name?: string; slug?: string }>
      >(`/moderation/topics/${topic.id}`, {
        method: "PATCH",
        body: JSON.stringify({ name: trimmed }),
      });
      setTopics((prev) =>
        prev.map((item) =>
          item.id === topic.id
            ? {
                ...item,
                name: res.data?.name ?? trimmed,
                slug: res.data?.slug ?? item.slug,
              }
            : item
        )
      );
      setEditingTopicId(null);
      setTopicNameDraft("");
      emitNotice({
        tone: "success",
        text: `Renamed topic to "${res.data?.name ?? trimmed}".`,
      });
    } catch (err) {
      emitNotice({
        tone: "error",
        text:
          err instanceof Error ? err.message : "Could not rename this topic.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleToggleQuestionApproved = async (
    topicId: string,
    questionId: string,
    currentlyApproved: boolean
  ) => {
    const nextApproved = !currentlyApproved;
    setBusyKey(`question-approve:${questionId}`);
    setLocalNotice(null);
    try {
      await apiClient(`/moderation/questions/${questionId}`, {
        method: "PATCH",
        body: JSON.stringify({ approved: nextApproved }),
      });
      setTopics((prev) =>
        prev.map((topic) =>
          topic.id === topicId
            ? {
                ...topic,
                questions: topic.questions.map((q) =>
                  q.id === questionId ? { ...q, approved: nextApproved } : q
                ),
              }
            : topic
        )
      );
      emitNotice({
        tone: "success",
        text: nextApproved
          ? "Approved extracted question."
          : "Marked question as unreviewed.",
      });
    } catch (err) {
      emitNotice({
        tone: "error",
        text:
          err instanceof Error
            ? err.message
            : "Could not update question approval status.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveQuestionEdit = async (
    sourceTopic: ModerationTopic,
    questionId: string
  ) => {
    const trimmedText = questionDraft.text.trim();
    if (!trimmedText) {
      emitNotice({
        tone: "error",
        text: "Question text cannot be empty.",
      });
      return;
    }

    const targetTopicId = questionDraft.topicId || sourceTopic.id;
    setBusyKey(`question-save:${questionId}`);
    setLocalNotice(null);
    try {
      await apiClient(`/moderation/questions/${questionId}`, {
        method: "PATCH",
        body: JSON.stringify({
          text: trimmedText,
          topicId: targetTopicId,
        }),
      });

      setTopics((prev) => {
        const movedQuestion = sourceTopic.questions.find(
          (q) => q.id === questionId
        );
        if (!movedQuestion) return prev;
        const updatedQuestion = { ...movedQuestion, text: trimmedText };

        return prev.map((topic) => {
          if (topic.id === sourceTopic.id && targetTopicId !== sourceTopic.id) {
            const remaining = topic.questions.filter((q) => q.id !== questionId);
            return {
              ...topic,
              questions: remaining,
              questionCount: remaining.length,
            };
          }
          if (topic.id === targetTopicId && targetTopicId !== sourceTopic.id) {
            const nextQuestions = [...topic.questions, updatedQuestion];
            return {
              ...topic,
              questions: nextQuestions,
              questionCount: nextQuestions.length,
            };
          }
          if (topic.id === sourceTopic.id) {
            return {
              ...topic,
              questions: topic.questions.map((q) =>
                q.id === questionId ? updatedQuestion : q
              ),
            };
          }
          return topic;
        });
      });

      setEditingQuestionId(null);
      setQuestionDraft({ text: "", topicId: "" });
      emitNotice({
        tone: "success",
        text: "Saved question changes.",
      });
    } catch (err) {
      emitNotice({
        tone: "error",
        text:
          err instanceof Error
            ? err.message
            : "Could not save question changes.",
      });
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="divide-y divide-border">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-subtle/40 px-5 py-3.5 sm:px-6">
        <div
          role="group"
          aria-label="OCR and topic review sections"
          className="flex flex-wrap items-center gap-2"
        >
          <button
            type="button"
            aria-pressed={subView === "ocr"}
            onClick={() => setSubView("ocr")}
            className={[
              "inline-flex min-h-11 items-center gap-2 rounded-lg border px-3.5 py-1.5 text-sm font-medium transition-colors cursor-pointer sm:min-h-9",
              subView === "ocr"
                ? "border-accent-border bg-accent-soft text-accent"
                : "border-border bg-surface text-ink-secondary hover:text-ink",
            ].join(" ")}
          >
            <FileSearch
              className="h-4 w-4 shrink-0"
              strokeWidth={1.6}
              aria-hidden="true"
            />
            <span>Low-confidence OCR pages</span>
            {ocrLoaded ? (
              <span className="font-mono text-xs tabular-nums">
                ({ocrPages.length})
              </span>
            ) : null}
          </button>

          <button
            type="button"
            aria-pressed={subView === "topics"}
            onClick={() => setSubView("topics")}
            className={[
              "inline-flex min-h-11 items-center gap-2 rounded-lg border px-3.5 py-1.5 text-sm font-medium transition-colors cursor-pointer sm:min-h-9",
              subView === "topics"
                ? "border-accent-border bg-accent-soft text-accent"
                : "border-border bg-surface text-ink-secondary hover:text-ink",
            ].join(" ")}
          >
            <Tags
              className="h-4 w-4 shrink-0"
              strokeWidth={1.6}
              aria-hidden="true"
            />
            <span>Extracted topics &amp; questions</span>
            {topicsLoaded ? (
              <span className="font-mono text-xs tabular-nums">
                ({topics.length})
              </span>
            ) : null}
          </button>
        </div>
      </div>

      {!onNotice && localNotice ? (
        <div className="p-4 sm:px-6">
          <Banner tone={localNotice.tone}>
            <p>{localNotice.text}</p>
          </Banner>
        </div>
      ) : null}

      {subView === "ocr" ? (
        ocrLoading ? (
          <div className="space-y-4 p-6">
            <Skeleton className="h-5 w-1/3" />
            <Skeleton className="h-28 w-full" />
            <Skeleton className="h-28 w-full" />
          </div>
        ) : ocrError ? (
          <div className="p-5 sm:p-6">
            <Banner
              tone="error"
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => void loadOcrPages()}
                >
                  Try again
                </Button>
              }
            >
              <p>{ocrError}</p>
            </Banner>
          </div>
        ) : ocrPages.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
            <CheckCircle2
              className="h-6 w-6 text-ink-muted"
              strokeWidth={1.5}
              aria-hidden="true"
            />
            <p className="text-sm font-medium text-ink">
              No low-confidence OCR pages waiting
            </p>
            <p className="max-w-md text-xs leading-relaxed text-ink-secondary">
              Scanned pages flagged below the OCR confidence threshold appear
              here for Moderator review.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {ocrPages.map((page) => {
              const confidenceLabel = formatConfidencePercent(
                page.ocrConfidence
              );
              const isSaving = busyKey === `ocr:${page.id}`;

              return (
                <li key={page.id} className="space-y-4 p-5 sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <CodePill>{page.resource.course.code}</CodePill>
                      <Link
                        to={`/resources/${encodeURIComponent(page.resourceId)}?page=${page.pageNo}`}
                        className="font-medium text-ink transition-colors hover:text-accent hover:underline"
                      >
                        {page.resource.title}
                      </Link>
                      <span className="font-mono text-xs text-ink-muted tabular-nums">
                        p. {page.pageNo}
                      </span>
                      <VerificationBadge
                        status={page.resource.verificationStatus}
                      />
                    </div>
                    {confidenceLabel ? (
                      <Tag className="border-unverified-border bg-unverified-soft font-mono text-unverified tabular-nums">
                        {confidenceLabel} confidence
                      </Tag>
                    ) : null}
                  </div>

                  <TextAreaField
                    label={`Corrected text (p. ${page.pageNo})`}
                    rows={4}
                    value={textDrafts[page.id] ?? page.text}
                    onChange={(event) =>
                      setTextDrafts((prev) => ({
                        ...prev,
                        [page.id]: event.target.value,
                      }))
                    }
                  />

                  <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                    <div className="min-w-0 flex-1">
                      <TextField
                        label="Review note"
                        optional
                        value={noteDrafts[page.id] ?? ""}
                        onChange={(event) =>
                          setNoteDrafts((prev) => ({
                            ...prev,
                            [page.id]: event.target.value,
                          }))
                        }
                        placeholder="Optional note describing OCR corrections"
                        maxLength={500}
                      />
                    </div>
                    <Button
                      size="sm"
                      disabled={isSaving}
                      onClick={() => void handleSaveOcrPage(page)}
                      className="shrink-0"
                    >
                      {isSaving ? "Saving..." : "Approve & save"}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )
      ) : topicsLoading ? (
        <div className="space-y-4 p-6">
          <Skeleton className="h-5 w-1/3" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : topicsError ? (
        <div className="p-5 sm:p-6">
          <Banner
            tone="error"
            action={
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void loadTopics()}
              >
                Try again
              </Button>
            }
          >
            <p>{topicsError}</p>
          </Banner>
        </div>
      ) : topics.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 px-6 py-12 text-center">
          <Tags
            className="h-6 w-6 text-ink-muted"
            strokeWidth={1.5}
            aria-hidden="true"
          />
          <p className="text-sm font-medium text-ink">
            No extracted topics yet
          </p>
          <p className="max-w-md text-xs leading-relaxed text-ink-secondary">
            Topics and past exam questions extracted from indexed Study
            Resources within your scope appear here for approval.
          </p>
        </div>
      ) : (
        <ul className="divide-y divide-border">
          {topics.map((topic) => {
            const isRenaming = editingTopicId === topic.id;
            const sameCourseTopics = topics.filter(
              (candidate) => candidate.courseId === topic.courseId
            );

            return (
              <li key={topic.id} className="space-y-4 p-5 sm:p-6">
                <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <CodePill>{topic.course.code}</CodePill>
                      {topic.approved ? (
                        <Tag className="border-verified-border bg-verified-soft text-verified">
                          Approved
                        </Tag>
                      ) : (
                        <Tag className="border-border bg-subtle text-ink-muted">
                          Unreviewed
                        </Tag>
                      )}
                      <span className="font-mono text-xs text-ink-muted tabular-nums">
                        {topic.questionCount}{" "}
                        {topic.questionCount === 1 ? "question" : "questions"}
                      </span>
                    </div>

                    {isRenaming ? (
                      <div className="flex flex-wrap items-center gap-2 max-w-lg">
                        <input
                          type="text"
                          aria-label={`Rename topic ${topic.name}`}
                          value={topicNameDraft}
                          onChange={(event) =>
                            setTopicNameDraft(event.target.value)
                          }
                          maxLength={120}
                          className={[
                            controlBaseClasses,
                            controlStateClasses(false),
                            "h-10 flex-1 min-w-44 text-sm",
                          ].join(" ")}
                        />
                        <Button
                          size="sm"
                          disabled={busyKey === `topic-rename:${topic.id}`}
                          onClick={() => void handleSaveTopicRename(topic)}
                        >
                          Save name
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            setEditingTopicId(null);
                            setTopicNameDraft("");
                          }}
                        >
                          Cancel
                        </Button>
                      </div>
                    ) : (
                      <p className="font-serif text-lg font-medium text-ink">
                        {topic.name}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <Button
                      size="sm"
                      variant={topic.approved ? "secondary" : "primary"}
                      disabled={busyKey === `topic-approve:${topic.id}`}
                      onClick={() => void handleToggleTopicApproved(topic)}
                    >
                      {topic.approved ? "Mark unreviewed" : "Approve topic"}
                    </Button>
                    {!isRenaming ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                          setEditingTopicId(topic.id);
                          setTopicNameDraft(topic.name);
                        }}
                      >
                        Rename
                      </Button>
                    ) : null}
                  </div>
                </div>

                {topic.questions.length > 0 ? (
                  <ul className="divide-y divide-border rounded-lg border border-border bg-canvas/50">
                    {topic.questions.map((question) => {
                      const isEditingQ = editingQuestionId === question.id;

                      return (
                        <li key={question.id} className="space-y-3 p-4">
                          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                            <div className="min-w-0 flex-1 space-y-1.5">
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                {question.questionNumber ? (
                                  <span className="font-mono font-medium text-ink tabular-nums">
                                    Q{question.questionNumber}
                                  </span>
                                ) : null}
                                <Link
                                  to={`/resources/${encodeURIComponent(question.resourceId)}?page=${question.pageNo}`}
                                  className="font-medium text-accent hover:underline"
                                >
                                  {question.resource?.title ?? "Study Resource"}
                                </Link>
                                <span className="font-mono text-ink-muted tabular-nums">
                                  p. {question.pageNo}
                                </span>
                                {question.academicYear ? (
                                  <span className="font-mono text-ink-muted tabular-nums">
                                    {question.academicYear}
                                  </span>
                                ) : null}
                                {question.approved ? (
                                  <span className="text-verified">
                                    Approved
                                  </span>
                                ) : (
                                  <span className="text-ink-muted">
                                    Unreviewed
                                  </span>
                                )}
                              </div>

                              {isEditingQ ? (
                                <div className="space-y-2.5 pt-1">
                                  <TextAreaField
                                    label="Question text"
                                    rows={3}
                                    value={questionDraft.text}
                                    onChange={(event) =>
                                      setQuestionDraft((prev) => ({
                                        ...prev,
                                        text: event.target.value,
                                      }))
                                    }
                                  />
                                  <div className="max-w-xs">
                                    <label
                                      htmlFor={`question-topic-${question.id}`}
                                      className="mb-1 block text-xs font-medium text-ink-secondary"
                                    >
                                      Assign topic
                                    </label>
                                    <select
                                      id={`question-topic-${question.id}`}
                                      value={questionDraft.topicId}
                                      onChange={(event) =>
                                        setQuestionDraft((prev) => ({
                                          ...prev,
                                          topicId: event.target.value,
                                        }))
                                      }
                                      className={[
                                        controlBaseClasses,
                                        controlStateClasses(false),
                                        "h-10 cursor-pointer text-sm",
                                      ].join(" ")}
                                    >
                                      {sameCourseTopics.map((candidate) => (
                                        <option
                                          key={candidate.id}
                                          value={candidate.id}
                                        >
                                          {candidate.name}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                  <div className="flex flex-wrap gap-2">
                                    <Button
                                      size="sm"
                                      disabled={
                                        busyKey ===
                                        `question-save:${question.id}`
                                      }
                                      onClick={() =>
                                        void handleSaveQuestionEdit(
                                          topic,
                                          question.id
                                        )
                                      }
                                    >
                                      Save question
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      onClick={() => {
                                        setEditingQuestionId(null);
                                        setQuestionDraft({
                                          text: "",
                                          topicId: "",
                                        });
                                      }}
                                    >
                                      Cancel
                                    </Button>
                                  </div>
                                </div>
                              ) : (
                                <p className="text-sm leading-relaxed text-ink">
                                  {question.text}
                                </p>
                              )}
                            </div>

                            {!isEditingQ ? (
                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                <Button
                                  size="sm"
                                  variant={
                                    question.approved ? "secondary" : "primary"
                                  }
                                  disabled={
                                    busyKey ===
                                    `question-approve:${question.id}`
                                  }
                                  onClick={() =>
                                    void handleToggleQuestionApproved(
                                      topic.id,
                                      question.id,
                                      question.approved
                                    )
                                  }
                                >
                                  {question.approved
                                    ? "Unapprove"
                                    : "Approve"}
                                </Button>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => {
                                    setEditingQuestionId(question.id);
                                    setQuestionDraft({
                                      text: question.text,
                                      topicId: topic.id,
                                    });
                                  }}
                                >
                                  Edit
                                </Button>
                              </div>
                            ) : null}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export default ModerationIntelligenceTab;
