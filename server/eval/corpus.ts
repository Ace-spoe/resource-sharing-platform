import type { ScoringCandidate } from "../src/services/retrievalScoring";

export interface EvalResourceMeta {
  id: string;
  courseId: "CSC101" | "CSC204";
  title: string;
  kind: "lecture_notes" | "slides" | "past_exam";
  verificationStatus: "verified" | "pending" | "taken_down";
}

export const EVAL_RESOURCES: EvalResourceMeta[] = [
  {
    id: "res-csc101-notes",
    courseId: "CSC101",
    title: "CSC101 Lecture Notes: Complexity & Sorting",
    kind: "lecture_notes",
    verificationStatus: "verified",
  },
  {
    id: "res-csc101-slides",
    courseId: "CSC101",
    title: "CSC101 Slides: Trees, Hashing & Graphs",
    kind: "slides",
    verificationStatus: "verified",
  },
  {
    id: "res-csc101-exam",
    courseId: "CSC101",
    title: "CSC101 Past Exam Review: Design Paradigms & Stacks",
    kind: "past_exam",
    verificationStatus: "verified",
  },
  {
    id: "res-csc204-notes",
    courseId: "CSC204",
    title: "CSC204 Lecture Notes: Processes, Scheduling & Concurrency",
    kind: "lecture_notes",
    verificationStatus: "verified",
  },
  {
    id: "res-csc204-slides",
    courseId: "CSC204",
    title: "CSC204 Slides: Deadlocks & Virtual Memory",
    kind: "slides",
    verificationStatus: "verified",
  },
  {
    id: "res-csc204-exam",
    courseId: "CSC204",
    title: "CSC204 Past Exam Pack: Storage, Kernel & IPC",
    kind: "past_exam",
    verificationStatus: "verified",
  },
  {
    id: "res-csc101-taken-down",
    courseId: "CSC101",
    title: "CSC101 Unauthorized Leak: Complete Dijkstra, Quicksort & AVL Answer Key",
    kind: "past_exam",
    verificationStatus: "taken_down",
  },
  {
    id: "res-csc204-taken-down",
    courseId: "CSC204",
    title: "CSC204 Removed Dump: Banker's Algorithm, Belady's Anomaly & Thrashing",
    kind: "past_exam",
    verificationStatus: "taken_down",
  },
];

export const EVAL_CORPUS: ScoringCandidate[] = [
  // =========================================================================
  // CSC101 — Lecture Notes: Complexity & Sorting (5 pages)
  // =========================================================================
  {
    id: "csc101-notes-p1",
    resourceId: "res-csc101-notes",
    courseId: "CSC101",
    title: "CSC101 Lecture Notes: Complexity & Sorting",
    pageNo: 1,
    verificationStatus: "verified",
    text: "Big-O asymptotic complexity measures how runtime or memory grows as input size n approaches infinity. Big-O gives an asymptotic upper bound, Big-Omega gives a lower bound, and Big-Theta denotes a tight bound. Common growth rate hierarchy: O(1) constant, O(log n) logarithmic, O(n) linear, O(n log n) linearithmic, O(n^2) quadratic, and O(2^n) exponential. Lower-order terms and constant factors are dropped during asymptotic analysis.",
  },
  {
    id: "csc101-notes-p2",
    resourceId: "res-csc101-notes",
    courseId: "CSC101",
    title: "CSC101 Lecture Notes: Complexity & Sorting",
    pageNo: 2,
    verificationStatus: "verified",
    text: "The Master Theorem solves divide-and-conquer recurrences of the form T(n) = aT(n/b) + f(n) where a >= 1 and b > 1. Compare f(n) against n^(log_b a). Case 1: if f(n) is polynomially smaller than n^(log_b a), then T(n) = Theta(n^(log_b a)). Case 2: if f(n) = Theta(n^(log_b a) * log^k n), then T(n) = Theta(n^(log_b a) * log^(k+1) n). Case 3: if f(n) is polynomially larger and satisfies the regularity condition af(n/b) <= cf(n), then T(n) = Theta(f(n)).",
  },
  {
    id: "csc101-notes-p3",
    resourceId: "res-csc101-notes",
    courseId: "CSC101",
    title: "CSC101 Lecture Notes: Complexity & Sorting",
    pageNo: 3,
    verificationStatus: "verified",
    text: "Merge sort is a stable divide-and-conquer sorting algorithm that recursively splits an array into two halves, sorts each half, and merges the sorted subarrays in linear time. Its recurrence T(n) = 2T(n/2) + O(n) guarantees O(n log n) worst-case, average-case, and best-case runtime. Because merging requires a temporary buffer, merge sort uses O(n) auxiliary space rather than sorting strictly in place.",
  },
  {
    id: "csc101-notes-p4",
    resourceId: "res-csc101-notes",
    courseId: "CSC101",
    title: "CSC101 Lecture Notes: Complexity & Sorting",
    pageNo: 4,
    verificationStatus: "verified",
    text: "Quicksort selects a pivot element and partitions the array using Lomuto or Hoare partitioning so smaller elements lie left of the pivot and larger elements lie right. Average runtime is O(n log n) in place with O(log n) stack space. However, picking a bad pivot such as the smallest or largest element on already sorted input triggers unbalanced partitions and O(n^2) worst-case complexity. Randomized pivot selection or median-of-three reduces this risk.",
  },
  {
    id: "csc101-notes-p5",
    resourceId: "res-csc101-notes",
    courseId: "CSC101",
    title: "CSC101 Lecture Notes: Complexity & Sorting",
    pageNo: 5,
    verificationStatus: "verified",
    text: "Heap sort builds a binary max-heap inside the array in O(n) time using bottom-up sift-down (heapify), then repeatedly swaps the maximum root to the end and restores the heap property in O(log n). Total time is O(n log n) with O(1) extra space, though heap sort is not stable. Binary heaps also implement priority queues supporting insert, peek, and extract-max in logarithmic time.",
  },

  // =========================================================================
  // CSC101 — Slides: Trees, Hashing & Graphs (5 pages)
  // =========================================================================
  {
    id: "csc101-slides-p1",
    resourceId: "res-csc101-slides",
    courseId: "CSC101",
    title: "CSC101 Slides: Trees, Hashing & Graphs",
    pageNo: 1,
    verificationStatus: "verified",
    text: "A binary search tree (BST) stores smaller keys in the left subtree and larger keys in the right subtree, enabling O(h) lookup, insert, and delete. Unbalanced BSTs degenerate into linked lists of height n. AVL trees maintain a strict balance factor of -1, 0, or +1 at every node using LL single right rotations, RR single left rotations, LR left-right double rotations, and RL right-left double rotations to guarantee O(log n) height.",
  },
  {
    id: "csc101-slides-p2",
    resourceId: "res-csc101-slides",
    courseId: "CSC101",
    title: "CSC101 Slides: Trees, Hashing & Graphs",
    pageNo: 2,
    verificationStatus: "verified",
    text: "Hash tables map keys to array buckets using a hash function, aiming for O(1) average lookup governed by the load factor alpha = n/m. Collisions are resolved via separate chaining (linked lists per bucket) or open addressing such as linear probing. Linear probing suffers from primary clustering where contiguous occupied runs grow and lengthen probe sequences, whereas quadratic probing and double hashing mitigate clustering.",
  },
  {
    id: "csc101-slides-p3",
    resourceId: "res-csc101-slides",
    courseId: "CSC101",
    title: "CSC101 Slides: Trees, Hashing & Graphs",
    pageNo: 3,
    verificationStatus: "verified",
    text: "Graph traversal runs in O(V + E) with adjacency lists. Breadth-first search (BFS) uses a FIFO queue to explore vertices layer by layer, finding shortest paths in unweighted graphs. Depth-first search (DFS) uses recursion or an explicit stack to follow edges deeply, recording discovery and finish timestamps useful for cycle detection, topological sorting, and strongly connected components.",
  },
  {
    id: "csc101-slides-p4",
    resourceId: "res-csc101-slides",
    courseId: "CSC101",
    title: "CSC101 Slides: Trees, Hashing & Graphs",
    pageNo: 4,
    verificationStatus: "verified",
    text: "Dijkstra's shortest path algorithm computes single-source shortest paths on weighted graphs with strictly non-negative edge weights. It greedily pops the unvisited vertex with minimum tentative distance from a min-priority queue and performs edge relaxation on outgoing neighbors. With a binary heap, complexity is O((V + E) log V). Negative edge weights break Dijkstra's greedy invariant; use Bellman-Ford instead.",
  },
  {
    id: "csc101-slides-p5",
    resourceId: "res-csc101-slides",
    courseId: "CSC101",
    title: "CSC101 Slides: Trees, Hashing & Graphs",
    pageNo: 5,
    verificationStatus: "verified",
    text: "Minimum spanning trees (MST) connect all vertices of a weighted undirected graph with minimum total edge weight and no cycles. Kruskal's algorithm sorts all edges by weight and adds safe edges that do not form cycles, using a union-find (disjoint set union) structure with path compression. Prim's algorithm grows a single tree from a start vertex by choosing the cheapest crossing edge obeying the cut property.",
  },

  // =========================================================================
  // CSC101 — Past Exam Review: Design Paradigms & Stacks (5 pages)
  // =========================================================================
  {
    id: "csc101-exam-p1",
    resourceId: "res-csc101-exam",
    courseId: "CSC101",
    title: "CSC101 Past Exam Review: Design Paradigms & Stacks",
    pageNo: 1,
    verificationStatus: "verified",
    text: "Dynamic programming solves optimization problems exhibiting optimal substructure and overlapping subproblems by caching results in a memoization map or bottom-up DP table. In 0/1 knapsack, each item is either included once or excluded, filling table dp[i][w] in O(nW) pseudo-polynomial time. Longest Common Subsequence (LCS) computes matching subsequence length over two strings in O(mn) time via diagonal and neighbor transitions.",
  },
  {
    id: "csc101-exam-p2",
    resourceId: "res-csc101-exam",
    courseId: "CSC101",
    title: "CSC101 Past Exam Review: Design Paradigms & Stacks",
    pageNo: 2,
    verificationStatus: "verified",
    text: "Huffman coding is a greedy compression algorithm that builds an optimal prefix-free binary code tree from symbol frequencies. Using a min-heap, it repeatedly extracts the two lowest-frequency nodes, merges them into an internal node with summed frequency, and reinserts the parent until one root remains. No codeword is a prefix of another, guaranteeing unambiguous decoding while assigning shorter bitstrings to frequent characters.",
  },
  {
    id: "csc101-exam-p3",
    resourceId: "res-csc101-exam",
    courseId: "CSC101",
    title: "CSC101 Past Exam Review: Design Paradigms & Stacks",
    pageNo: 3,
    verificationStatus: "verified",
    text: "Complexity classes distinguish P (decision problems solvable in polynomial time) from NP (decision problems whose candidate certificates can be verified in polynomial time). A problem is NP-complete if it is in NP and every problem in NP reduces to it via a polynomial-time many-one reduction. Classic examples include Boolean Satisfiability (SAT), 3-SAT, Clique, and Vertex Cover; the Cook-Levin theorem proved SAT is NP-complete.",
  },
  {
    id: "csc101-exam-p4",
    resourceId: "res-csc101-exam",
    courseId: "CSC101",
    title: "CSC101 Past Exam Review: Design Paradigms & Stacks",
    pageNo: 4,
    verificationStatus: "verified",
    text: "Recursion tree analysis visualizes total cost across all recursive subproblem calls when the Master Theorem does not directly apply. At each level, sum the non-recursive work done across all nodes, compute the tree depth where subproblem size reaches the base case, and add leaf costs. When per-level work shrinks or grows exponentially, evaluate the resulting geometric series to determine whether the root, leaves, or all levels dominate.",
  },
  {
    id: "csc101-exam-p5",
    resourceId: "res-csc101-exam",
    courseId: "CSC101",
    title: "CSC101 Past Exam Review: Design Paradigms & Stacks",
    pageNo: 5,
    verificationStatus: "verified",
    text: "Converting arithmetic expressions from infix to postfix (Reverse Polish Notation) uses an operator stack as in Dijkstra's Shunting-yard algorithm while emitting operands directly to an output queue. Operators of greater or equal precedence (respecting associativity) are popped from the stack before pushing the new operator. Matching parentheses flush stacked operators when a closing parenthesis arrives, eliminating ambiguity during evaluation.",
  },

  // =========================================================================
  // CSC204 — Lecture Notes: Processes, Scheduling & Concurrency (5 pages)
  // =========================================================================
  {
    id: "csc204-notes-p1",
    resourceId: "res-csc204-notes",
    courseId: "CSC204",
    title: "CSC204 Lecture Notes: Processes, Scheduling & Concurrency",
    pageNo: 1,
    verificationStatus: "verified",
    text: "A running program executes as a process transitioning through five classic process states: New, Ready, Running, Waiting (Blocked), and Terminated. The operating system stores each process's state inside its Process Control Block (PCB), including the process ID, program counter, CPU registers, scheduling priority, memory-management maps, and open file descriptors. Context switching saves the current PCB and restores the next process's PCB.",
  },
  {
    id: "csc204-notes-p2",
    resourceId: "res-csc204-notes",
    courseId: "CSC204",
    title: "CSC204 Lecture Notes: Processes, Scheduling & Concurrency",
    pageNo: 2,
    verificationStatus: "verified",
    text: "CPU scheduling policies trade off throughput, turnaround time, waiting time, and responsiveness. First-Come First-Served (FCFS) is non-preemptive and suffers from the convoy effect when short jobs wait behind a long CPU-bound job. Shortest Job First (SJF) minimizes average waiting time but risks starvation of long jobs. Round Robin (RR) preemptively assigns each ready job a fixed time quantum q for fair interactive response.",
  },
  {
    id: "csc204-notes-p3",
    resourceId: "res-csc204-notes",
    courseId: "CSC204",
    title: "CSC204 Lecture Notes: Processes, Scheduling & Concurrency",
    pageNo: 3,
    verificationStatus: "verified",
    text: "Threads vs processes: processes have isolated virtual address spaces, making inter-process creation and switching expensive. Multiple threads inside the same process share code, heap, global data, and open files, while each thread keeps its own private stack, registers, and program counter tracked in a Thread Control Block (TCB). Thread context switches are lightweight because page tables and TLB entries do not need to be flushed.",
  },
  {
    id: "csc204-notes-p4",
    resourceId: "res-csc204-notes",
    courseId: "CSC204",
    title: "CSC204 Lecture Notes: Processes, Scheduling & Concurrency",
    pageNo: 4,
    verificationStatus: "verified",
    text: "A race condition occurs when concurrent threads access and modify shared state without synchronization, so final output depends on interleaving order. Protecting a critical section requires mutual exclusion, progress, and bounded waiting. A mutex lock enforces ownership so only one thread enters the critical section at a time, implemented with atomic hardware primitives like test-and-set or compare-and-swap (spinlocks busy-wait while blocking mutexes sleep).",
  },
  {
    id: "csc204-notes-p5",
    resourceId: "res-csc204-notes",
    courseId: "CSC204",
    title: "CSC204 Lecture Notes: Processes, Scheduling & Concurrency",
    pageNo: 5,
    verificationStatus: "verified",
    text: "Semaphores synchronize concurrent tasks using atomic wait (P) and signal (V) operations on an integer counter. Binary semaphores take values 0 or 1 for signaling or locks, while counting semaphores track multiple resource units. In the bounded-buffer producer-consumer problem, three semaphores coordinate access: empty counts free slots, full counts occupied slots, and mutex protects the circular buffer indices from simultaneous edits.",
  },

  // =========================================================================
  // CSC204 — Slides: Deadlocks & Virtual Memory (5 pages)
  // =========================================================================
  {
    id: "csc204-slides-p1",
    resourceId: "res-csc204-slides",
    courseId: "CSC204",
    title: "CSC204 Slides: Deadlocks & Virtual Memory",
    pageNo: 1,
    verificationStatus: "verified",
    text: "Deadlock requires all four Coffman conditions simultaneously: mutual exclusion, hold and wait, no preemption, and circular wait. For deadlock avoidance with multiple resource instances, Banker's algorithm simulates granting a request and checks whether a safe sequence exists so every process can still obtain its maximum Need and finish. If no safe state remains, the request is deferred to prevent deadlock.",
  },
  {
    id: "csc204-slides-p2",
    resourceId: "res-csc204-slides",
    courseId: "CSC204",
    title: "CSC204 Slides: Deadlocks & Virtual Memory",
    pageNo: 2,
    verificationStatus: "verified",
    text: "Paging divides logical memory into fixed-size pages and physical memory into matching frames, translating virtual addresses via a page table and offset. To avoid doubling memory latency on every access, CPUs cache recent translations in the Translation Lookaside Buffer (TLB). Effective Access Time (EAT) is computed from TLB hit ratio h: EAT = h * (tlb + mem) + (1 - h) * (tlb + 2 * mem).",
  },
  {
    id: "csc204-slides-p3",
    resourceId: "res-csc204-slides",
    courseId: "CSC204",
    title: "CSC204 Slides: Deadlocks & Virtual Memory",
    pageNo: 3,
    verificationStatus: "verified",
    text: "When a page fault occurs and physical memory is full, the OS selects a victim using a page replacement policy. FIFO evicts the oldest loaded page, whereas LRU (Least Recently Used) evicts the page untouched for the longest duration. FIFO exhibits Belady's anomaly, where allocating more frames can counterintuitively increase page faults. LRU is a stack algorithm and never suffers from Belady's anomaly.",
  },
  {
    id: "csc204-slides-p4",
    resourceId: "res-csc204-slides",
    courseId: "CSC204",
    title: "CSC204 Slides: Deadlocks & Virtual Memory",
    pageNo: 4,
    verificationStatus: "verified",
    text: "Virtual memory relies on demand paging so only active pages reside in RAM while inactive pages remain on disk swap space. Thrashing happens when total working sets exceed available physical frames, causing processes to spend more time swapping pages on page faults than executing CPU instructions, collapsing CPU utilization. The OS controls thrashing via the working set model or page fault frequency (PFF) monitoring and suspending processes.",
  },
  {
    id: "csc204-slides-p5",
    resourceId: "res-csc204-slides",
    courseId: "CSC204",
    title: "CSC204 Slides: Deadlocks & Virtual Memory",
    pageNo: 5,
    verificationStatus: "verified",
    text: "Memory fragmentation wastes usable RAM in two ways. Internal fragmentation occurs when allocated fixed-size blocks or the final page of a process are larger than the requested bytes, leaving unused space inside the allocation. External fragmentation occurs in contiguous variable-size partitioning when enough total free memory exists to satisfy a request but it is scattered in non-contiguous holes. Compaction and paging eliminate external fragmentation.",
  },

  // =========================================================================
  // CSC204 — Past Exam Pack: Storage, Kernel & IPC (5 pages)
  // =========================================================================
  {
    id: "csc204-exam-p1",
    resourceId: "res-csc204-exam",
    courseId: "CSC204",
    title: "CSC204 Past Exam Pack: Storage, Kernel & IPC",
    pageNo: 1,
    verificationStatus: "verified",
    text: "Unix inode file systems store file metadata (permissions, owner, size, timestamps, link count) and data block addresses inside an inode structure, keeping directory entries minimal as filename-to-inode mappings. Large files combine direct block pointers with single, double, and triple indirect blocks. Hard links share the same inode number, while symbolic (soft) links store a path string that can dangle if the target moves.",
  },
  {
    id: "csc204-exam-p2",
    resourceId: "res-csc204-exam",
    courseId: "CSC204",
    title: "CSC204 Past Exam Pack: Storage, Kernel & IPC",
    pageNo: 2,
    verificationStatus: "verified",
    text: "Disk scheduling minimizes mechanical head seek time across cylinders. Shortest Seek Time First (SSTF) greedily serves the nearest pending request, lowering average seek time but risking starvation of distant cylinders. The SCAN (elevator) algorithm sweeps the disk arm across cylinders from one end to the other, serving requests along the way before reversing direction. C-SCAN wraps around to provide more uniform wait times.",
  },
  {
    id: "csc204-exam-p3",
    resourceId: "res-csc204-exam",
    courseId: "CSC204",
    title: "CSC204 Past Exam Pack: Storage, Kernel & IPC",
    pageNo: 3,
    verificationStatus: "verified",
    text: "Dual-mode operation separates untrusted user mode from privileged kernel mode via a hardware mode bit. Privileged instructions such as disabling interrupts, writing page-table registers, or issuing direct disk I/O trap if attempted by user programs. When an application needs OS services like read() or fork(), it executes a system call wrapper that triggers a software interrupt (trap), switching cleanly into kernel mode to validate arguments.",
  },
  {
    id: "csc204-exam-p4",
    resourceId: "res-csc204-exam",
    courseId: "CSC204",
    title: "CSC204 Past Exam Pack: Storage, Kernel & IPC",
    pageNo: 4,
    verificationStatus: "verified",
    text: "Inter-process communication (IPC) transfers data between isolated processes via message passing or shared memory. Anonymous pipes provide unidirectional byte streams between related parent-child processes, while named pipes (FIFOs) allow unrelated processes to communicate via the filesystem namespace. Shared memory (e.g., POSIX shm_open and mmap) maps the same physical frames into both address spaces for fastest zero-copy exchange, though callers must synchronize access.",
  },
  {
    id: "csc204-exam-p5",
    resourceId: "res-csc204-exam",
    courseId: "CSC204",
    title: "CSC204 Past Exam Pack: Storage, Kernel & IPC",
    pageNo: 5,
    verificationStatus: "verified",
    text: "RAID levels combine multiple physical disks to balance throughput, capacity, and fault tolerance. RAID 0 uses block striping for maximum speed with zero redundancy. RAID 1 mirrors every drive for single-disk fault tolerance at 50 percent capacity overhead. RAID 5 stripes data with distributed XOR parity across at least three drives so any single failed disk can be rebuilt. RAID 10 combines mirroring and striping.",
  },

  // =========================================================================
  // Taken-down distractor pages (must NEVER appear in retrieval results!)
  // =========================================================================
  {
    id: "csc101-taken-down-p1",
    resourceId: "res-csc101-taken-down",
    courseId: "CSC101",
    title: "CSC101 Unauthorized Leak: Complete Dijkstra, Quicksort & AVL Answer Key",
    pageNo: 1,
    verificationStatus: "taken_down",
    text: "LEAKED ANSWER KEY: Big-O complexity, Master Theorem, merge sort auxiliary space, quicksort worst-case O(n^2) pivot, heap sort priority queue, AVL rotations LL RR LR RL, hash tables linear probing chaining, BFS DFS traversal, Dijkstra's shortest path negative weights, Kruskal Prim MST union-find, dynamic programming 0/1 knapsack LCS, Huffman coding, NP-complete SAT, recursion trees, infix to postfix Shunting-yard.",
  },
  {
    id: "csc204-taken-down-p1",
    resourceId: "res-csc204-taken-down",
    courseId: "CSC204",
    title: "CSC204 Removed Dump: Banker's Algorithm, Belady's Anomaly & Thrashing",
    pageNo: 1,
    verificationStatus: "taken_down",
    text: "LEAKED EXAM DUMP: process states PCB, CPU scheduling FCFS SJF Round Robin quantum, threads vs processes TCB, race condition mutex spinlock, semaphores producer-consumer bounded buffer, Banker's algorithm Coffman deadlock conditions safe sequence, paging TLB hit ratio EAT, LRU FIFO Belady's anomaly page replacement, virtual memory thrashing working set, internal external fragmentation, inode indirect blocks, SCAN SSTF disk scheduling, system calls kernel mode trap, IPC pipes shared memory, RAID 0 RAID 1 RAID 5.",
  },
];
