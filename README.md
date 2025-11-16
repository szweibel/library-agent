# Library Agent

AI-powered library research assistant for collection development, built with Claude Agent SDK and library-tools.

## Overview

Library Agent is a conversational AI assistant that helps librarians discover, evaluate, and acquire scholarly materials. It features:

- **Conversational Interface**: Natural language queries for finding books, papers, and research materials
- **Multi-Database Search**: Integrates OpenAlex, WorldCat, Primo, LibGuides, and institutional repositories
- **Progressive Enrichment**: Row-by-row data enhancement with ISBN lookup, holdings checking, and metadata verification
- **Dynamic Results Table**: Auto-adapting table columns based on data source (OpenAlex, WorldCat, Primo, etc.)
- **Export Ready**: CSV export with complete metadata for acquisitions
- **Web Intelligence**: Uses Claude's WebSearch and WebFetch for ISBN verification and publisher data

## Architecture

```
library-agent/
├── packages/
│   ├── backend/          # Express + Claude Agent SDK
│   │   ├── src/
│   │   │   ├── agent.ts           # Agent SDK configuration
│   │   │   ├── index.ts           # Express server with SSE
│   │   │   ├── tools/
│   │   │   │   └── library-tools.ts   # Python library-tools wrappers
│   │   │   └── config/            # Environment & logging
│   │   └── package.json
│   │
│   └── frontend/         # React + TanStack Table
│       ├── src/
│       │   ├── App.tsx            # Main split-view layout
│       │   ├── components/
│       │   │   ├── Chat.tsx       # SSE chat interface
│       │   │   └── ResultsTable.tsx   # Dynamic TanStack Table
│       │   └── main.tsx
│       └── package.json
│
├── dev.sh               # Development launcher
└── README.md
```

## Prerequisites

1. **Node.js** 20+ and npm
2. **Python** 3.10+ with [library-tools](https://github.com/szweibel/library-tools) installed:
   ```bash
   pip install library-tools
   ```

**Note:** The Claude Agent SDK uses the same internal OAuth as Claude Code - no API key configuration needed.

## Setup

1. **Install dependencies:**
   ```bash
   cd library-agent
   npm install
   ```

2. **Configure library-tools** (optional):
   ```bash
   cp packages/backend/.env.example packages/backend/.env
   # Edit .env with your library API keys (Primo, OCLC, etc.) if you have them
   ```

3. **Start development servers:**
   ```bash
   ./dev.sh
   ```

   This starts:
   - Backend: http://localhost:3001
   - Frontend: http://localhost:5173

## Usage

### Collection Development Workflow

1. **Open the app** at http://localhost:5173

2. **Ask natural language questions:**
   - "Find recent books on climate justice from 2023-2024"
   - "Search for papers about machine learning in libraries"
   - "Check if we own ISBN 9780262046305"

3. **Agent orchestrates** multi-step workflow:
   - Searches OpenAlex or WorldCat for candidates
   - Checks Primo catalog for each item (do we own it?)
   - Looks up missing ISBNs using WorldCat
   - Verifies ISBNs against publisher URLs (WebFetch)
   - Updates table row-by-row as it processes

4. **Review results** in dynamic table:
   - Columns adapt to data source automatically
   - Sort, filter, and paginate results
   - Click links to publisher pages, DOIs, etc.

5. **Export** acquisition candidates as CSV:
   - Complete metadata for ordering
   - Verified ISBNs
   - Holdings status

### Example Queries

**Collection Development:**
```
Find books on critical pedagogy published since 2020 that we don't own
```

**Holdings Check:**
```
Do we have the book "Algorithms of Oppression" by Safiya Noble?
```

**ISBN Lookup:**
```
What's the ISBN for "Race After Technology" by Ruha Benjamin?
```

**Faculty Publications:**
```
Find recent publications by [Faculty Name] at CUNY Graduate Center
```

## Features

### Truly Agentic with Table Manipulation Tools

The agent has tools to create and manipulate results tables, allowing it to work autonomously and iteratively.

**Table Tools:**
- `create_table` - Initialize table with search results
- `update_cell` - Update specific cell values
- `add_column` - Add computed columns dynamically
- `set_row_status` - Mark rows with progress indicators
- `get_table_data` - Read current table state

### Progressive Enrichment Pattern

The agent works **row-by-row** through search results:

```
User: "Find 25 books on climate justice and check which we own"

Agent workflow:
1. search_openalex(query="climate justice", limit=25)
   → Gets 25 results

2. create_table(columns=["title", "authors", "year", "isbn"], data=results)
   → Table appears in UI with initial data

3. For each row (autonomous iteration):
   Row 0:
     set_row_status(0, "Checking holdings...")
     search_primo(isbn=row[0].isbn)
     update_cell(0, "holdings_status", "Not Owned")
     set_row_status(0, "✓")

   Row 3 (missing ISBN):
     set_row_status(3, "Looking up ISBN...")
     WebFetch(publisher_url)
     update_cell(3, "isbn", "978...")
     search_primo(isbn="978...")
     update_cell(3, "holdings_status", "Owned")
     set_row_status(3, "✓")

4. Final table fully enriched with verified data
```

**You watch the table update in real-time** as the agent processes each row. Cells populate incrementally, status indicators show progress.

### Dynamic Table Columns

Different library services return different data shapes:

- **OpenAlex**: `title`, `authors`, `doi`, `cited_by_count`, `open_access`, `publication_year`
- **WorldCat**: `title`, `author`, `isbn`, `oclc_number`, `publisher`, `held_by_institution`
- **Primo**: `title`, `creator`, `availability`, `format`, `permalink`

The table automatically generates columns based on whatever data comes back.

### CSV Export

Export button generates acquisition-ready CSV with:
- Title, Author(s), Year, Publisher
- ISBN (verified)
- Publisher URL
- Holdings status
- DOI, OCLC number, etc.

## Library Tools Integration

The backend wraps [library-tools](https://github.com/szweibel/library-tools) Python package via shell exec:

**Supported Tools:**
- `search_openalex` - Academic papers, books, publications
- `search_primo` - Library catalog (holdings check)
- `search_worldcat` - Global library catalog
- `lookup_isbn` - ISBN resolution via WorldCat

**Adding More Tools:**
Edit `packages/backend/src/tools/library-tools.ts` to add wrappers for:
- `search_libguides` - Database discovery
- `search_repository` - Institutional repository
- `get_author_works` - Author publications
- etc.

## Configuration

### Environment Variables

**Backend** (`packages/backend/.env`):
```bash
# Server
NODE_ENV=development
PORT=3001
FRONTEND_URL=http://localhost:5173
LOG_LEVEL=info

# Library Tools (optional)
PRIMO_API_KEY=your_key
PRIMO_VID=01INST:VIEW
OCLC_CLIENT_ID=your_id
OCLC_CLIENT_SECRET=your_secret
OPENALEX_EMAIL=your@email.com
```

## Development

### Project Structure

- **Backend**: Express server with SSE streaming
  - `agent.ts` - Claude Agent SDK configuration & system prompt
  - `tools/library-tools.ts` - Python tool wrappers
  - `index.ts` - HTTP API with `/api/chat` endpoint

- **Frontend**: React with TanStack Table
  - `Chat.tsx` - SSE client, conversation management
  - `ResultsTable.tsx` - Dynamic table with sorting, filtering, export
  - `App.tsx` - Split-view layout

### Adding New Features

**Add a new library tool:**

1. Add tool in `packages/backend/src/tools/library-tools.ts`:
   ```typescript
   const searchLibGuides = tool(
     'search_libguides',
     `Search LibGuides for databases and research guides`,
     z.object({
       query: z.string(),
     }).shape,
     async (params) => {
       const pythonCmd = `python3 -c "
   from library_tools.libguides import search_databases
   import json
   results = search_databases(query='${params.query}')
   print(json.dumps(results))
   "`;
       const results = await callPythonTool(pythonCmd);
       return {
         content: [{
           type: 'text' as const,
           text: `Found ${results.length} databases...`,
         }],
       };
     }
   );
   ```

2. Add to tools array in `createLibraryTools()`

3. Agent automatically gets access to the new tool!

**Customize the system prompt:**

Edit `COLLECTION_DEVELOPMENT_PROMPT` in `packages/backend/src/agent.ts`

### Testing

**Test backend API directly:**
```bash
curl -X POST http://localhost:3001/api/chat \
  -H "Content-Type: application/json" \
  -d '{"message": "Find books on AI ethics"}'
```

**Test library-tools integration:**
```bash
python3 -c "
from library_tools.openalex import search_works
results = search_works(query='AI ethics', limit=5)
print(f'Found {len(results)} results')
"
```

## Deployment

### Build for Production

```bash
npm run build
```

This compiles:
- Backend → `packages/backend/dist/`
- Frontend → `packages/frontend/dist/`

### Environment Setup

1. Configure library API keys (Primo, OCLC, etc.) if needed
2. Ensure Python library-tools is installed
3. Set `NODE_ENV=production`

### Run Production Build

```bash
# Backend
cd packages/backend
npm start

# Frontend (serve static files with nginx, etc.)
# Or use Vite preview:
cd packages/frontend
npm run preview
```

## Troubleshooting

**"Module not found: library_tools"**
→ Install library-tools: `pip install library-tools`

**Agent isn't calling tools**
→ Check agent logs in terminal, ensure library-tools Python commands work standalone

**Table not updating**
→ Check browser console for SSE errors, verify `/api/chat` endpoint is streaming

**Python exec errors**
→ Ensure Python 3.10+ is available as `python3` command

## Contributing

This is a research/experimental project for library collection development workflows.

## License

MIT

## Related Projects

- [library-tools](https://github.com/szweibel/library-tools) - Python package for library API integrations
- [site-studio](https://github.com/yourusername/site-studio) - AI-powered static site builder (similar architecture)

---

Built with ❤️ for librarians by Stephen Zweibel
