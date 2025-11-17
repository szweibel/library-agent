import { tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

/**
 * Wrapper functions for calling Python library-tools package
 * These execute Python commands to use the library-tools API
 */

async function callPythonTool(command: string): Promise<string> {
  try {
    const { stdout, stderr } = await execAsync(command);
    if (stderr) {
      console.error('Python stderr:', stderr);
    }
    // Python library-tools return formatted strings, not JSON
    return stdout.trim();
  } catch (error) {
    console.error('Python execution error:', error);
    throw error;
  }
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
      const { query, year_from, open_access_only, limit } = params;

      const pythonCmd = `python3 -c "
from library_tools.openalex import search_works
import asyncio
results = asyncio.run(search_works(
  query='${query.replace(/'/g, "\\'")}',
  ${year_from ? `year_from=${year_from},` : ''}
  ${open_access_only !== undefined ? `open_access_only=${open_access_only},` : ''}
  limit=${limit}
))
print(results)
"`;

      const results = await callPythonTool(pythonCmd);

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
      const { query, field, operator, journals_only, limit } = params;

      const pythonCmd = `python3 -c "
from library_tools.primo import search_primo
import asyncio
results = asyncio.run(search_primo(
  query='${query.replace(/'/g, "\\'")}',
  field='${field}',
  operator='${operator}',
  ${journals_only !== undefined ? `journals_only=${journals_only},` : ''}
  limit=${limit}
))
print(results)
"`;

      const results = await callPythonTool(pythonCmd);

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
      const { query, year_from, year_to, limit, fetch_holdings, holdings_limit, check_institutions } = params;

      const pythonCmd = `python3 -c "
from library_tools.worldcat import search_worldcat_books
import asyncio
results = asyncio.run(search_worldcat_books(
  query='${query.replace(/'/g, "\\'")}',
  ${year_from ? `year_from=${year_from},` : ''}
  ${year_to ? `year_to=${year_to},` : ''}
  limit=${limit},
  ${fetch_holdings ? `fetch_holdings=${fetch_holdings},` : ''}
  ${holdings_limit !== undefined ? `holdings_limit=${holdings_limit},` : ''}
  ${check_institutions ? `check_institutions=[${check_institutions.map(c => `'${c}'`).join(', ')}],` : ''}
))
print(results)
"`;

      const results = await callPythonTool(pythonCmd);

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
      const { isbn, title, author, year, doi, fetch_holdings, holdings_limit, check_institutions } = params;

      const pythonCmd = `python3 -c "
from library_tools.worldcat import lookup_worldcat_isbn
import asyncio
result = asyncio.run(lookup_worldcat_isbn(
  ${isbn ? `isbn='${isbn.replace(/'/g, "\\'")}',` : ''}
  ${title ? `title='${title.replace(/'/g, "\\'")}',` : ''}
  ${author ? `author='${author.replace(/'/g, "\\'")}',` : ''}
  ${year ? `year=${year},` : ''}
  ${doi ? `doi='${doi}',` : ''}
  ${fetch_holdings ? `fetch_holdings=${fetch_holdings},` : ''}
  ${holdings_limit !== undefined ? `holdings_limit=${holdings_limit},` : ''}
  ${check_institutions ? `check_institutions=[${check_institutions.map(c => `'${c}'`).join(', ')}],` : ''}
))
print(result)
"`;

      const result = await callPythonTool(pythonCmd);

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
