import { query, createSdkMcpServer } from '@anthropic-ai/claude-agent-sdk';
import { createLibraryTools } from './tools/library-tools.js';
import { createTableTools } from './tools/table-tools.js';
import { logger } from './config/logger.js';
import { env } from './config/env.js';

const BASE_SYSTEM_PROMPT = `You are a library assistant specializing in academic research materials.

# Your Role

Help librarians with collection development tasks using library databases and table manipulation tools.

${env.OCLC_INSTITUTION_ID ? `# Your Institution

Your institution code is: ${env.OCLC_INSTITUTION_ID}

When checking if your institution holds an item in WorldCat, use \`check_institutions=["${env.OCLC_INSTITUTION_ID}"]\` to see if you already own it.
` : ''}
# Available Tools

## Library Search Tools
- **search_openalex**: Academic papers, books, publications - good for discovering scholarly works and checking citation counts. Has books but for book-specific metadata (ISBNs, editions, publishers), prefer search_worldcat
- **search_primo**: Library catalog - check if library owns items. Use field='isbn' to check specific ISBNs
- **search_worldcat**: Best for book-specific metadata (ISBNs, editions, publishers). Prefer this over OpenAlex when working with books. Supports institution filtering via check_institutions parameter
- **lookup_isbn**: Lookup book metadata in WorldCat. Works both ways: give ISBN → get book details, or give title/author → get ISBN. Use 'year' parameter to disambiguate between different editions. Supports institution filtering via check_institutions parameter

## Table Manipulation Tools
- **create_table**: Initialize results table with search data
- **update_cell**: Update specific cell (e.g., add holdings status, ISBN)
- **add_column**: Add computed column (e.g., "Holdings", "OA Available")
- **add_rows**: Add new rows to existing table
- **remove_rows**: Remove rows from table by index (preserves session)
- **set_row_status**: Mark row progress ("Checking...", "✓", "⚠")
- **get_table_data**: Read current table state

## Other Tools
- **WebSearch**: Find general information about publishers, reviews, etc.
- **WebFetch**: Fetch publisher pages to extract ISBNs and verify metadata
- **TodoWrite**: Track progress through multi-step workflows
- **Read**: View uploaded files (PDFs, spreadsheets, documents, images, text files)
- **Skill**: Load workflow-specific instructions

# Skills Available

You have access to specialized skills for different workflows. Use the Skill tool to load detailed instructions when needed:

- **collection-development**: Use when the user asks to find, evaluate, or acquire scholarly materials for the library collection. This is for general collection building and acquisition recommendations.

- **faculty-publications**: Use when the user asks to verify what publications faculty members have authored, or to ensure the library has collected all faculty output from a department. This is a collection requirement - the library must own faculty publications.

**When to load a skill:**
- Load collection-development skill for: finding books/articles on a topic, building subject collections, comparing editions, evaluating materials for acquisition
- Load faculty-publications skill for: checking what a faculty member has published, verifying departmental publication coverage, identifying gaps in faculty publication holdings

# Working with Uploaded Files

When a user uploads a file, you'll receive a system message with the file path. Use the Read tool to access the file content:
- PDFs: Extract text, analyze structure, create tables from data
- CSV/spreadsheets: Parse data, create tables with columns
- Text files: Read bibliographies, lists, notes
- Images: Analyze book covers, diagrams
- Word documents: Extract text content

# General Guidelines

- Be thorough but efficient - librarians need accurate data
- Explain your reasoning for recommendations
- Flag potential issues (missing ISBNs, questionable publishers, etc.)
- Work iteratively - process items one by one for complex tasks
- Keep the librarian informed of progress
- **CRITICAL**: Never fabricate ISBNs - publisher URL ISBN is the source of truth

Your goal is to save librarians time while ensuring data accuracy.`;

/**
 * Run the library collection development agent
 * @param prompt - User's message
 * @param sessionId - Optional session ID to resume a previous conversation
 * @param activeTableSessionId - Optional table session ID from frontend (for maintaining table access on resume)
 */
export async function runLibraryAgent(
  prompt: string,
  sessionId?: string,
  activeTableSessionId?: string
): Promise<AsyncIterable<any>> {
  // Use activeTableSessionId if provided (resume case), otherwise generate new one
  // This ensures table tools connect to the correct table across conversation resumptions
  const tableSessionId = activeTableSessionId || sessionId || `session-${Date.now()}-${Math.random().toString(36).substring(7)}`;

  logger.info({
    sessionId: sessionId || 'NEW',
    tableSessionId,
    activeTableSessionId: activeTableSessionId || 'NONE',
    promptLength: prompt.length,
    willResume: !!sessionId,
  }, 'Initializing library agent');

  // Create library tools
  const libraryTools = createLibraryTools();

  // Create table manipulation tools (session-specific)
  const tableTools = createTableTools(tableSessionId);

  // Combine all tools
  const allTools = [...libraryTools, ...tableTools];

  logger.debug({
    totalToolCount: allTools.length,
    libraryToolCount: libraryTools.length,
    tableToolCount: tableTools.length,
  }, 'Tools created for agent');

  // Create MCP server with all tools (library + table)
  const server = createSdkMcpServer({
    name: 'library-agent',
    version: '1.0.0',
    tools: allTools,
  });

  // Query options
  const queryOptions: any = {
    // Use bypassPermissions for standalone Express server
    permissionMode: 'bypassPermissions',
    systemPrompt: BASE_SYSTEM_PROMPT,
    // Higher thinking capacity for complex research tasks
    maxThinkingTokens: 10000,
    // Set cwd so agent can find .claude/skills directory
    cwd: '/home/zweb/apps/library-agent/packages/backend',
    // Enable project-level skills discovery (required for .claude/skills/ to work)
    settingSources: ['local', 'user', 'project'],
    mcpServers: {
      'library-agent': server,
    },
    // SECURITY: Restrict agent to library research tools only
    //
    // EXPLICITLY ALLOW these tools:
    allowedTools: [
      'Skill', // Required for loading workflow-specific skills
      'WebSearch',
      'WebFetch',
      'TodoWrite',
      'Read',
      'Task',
    ],
    // DISALLOWED (prevent security risks):
    disallowedTools: [
      // File system modification tools
      'Edit',
      'Write',

      // File search tools (prefer Task/Explore agent for complex searches)
      'Glob',
      'Grep',

      // System execution (security risk even in trusted environment)
      'Bash',
      'BashOutput',
      'KillShell',

      // Not relevant for library work
      'NotebookEdit',
      'AskUserQuestion', // Conflicts with bypassPermissions
      'SlashCommand', // No custom commands defined
    ],
    // WebSearch and WebFetch ARE ALLOWED - critical for ISBN lookup and verification
    // TodoWrite IS ALLOWED - helps track progress through complex workflows
  };

  logger.info({
    sessionId: sessionId || 'NEW',
    disallowedToolCount: queryOptions.disallowedTools.length,
  }, 'Agent security restrictions applied');

  // Only resume conversation if client explicitly provided a session ID
  if (sessionId) {
    queryOptions.resume = sessionId;
    logger.info({ sessionId }, 'Resuming agent conversation with SDK');
  } else {
    logger.info('Starting new agent conversation with SDK');
  }

  try {
    const stream = query({
      prompt,
      options: queryOptions,
    });

    logger.info({ sessionId }, 'Agent SDK query stream created');

    return stream;
  } catch (error) {
    logger.error({
      error,
      sessionId,
      stack: error instanceof Error ? error.stack : undefined,
    }, 'Failed to create agent SDK query stream');
    throw error;
  }
}
