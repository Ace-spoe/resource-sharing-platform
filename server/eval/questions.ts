export interface EvalQuestion {
  id: string;
  courseId: "CSC101" | "CSC204";
  question: string;
  expectedResourceId: string;
  expectedPageNo: number;
}

export const EVAL_QUESTIONS: EvalQuestion[] = [
  // CSC101 (15 questions — 1 per distinct topic/page)
  {
    id: "Q01",
    courseId: "CSC101",
    question: "What is the difference between Big-O, Big-Omega, and Big-Theta asymptotic bounds?",
    expectedResourceId: "res-csc101-notes",
    expectedPageNo: 1,
  },
  {
    id: "Q02",
    courseId: "CSC101",
    question: "How do the three cases of the Master Theorem solve T(n) = aT(n/b) + f(n)?",
    expectedResourceId: "res-csc101-notes",
    expectedPageNo: 2,
  },
  {
    id: "Q03",
    courseId: "CSC101",
    question: "Why does merge sort need auxiliary space and is it a stable sorting algorithm?",
    expectedResourceId: "res-csc101-notes",
    expectedPageNo: 3,
  },
  {
    id: "Q04",
    courseId: "CSC101",
    question: "When does quicksort hit its O(n^2) worst case and how does pivot choice prevent it?",
    expectedResourceId: "res-csc101-notes",
    expectedPageNo: 4,
  },
  {
    id: "Q05",
    courseId: "CSC101",
    question: "How does heap sort build a binary max-heap in place and support priority queues?",
    expectedResourceId: "res-csc101-notes",
    expectedPageNo: 5,
  },
  {
    id: "Q06",
    courseId: "CSC101",
    question: "Which AVL tree rotations restore the balance factor after an insertion into a BST?",
    expectedResourceId: "res-csc101-slides",
    expectedPageNo: 1,
  },
  {
    id: "Q07",
    courseId: "CSC101",
    question: "How do separate chaining and linear probing handle collisions and primary clustering in hash tables?",
    expectedResourceId: "res-csc101-slides",
    expectedPageNo: 2,
  },
  {
    id: "Q08",
    courseId: "CSC101",
    question: "How do BFS and DFS differ in unweighted shortest paths and topological sorting?",
    expectedResourceId: "res-csc101-slides",
    expectedPageNo: 3,
  },
  {
    id: "Q09",
    courseId: "CSC101",
    question: "Why does Dijkstra's shortest path algorithm fail on negative edge weights?",
    expectedResourceId: "res-csc101-slides",
    expectedPageNo: 4,
  },
  {
    id: "Q10",
    courseId: "CSC101",
    question: "Compare how Kruskal's union-find and Prim's cut property build a minimum spanning tree.",
    expectedResourceId: "res-csc101-slides",
    expectedPageNo: 5,
  },
  {
    id: "Q11",
    courseId: "CSC101",
    question: "What properties make dynamic programming work for 0/1 knapsack and longest common subsequence?",
    expectedResourceId: "res-csc101-exam",
    expectedPageNo: 1,
  },
  {
    id: "Q12",
    courseId: "CSC101",
    question: "How does greedy Huffman coding construct an optimal prefix-free binary tree using a min-heap?",
    expectedResourceId: "res-csc101-exam",
    expectedPageNo: 2,
  },
  {
    id: "Q13",
    courseId: "CSC101",
    question: "What makes SAT NP-complete and how are polynomial-time reductions used between P and NP?",
    expectedResourceId: "res-csc101-exam",
    expectedPageNo: 3,
  },
  {
    id: "Q14",
    courseId: "CSC101",
    question: "How do you sum geometric series per-level costs in a recursion tree to bound runtime?",
    expectedResourceId: "res-csc101-exam",
    expectedPageNo: 4,
  },
  {
    id: "Q15",
    courseId: "CSC101",
    question: "How does the Shunting-yard stack algorithm convert infix expressions to postfix notation?",
    expectedResourceId: "res-csc101-exam",
    expectedPageNo: 5,
  },

  // CSC204 (15 questions — 1 per distinct topic/page)
  {
    id: "Q16",
    courseId: "CSC204",
    question: "What information is stored inside the Process Control Block during a context switch?",
    expectedResourceId: "res-csc204-notes",
    expectedPageNo: 1,
  },
  {
    id: "Q17",
    courseId: "CSC204",
    question: "How does Round Robin quantum scheduling compare to FCFS convoy effect and SJF starvation?",
    expectedResourceId: "res-csc204-notes",
    expectedPageNo: 2,
  },
  {
    id: "Q18",
    courseId: "CSC204",
    question: "What do threads share inside a process versus keep private in their Thread Control Block?",
    expectedResourceId: "res-csc204-notes",
    expectedPageNo: 3,
  },
  {
    id: "Q19",
    courseId: "CSC204",
    question: "How do mutex locks and atomic test-and-set stop race conditions in a critical section?",
    expectedResourceId: "res-csc204-notes",
    expectedPageNo: 4,
  },
  {
    id: "Q20",
    courseId: "CSC204",
    question: "Which semaphores coordinate the bounded-buffer producer-consumer problem?",
    expectedResourceId: "res-csc204-notes",
    expectedPageNo: 5,
  },
  {
    id: "Q21",
    courseId: "CSC204",
    question: "What are the four Coffman conditions and how does Banker's algorithm check for a safe sequence?",
    expectedResourceId: "res-csc204-slides",
    expectedPageNo: 1,
  },
  {
    id: "Q22",
    courseId: "CSC204",
    question: "How is Effective Access Time calculated from the TLB hit ratio during paging?",
    expectedResourceId: "res-csc204-slides",
    expectedPageNo: 2,
  },
  {
    id: "Q23",
    courseId: "CSC204",
    question: "Why does FIFO suffer from Belady's anomaly while LRU page replacement does not?",
    expectedResourceId: "res-csc204-slides",
    expectedPageNo: 3,
  },
  {
    id: "Q24",
    courseId: "CSC204",
    question: "What causes virtual memory thrashing and how does the working set model prevent it?",
    expectedResourceId: "res-csc204-slides",
    expectedPageNo: 4,
  },
  {
    id: "Q25",
    courseId: "CSC204",
    question: "Explain internal versus external memory fragmentation and how compaction fixes holes.",
    expectedResourceId: "res-csc204-slides",
    expectedPageNo: 5,
  },
  {
    id: "Q26",
    courseId: "CSC204",
    question: "How do Unix inode indirect block pointers work and how do hard links differ from symbolic links?",
    expectedResourceId: "res-csc204-exam",
    expectedPageNo: 1,
  },
  {
    id: "Q27",
    courseId: "CSC204",
    question: "How does SCAN elevator disk scheduling avoid the starvation seen in SSTF?",
    expectedResourceId: "res-csc204-exam",
    expectedPageNo: 2,
  },
  {
    id: "Q28",
    courseId: "CSC204",
    question: "How does a system call trap safely switch execution from user mode to kernel mode?",
    expectedResourceId: "res-csc204-exam",
    expectedPageNo: 3,
  },
  {
    id: "Q29",
    courseId: "CSC204",
    question: "Compare anonymous pipes, named FIFOs, and POSIX shared memory for inter-process communication.",
    expectedResourceId: "res-csc204-exam",
    expectedPageNo: 4,
  },
  {
    id: "Q30",
    courseId: "CSC204",
    question: "What are the differences in striping, mirroring, and distributed parity between RAID 0, RAID 1, and RAID 5?",
    expectedResourceId: "res-csc204-exam",
    expectedPageNo: 5,
  },
];

export const OUT_OF_SCOPE_QUESTIONS: string[] = [
  "How long should I bake sourdough bread in a Dutch oven at 450 Fahrenheit?",
  "What is the molecular orbital hybridization of benzene in quantum chemistry?",
  "Which Italian Renaissance painters pioneered chiaroscuro oil glazing techniques?",
];
