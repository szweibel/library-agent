import { tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { spawn } from 'child_process';
import { logger } from '../config/logger.js';

/**
 * Wrapper functions for calling Python library-tools package
 * Uses spawn with JSON data passing to prevent command injection vulnerabilities
 */

/**
 * Safely execute Python library-tools functions via spawn
 * @param module - Python module path (e.g., 'library_tools.openalex')
 * @param functionName - Function name to call
 * @param args - Arguments object to pass as JSON
 * @returns Promise with stdout from Python
 */
async function callPythonTool(
  module: string,
  functionName: string,
  args: Record<string, any>
): Promise<string> {
  return new Promise((resolve, reject) => {
    // Create Python script that reads JSON from stdin
    const pythonScript = `
import sys
import json
import asyncio
from ${module} import ${functionName}

try:
    args = json.load(sys.stdin)
    result = asyncio.run(${functionName}(**args))
    print(result)
except Exception as e:
    print(f"Error: {e}", file=sys.stderr)
    sys.exit(1)
`;

    // Spawn Python process with script via -c flag (safe since script is hardcoded)
    const pythonProcess = spawn('python3', ['-c', pythonScript]);

    let stdout = '';
    let stderr = '';

    // Collect output
    pythonProcess.stdout.on('data', (data) => {
      stdout += data.toString();
    });

    pythonProcess.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    // Write JSON args to stdin (safe - no shell interpolation)
    pythonProcess.stdin.write(JSON.stringify(args));
    pythonProcess.stdin.end();

    // Handle process completion
    pythonProcess.on('close', (code) => {
      if (code !== 0) {
        logger.error({ stderr, code }, 'Python tool execution failed');
        reject(new Error(`Python execution failed: ${stderr}`));
      } else {
        if (stderr) {
          logger.warn({ stderr }, 'Python tool stderr output');
        }
        resolve(stdout.trim());
      }
    });

    pythonProcess.on('error', (error) => {
      logger.error({ error }, 'Failed to spawn Python process');
      reject(error);
    });
  });
}

export function createLibraryTools() {
  /**
   * Tool: search_openalex
   * Search OpenAlex for academic works
   */
  const searchOpenAlex = tool(
    'search_openalex',
    `Search OpenAlex for academic papers, books, and scholarly publications.
Returns metadata including DOI, authors, citations, abstracts, and open access status.
Good for discovering scholarly works and checking citation counts. Has books but for book-specific metadata (ISBNs, editions, publishers), prefer search_worldcat.`,
    z.object({
      query: z.string().describe('Search query (keywords, title, author, etc.)'),
      year_from: z.number().optional().describe('Filter results from this year onwards'),
      open_access_only: z.boolean().optional().describe('Only return open access works'),
      limit: z.number().default(25).describe('Maximum number of results (default 25, max 50)'),
    }).shape,
    async (params) => {
      const args: Record<string, any> = {
        query: params.query,
        limit: params.limit,
      };

      if (params.year_from !== undefined) {
        args.year_from = params.year_from;
      }
      if (params.open_access_only !== undefined) {
        args.open_access_only = params.open_access_only;
      }

      const results = await callPythonTool('library_tools.openalex', 'search_works', args);

      return {
        content: [{
          type: 'text' as const,
          text: results,
        }],
      };
    }
  );

  /**
   * Tool: search_primo
   * Search the library catalog (Primo)
   */
  const searchPrimo = tool(
    'search_primo',
    `Search the library catalog (Primo) for books, articles, and other materials.
Checks availability and holdings status. Use this to determine if the library already owns an item.
To check if library owns a specific ISBN, use field='isbn' with the ISBN as the query.`,
    z.object({
      query: z.string().describe('Search query (title, author, ISBN, etc.)'),
      field: z.enum(['any', 'title', 'creator', 'subject', 'isbn', 'issn']).default('any')
        .describe('Field to search in'),
      operator: z.enum(['contains', 'exact']).default('contains')
        .describe('Search operator: "contains" for partial match, "exact" for precise match'),
      journals_only: z.boolean().optional().describe('Limit results to journals only'),
      limit: z.number().default(10).describe('Maximum number of results'),
    }).shape,
    async (params) => {
      const args: Record<string, any> = {
        query: params.query,
        field: params.field,
        operator: params.operator,
        limit: params.limit,
      };

      if (params.journals_only !== undefined) {
        args.journals_only = params.journals_only;
      }

      const results = await callPythonTool('library_tools.primo', 'search_primo', args);

      return {
        content: [{
          type: 'text' as const,
          text: results,
        }],
      };
    }
  );

  /**
   * Tool: search_worldcat
   * Search WorldCat for books
   */
  const searchWorldCat = tool(
    'search_worldcat',
    `Search WorldCat for books and check if institution holds them.
Returns ISBNs, OCLC numbers, publisher info, editions, and holdings information.
Best for book-specific metadata (ISBNs, editions, publishers). Prefer this over OpenAlex when working with books.

Holdings options:
- DEFAULT: Shows total count only (e.g., "65 libraries") - fast, clean
- check_institutions: Check specific institutions (e.g., ["ZGM", "NYP"]) - shows if they have it + total count. Use this to check if your institution owns it.
- fetch_holdings: Show which libraries have it (e.g., "65 libraries | At: X, Y, Z...") - useful for ILL. Use holdings_limit to control how many to show (default 10, suggest 20-30 for ILL).`,
    z.object({
      query: z.string().describe('Search query (keyword or subject)'),
      year_from: z.number().optional().describe('Filter from this year onwards'),
      year_to: z.number().optional().describe('Filter up to this year'),
      limit: z.number().default(25).describe('Maximum number of results'),
      fetch_holdings: z.boolean().default(false).describe('Set to true to see which libraries have each item (for ILL). Shows up to holdings_limit institutions.'),
      holdings_limit: z.number().optional().describe('When fetch_holdings=true, limit to N institutions per book (default 10, suggest 20-30 for ILL needs).'),
      check_institutions: z.array(z.string()).optional().describe('List of institution codes to check (e.g., ["ZGM", "NYP"]). Use to check if specific institutions own items. Faster than fetch_holdings.'),
    }).shape,
    async (params) => {
      const args: Record<string, any> = {
        query: params.query,
        limit: params.limit,
        fetch_holdings: params.fetch_holdings,
      };

      if (params.year_from !== undefined) {
        args.year_from = params.year_from;
      }
      if (params.year_to !== undefined) {
        args.year_to = params.year_to;
      }
      if (params.holdings_limit !== undefined) {
        args.holdings_limit = params.holdings_limit;
      }
      if (params.check_institutions !== undefined) {
        args.check_institutions = params.check_institutions;
      }

      const results = await callPythonTool('library_tools.worldcat', 'search_worldcat_books', args);

      return {
        content: [{
          type: 'text' as const,
          text: results,
        }],
      };
    }
  );

  /**
   * Tool: lookup_isbn
   * Lookup ISBN for a book using WorldCat
   */
  const lookupISBN = tool(
    'lookup_isbn',
    `Lookup book metadata in WorldCat. Works both ways:
1. Give ISBN → get book details (title, author, publisher, etc.)
2. Give title/author → get ISBN
Use 'year' parameter to disambiguate between different editions of the same book.

Holdings options:
- DEFAULT: Shows total count only (e.g., "65 libraries") - fast, clean
- check_institutions: Check specific institutions (e.g., ["ZGM", "NYP"]) - shows if they have it + total count. Use this to check if your institution owns it.
- fetch_holdings: Show which libraries have it (e.g., "65 libraries | At: X, Y, Z...") - useful for ILL. Use holdings_limit to control how many to show (default 10, suggest 20-30 for ILL).`,
    z.object({
      isbn: z.string().optional().describe('ISBN to lookup (for reverse lookup: ISBN → metadata)'),
      title: z.string().optional().describe('Book title (to find ISBN)'),
      author: z.string().optional().describe('Author name (to find ISBN)'),
      year: z.number().optional().describe('Publication year (helps disambiguate editions)'),
      doi: z.string().optional().describe('DOI if available (improves matching)'),
      fetch_holdings: z.boolean().default(false).describe('Set to true to see which libraries have this item (for ILL). Shows up to holdings_limit institutions.'),
      holdings_limit: z.number().optional().describe('When fetch_holdings=true, limit to N institutions (default 10, suggest 20-30 for ILL needs).'),
      check_institutions: z.array(z.string()).optional().describe('List of institution codes to check (e.g., ["ZGM", "NYP"]). Use to check if specific institutions own this item. Faster than fetch_holdings.'),
    }).shape,
    async (params) => {
      const args: Record<string, any> = {
        fetch_holdings: params.fetch_holdings,
      };

      if (params.isbn !== undefined) {
        args.isbn = params.isbn;
      }
      if (params.title !== undefined) {
        args.title = params.title;
      }
      if (params.author !== undefined) {
        args.author = params.author;
      }
      if (params.year !== undefined) {
        args.year = params.year;
      }
      if (params.doi !== undefined) {
        args.doi = params.doi;
      }
      if (params.holdings_limit !== undefined) {
        args.holdings_limit = params.holdings_limit;
      }
      if (params.check_institutions !== undefined) {
        args.check_institutions = params.check_institutions;
      }

      const result = await callPythonTool('library_tools.worldcat', 'lookup_worldcat_isbn', args);

      return {
        content: [{
          type: 'text' as const,
          text: result,
        }],
      };
    }
  );

  return [
    searchOpenAlex,
    searchPrimo,
    searchWorldCat,
    lookupISBN,
  ];
}
