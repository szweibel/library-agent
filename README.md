# Library Agent

AI research assistant for library collection development.

## What it does

Chat interface where an AI agent searches academic databases, checks library holdings, and builds interactive tables of results. The agent can work iteratively through data - searching, enriching, and updating tables in real-time.

**Data sources:** OpenAlex, OCLC WorldCat, Ex Libris Primo, LibGuides API, institutional repositories

## Tech Stack

**Frontend:** React + TypeScript + Vite + Tailwind CSS + shadcn/ui
**Backend:** Express + Claude Agent SDK
**Communication:** Server-Sent Events for streaming responses

## Prerequisites

- Node.js 18+
- Anthropic API key

## Setup

```bash
# Install
npm install

# Configure
cp packages/backend/.env.example packages/backend/.env
# Edit .env and add ANTHROPIC_API_KEY and library API keys

# Run
npm run dev
```

- Frontend: http://localhost:5173
- Backend: http://localhost:3001

## Example Queries

```
Find recent books on climate justice from 2023-2024
Search WorldCat for books about AI ethics published since 2020
Check our Primo catalog for ISBN 9780262046305
Find papers by [faculty name] in OpenAlex
```

The agent searches databases, creates tables, and can iteratively enrich data row-by-row.

## Features

- **Multi-tab interface** with resizable panels
- **Real-time table updates** as agent works
- **Table manipulation tools** - agent can create, update, add columns/rows
- **Multi-table workspace** - open and work with multiple tables
- **File upload** - attach PDFs, spreadsheets, documents
- **Dark mode**
- **Export** tables to CSV

## Agent Tools

**Search:**
- `search_openalex` - Academic publications
- `search_worldcat` - Library holdings worldwide
- `search_primo` - Institutional catalog
- `search_libguides` - Research guides
- `search_repository` - Institutional repository

**Table manipulation:**
- `create_table`, `update_cell`, `add_column`, `add_rows`
- `set_row_status` - Progress indicators
- `batch_update_cells`, `batch_set_status`
- `list_workspace_tables`, `get_table`

## Configuration

See `packages/backend/.env.example` for all options. Required:

```bash
ANTHROPIC_API_KEY=your_key
```

Optional library API keys:
```bash
PRIMO_API_KEY=your_key
OCLC_CLIENT_ID=your_id
OCLC_CLIENT_SECRET=your_secret
LIBGUIDES_CLIENT_ID=your_id
LIBGUIDES_CLIENT_SECRET=your_secret
```

## Project Structure

```
library-agent/
├── packages/
│   ├── backend/
│   │   ├── src/
│   │   │   ├── agent.ts          # Agent configuration
│   │   │   ├── index.ts          # Express + SSE endpoints
│   │   │   ├── tools/            # Agent tools
│   │   │   └── state/            # Table state management
│   │   └── .env
│   └── frontend/
│       └── src/
│           ├── components/       # React components
│           └── App.tsx           # Main layout
├── scripts/
│   └── kill-ports.js            # Process cleanup
└── package.json                 # Monorepo config
```

## License

MIT
