import { useCallback, useEffect, useState } from "react";

const STORAGE_KEY = "camparc.pinnedCourses";
const PINNED_COURSES_EVENT = "camparc:pinned-courses";

function normalizeIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

export function getPinnedCourseIds(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return normalizeIds(parsed);
  } catch {
    return [];
  }
}

function savePinnedCourseIds(ids: string[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // Ignore storage quota or private-mode access errors.
  }
}

function emitPinnedCoursesChange(ids: string[]): void {
  if (typeof window === "undefined") return;
  try {
    window.dispatchEvent(
      new CustomEvent<string[]>(PINNED_COURSES_EVENT, { detail: ids })
    );
  } catch {
    // Ignore if CustomEvent is unavailable in restricted environments.
  }
}

export function togglePinnedCourse(courseId: string): string[] {
  const trimmed = courseId.trim();
  const current = getPinnedCourseIds();
  if (!trimmed) return current;

  const exists = current.includes(trimmed);
  const next = exists
    ? current.filter((id) => id !== trimmed)
    : [...current, trimmed];

  savePinnedCourseIds(next);
  emitPinnedCoursesChange(next);
  return next;
}

export function usePinnedCourses(): {
  pinnedIds: string[];
  isPinned: (courseId: string) => boolean;
  togglePin: (courseId: string) => string[];
} {
  const [pinnedIds, setPinnedIds] = useState<string[]>(() =>
    getPinnedCourseIds()
  );

  useEffect(() => {
    if (typeof window === "undefined") return;

    function handleLocalChange(event: Event): void {
      const customEvent = event as CustomEvent<string[]>;
      if (Array.isArray(customEvent.detail)) {
        setPinnedIds(normalizeIds(customEvent.detail));
      } else {
        setPinnedIds(getPinnedCourseIds());
      }
    }

    function handleStorage(event: StorageEvent): void {
      if (event.key === null || event.key === STORAGE_KEY) {
        setPinnedIds(getPinnedCourseIds());
      }
    }

    window.addEventListener(PINNED_COURSES_EVENT, handleLocalChange);
    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener(PINNED_COURSES_EVENT, handleLocalChange);
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  const isPinned = useCallback(
    (courseId: string) => pinnedIds.includes(courseId.trim()),
    [pinnedIds]
  );

  const togglePin = useCallback((courseId: string) => {
    const trimmed = courseId.trim();
    const next = togglePinnedCourse(trimmed);
    setPinnedIds(next);
    return next;
  }, []);

  return { pinnedIds, isPinned, togglePin };
}
