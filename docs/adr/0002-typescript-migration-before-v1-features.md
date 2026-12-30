# Migrate existing JS/JSX codebase to TypeScript before v1 features

We will convert the existing Express 5 CommonJS (`server/`) and Vite React JSX (`client/`) codebases to strict TypeScript (`TS`/`TSX`) alongside automated tests and CI before building new v1 features.

## Considered Options
- **Keep JavaScript through v1**: faster short-term delivery of missing screens, then rewrite later. Rejected because type safety across Prisma, API contracts, and React views is valuable now and TypeScript is an explicit portfolio goal.
- **Convert to TypeScript upfront** (chosen): establishes shared types, catches existing runtime bugs early, and avoids a bigger rewrite after v1 grows.
