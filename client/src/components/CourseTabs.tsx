import { useRef, type KeyboardEvent } from "react";

export type CourseTabId = "archive" | "posts" | "files" | "insights" | "ask";

export interface CourseTabDefinition {
  id: CourseTabId;
  label: string;
}

const COURSE_TABS: ReadonlyArray<CourseTabDefinition> = [
  { id: "archive", label: "Archive" },
  { id: "posts", label: "Q&A & Requests" },
  { id: "files", label: "Search in Files" },
  { id: "insights", label: "Insights" },
  { id: "ask", label: "Ask this Course" },
];

export interface CourseTabsProps {
  activeTab: CourseTabId;
  onChange: (tab: CourseTabId) => void;
  className?: string;
}

export function CourseTabs({
  activeTab,
  onChange,
  className = "",
}: CourseTabsProps) {
  const tabRefs = useRef<Partial<Record<CourseTabId, HTMLButtonElement | null>>>(
    {}
  );

  function focusTab(tabId: CourseTabId): void {
    const node = tabRefs.current[tabId];
    if (!node) return;
    node.focus();
    if (typeof node.scrollIntoView === "function") {
      node.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  }

  function handleKeyDown(
    event: KeyboardEvent<HTMLButtonElement>,
    currentIndex: number
  ): void {
    const count = COURSE_TABS.length;
    let targetIndex: number | null = null;

    switch (event.key) {
      case "ArrowRight":
        targetIndex = (currentIndex + 1) % count;
        break;
      case "ArrowLeft":
        targetIndex = (currentIndex - 1 + count) % count;
        break;
      case "Home":
        targetIndex = 0;
        break;
      case "End":
        targetIndex = count - 1;
        break;
      default:
        return;
    }

    event.preventDefault();
    const targetTab = COURSE_TABS[targetIndex];
    if (targetTab) {
      focusTab(targetTab.id);
    }
  }

  return (
    <div
      role="tablist"
      aria-label="Course sections"
      className={[
        "flex items-center gap-0.5 overflow-x-auto border-b border-border [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:gap-1",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {COURSE_TABS.map((tab, index) => {
        const isSelected = tab.id === activeTab;

        return (
          <button
            key={tab.id}
            ref={(el) => {
              tabRefs.current[tab.id] = el;
            }}
            type="button"
            role="tab"
            id={`course-tab-${tab.id}`}
            aria-selected={isSelected}
            tabIndex={isSelected ? 0 : -1}
            onClick={() => {
              onChange(tab.id);
              const node = tabRefs.current[tab.id];
              if (node && typeof node.scrollIntoView === "function") {
                node.scrollIntoView({ block: "nearest", inline: "nearest" });
              }
            }}
            onKeyDown={(event) => handleKeyDown(event, index)}
            className={[
              "relative inline-flex min-h-11 shrink-0 cursor-pointer items-center whitespace-nowrap px-2.5 py-2 text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent sm:px-3.5",
              isSelected
                ? "text-accent after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-accent"
                : "text-ink-secondary hover:text-ink",
            ].join(" ")}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}

export default CourseTabs;
