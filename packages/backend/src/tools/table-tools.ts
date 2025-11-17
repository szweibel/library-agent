import { tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { getTableStateManager } from '../state/table-state.js';
import { logger } from '../config/logger.js';

const tableManager = getTableStateManager();

/**
 * Tools for agent to manipulate research results tables
 * These allow the agent to work row-by-row through data
 */

export function createTableTools(initialSessionId: string) {
  // Mutable reference to the currently active table
  // Can be changed by create_table (auto-switch) or switch_table (manual)
  let activeTableId = initialSessionId;

  /**
   * Tool: create_table
   * Initialize a table with search results
   */
  const createTable = tool(
    'create_table',
    `Create a new results table to display search results.
Use this after getting search results from OpenAlex, WorldCat, etc.
The table will appear in the UI and you can then update it row-by-row.

The newly created table automatically becomes the active table for all subsequent operations.

IMPORTANT: Always set a task-based title that describes what you're doing, not just the data source.
GOOD: "Finding climate change books for undergraduates", "Checking faculty publications"
BAD: "OpenAlex", "WorldCat", "Results"`,
    z.object({
      columns: z.array(z.string()).describe('Column names for the table'),
      data: z.array(z.record(z.any())).describe('Initial row data'),
      source: z.string().optional().describe('Data source name (e.g., "OpenAlex", "WorldCat")'),
      title: z.string().optional().describe('Task-based title describing what you\'re doing (e.g., "Finding climate books", "Checking faculty publications")'),
    }).shape,
    async (params) => {
      const { columns, data, source, title } = params;

      logger.info({
        columns: columns.length,
        rowCount: data.length,
        source,
        title,
      }, '[TABLE TOOL] create_table called');

      // Create table with auto-generated ID
      const table = tableManager.createTable(columns, data, source, title);

      logger.info({
        sessionId: table.sessionId,
        rowCount: table.rows.length,
        columnCount: table.columns.length,
      }, '[TABLE TOOL] Table created with ID');

      // Auto-switch to newly created table
      activeTableId = table.sessionId;

      // Persist to global state so it survives across requests
      tableManager.setLastActiveTableId(table.sessionId);

      // Add workflow reminder
      let reminder = `Table "${table.sessionId}" created with ${table.rows.length} rows and ${table.columns.length} columns.`;
      reminder += '\nThis table is now the active table for all operations.';
      reminder += '\n\nWORKFLOW TIP: Process rows iteratively to enrich the table:';
      reminder += '\n1. set_row_status(rowIndex, "Checking...") - mark row as in progress';
      reminder += '\n2. Look up missing data (search_primo, lookup_isbn, WebFetch, etc.)';
      reminder += '\n3. update_cell(rowIndex, column, value) - add the data';
      reminder += '\n4. set_row_status(rowIndex, "✓") - mark complete';
      reminder += '\n\nFor efficiency, consider batch_update_cells() and batch_set_status() when updating many cells.';
      reminder += '\n\nThe user will see the table update in real-time.';

      const tableEvent = {
        type: 'table_created',
        sessionId: table.sessionId,
        rows: table.rows,
        source: source || 'agent',
        title: title || source || 'Results',
      };

      logger.info({
        event: tableEvent,
      }, '[TABLE TOOL] create_table returning table_created event');

      return {
        content: [
          {
            type: 'text' as const,
            text: reminder,
          },
          {
            type: 'text' as const,
            text: JSON.stringify(tableEvent),
          }
        ],
      };
    }
  );

  /**
   * Tool: update_cell
   * Update a specific cell in the table
   */
  const updateCell = tool(
    'update_cell',
    `Update a specific cell in the active table.
Use this to enrich data row-by-row (e.g., add holdings status, ISBN, etc.).
The UI will update in real-time as you modify cells.`,
    z.object({
      rowIndex: z.number().describe('Row index (0-based)'),
      column: z.string().describe('Column name'),
      value: z.any().describe('New value for the cell'),
    }).shape,
    async (params) => {
      const { rowIndex, column, value } = params;

      logger.info({
        activeTableId,
        rowIndex,
        column,
        value: typeof value === 'string' ? value.substring(0, 50) : value,
      }, '[TABLE TOOL] update_cell called');

      const table = tableManager.getTable(activeTableId);
      if (!table) {
        return {
          content: [{
            type: 'text' as const,
            text: `Error: No active table. Use create_table first or switch_table to select a table.`,
          }],
        };
      }

      if (rowIndex < 0 || rowIndex >= table.rows.length) {
        return {
          content: [{
            type: 'text' as const,
            text: `Error: Invalid row index ${rowIndex}. Table has ${table.rows.length} rows (valid range: 0-${table.rows.length - 1})`,
          }],
        };
      }

      const success = tableManager.updateCell(activeTableId, rowIndex, column, value);

      if (!success) {
        logger.error({
          activeTableId,
          rowIndex,
          column,
        }, '[TABLE TOOL] update_cell FAILED');
        return {
          content: [{
            type: 'text' as const,
            text: `Error: Could not update cell at row ${rowIndex}, column "${column}"`,
          }],
        };
      }

      const event = {
        type: 'table_update',
        sessionId: activeTableId,
        rowIndex,
        column,
        value,
      };

      logger.info({
        event,
      }, '[TABLE TOOL] update_cell returning table_update event');

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify(event),
        }],
      };
    }
  );

  /**
   * Tool: add_column
   * Add a new column to the table
   */
  const addColumn = tool(
    'add_column',
    `Add a new column to the table.
Use this when you want to add computed data (e.g., "Holdings Status", "OA Available").
All existing rows will get the default value.`,
    z.object({
      columnName: z.string().describe('Name for the new column'),
      defaultValue: z.any().optional().describe('Default value for existing rows'),
    }).shape,
    async (params) => {
      const { columnName, defaultValue } = params;

      const table = tableManager.getTable(activeTableId);
      if (!table) {
        return {
          content: [{
            type: 'text' as const,
            text: `Error: No active table. Use create_table first or switch_table to select a table.`,
          }],
        };
      }

      if (table.columns.includes(columnName)) {
        return {
          content: [{
            type: 'text' as const,
            text: `Error: Column "${columnName}" already exists. Existing columns: ${table.columns.join(', ')}`,
          }],
        };
      }

      const success = tableManager.addColumn(activeTableId, columnName, defaultValue ?? null);

      if (!success) {
        return {
          content: [{
            type: 'text' as const,
            text: `Error: Could not add column "${columnName}"`,
          }],
        };
      }

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            type: 'column_added',
            sessionId: activeTableId,
            columnName,
            defaultValue,
          }),
        }],
      };
    }
  );

  /**
   * Tool: set_row_status
   * Set status indicator for a row
   */
  const setRowStatus = tool(
    'set_row_status',
    `Set a status indicator for a specific row.
Use this to show progress as you process each row (e.g., "Checking...", "✓ Complete", "⚠ Error").
This helps users track which rows you're working on.`,
    z.object({
      rowIndex: z.number().describe('Row index (0-based)'),
      status: z.string().describe('Status text (e.g., "Checking holdings...", "✓", "Error")'),
    }).shape,
    async (params) => {
      const { rowIndex, status } = params;

      const table = tableManager.getTable(activeTableId);
      if (!table) {
        return {
          content: [{
            type: 'text' as const,
            text: `Error: No active table. Use create_table first or switch_table to select a table.`,
          }],
        };
      }

      if (rowIndex < 0 || rowIndex >= table.rows.length) {
        return {
          content: [{
            type: 'text' as const,
            text: `Error: Invalid row index ${rowIndex}. Table has ${table.rows.length} rows (valid range: 0-${table.rows.length - 1})`,
          }],
        };
      }

      const success = tableManager.setRowStatus(activeTableId, rowIndex, status);

      if (!success) {
        return {
          content: [{
            type: 'text' as const,
            text: `Error: Could not set status for row ${rowIndex}`,
          }],
        };
      }

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            type: 'row_status',
            sessionId: activeTableId,
            rowIndex,
            status,
          }),
        }],
      };
    }
  );

  /**
   * Tool: get_table_data
   * Get current table state
   */
  const getTableData = tool(
    'get_table_data',
    `Get the current state of the table.
Use this to read data you've already collected before making decisions.
For example, check which rows still need ISBN lookup.`,
    z.object({}).shape,
    async () => {
      const table = tableManager.getTable(activeTableId);

      if (!table) {
        return {
          content: [{
            type: 'text' as const,
            text: `No active table.

TIP: If you have search results to display, use create_table() to initialize a table with the data.`,
          }],
        };
      }

      // Analyze table state
      const emptyColumns: Map<string, number> = new Map();
      const statusCounts: Map<string, number> = new Map();

      table.rows.forEach((row, idx) => {
        table.columns.forEach(col => {
          if (row[col] === null || row[col] === undefined || row[col] === '') {
            emptyColumns.set(col, (emptyColumns.get(col) || 0) + 1);
          }
        });

        const status = row['_status'];
        if (status) {
          statusCounts.set(status, (statusCounts.get(status) || 0) + 1);
        }
      });

      let summary = `Table has ${table.rows.length} rows and ${table.columns.length} columns.\n\nColumns: ${table.columns.join(', ')}`;

      // Add empty cell info
      if (emptyColumns.size > 0) {
        summary += '\n\nEmpty/missing data:';
        emptyColumns.forEach((count, col) => {
          summary += `\n- ${count} rows missing "${col}"`;
        });
      }

      // Add status summary
      if (statusCounts.size > 0) {
        summary += '\n\nRow status summary:';
        statusCounts.forEach((count, status) => {
          summary += `\n- ${count} rows: "${status}"`;
        });
      }

      // Add sample
      summary += `\n\nFirst row sample:\n${JSON.stringify(table.rows[0] || {}, null, 2)}`;

      // Add contextual tips
      const hasEmpty = emptyColumns.size > 0;
      const hasPending = statusCounts.has('pending') || statusCounts.has('in_progress');

      if (hasEmpty || hasPending) {
        summary += '\n\nTIPS:';
        if (hasEmpty) {
          summary += '\n- Use update_cell() or batch_update_cells() to fill missing data';
        }
        if (hasPending) {
          summary += '\n- Use set_row_status() or batch_set_status() to update row progress';
        }
      }

      return {
        content: [{
          type: 'text' as const,
          text: summary,
        }],
      };
    }
  );

  /**
   * Tool: batch_update_cells
   * Update multiple cells at once
   */
  const batchUpdateCells = tool(
    'batch_update_cells',
    `Update multiple table cells in a single operation.
Much more efficient than calling update_cell() many times.
Use this when you need to update multiple rows with data you've collected.`,
    z.object({
      updates: z.array(z.object({
        rowIndex: z.number(),
        column: z.string(),
        value: z.any(),
      })).describe('Array of cell updates'),
    }).shape,
    async (params) => {
      const { updates } = params;

      logger.info({
        activeTableId,
        updateCount: updates.length,
      }, '[TABLE TOOL] batch_update_cells called');

      const result = tableManager.batchUpdateCells(activeTableId, updates);

      if (!result.success) {
        return {
          content: [{
            type: 'text' as const,
            text: `Error: No table exists for session ${activeTableId}. Use create_table first.`,
          }],
        };
      }

      const successCount = updates.length - result.failedUpdates.length;
      const successfulUpdates = updates.filter((_, idx) => !result.failedUpdates.includes(idx));

      let message = `Updated ${successCount} cells`;
      if (result.failedUpdates.length > 0) {
        message += ` (${result.failedUpdates.length} failed due to invalid row indices)`;
      }

      const event = {
        type: 'batch_table_update',
        sessionId: activeTableId,
        updates: successfulUpdates,
        updatedCount: successCount,
        failedCount: result.failedUpdates.length,
      };

      logger.info({
        event,
        successCount,
        failedCount: result.failedUpdates.length,
      }, '[TABLE TOOL] batch_update_cells returning batch_table_update event');

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify(event),
        }],
      };
    }
  );

  /**
   * Tool: batch_set_status
   * Set status for multiple rows at once
   */
  const batchSetStatus = tool(
    'batch_set_status',
    `Set status indicators for multiple rows in a single operation.
More efficient than calling set_row_status() many times.
Use this after processing multiple rows to update their statuses all at once.`,
    z.object({
      updates: z.array(z.object({
        rowIndex: z.number(),
        status: z.string(),
      })).describe('Array of status updates'),
    }).shape,
    async (params) => {
      const { updates } = params;

      const result = tableManager.batchSetStatus(activeTableId, updates);

      if (!result.success) {
        return {
          content: [{
            type: 'text' as const,
            text: `Error: No table exists for session ${activeTableId}. Use create_table first.`,
          }],
        };
      }

      const successCount = updates.length - result.failedUpdates.length;
      const successfulUpdates = updates.filter((_, idx) => !result.failedUpdates.includes(idx));

      let message = `Updated status for ${successCount} rows`;
      if (result.failedUpdates.length > 0) {
        message += ` (${result.failedUpdates.length} failed)`;
      }

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            type: 'batch_status_update',
            sessionId: activeTableId,
            updates: successfulUpdates,
            updatedCount: successCount,
            failedCount: result.failedUpdates.length,
          }),
        }],
      };
    }
  );

  /**
   * Tool: add_rows
   * Append new rows to existing table
   */
  const addRows = tool(
    'add_rows',
    `Add new rows to the existing table.
Use this when you discover additional items after creating the table.
No need to recreate the entire table - just append the new data.`,
    z.object({
      rows: z.array(z.record(z.any())).describe('New rows to add to the table'),
    }).shape,
    async (params) => {
      const { rows } = params;

      const success = tableManager.addRows(activeTableId, rows);

      if (!success) {
        return {
          content: [{
            type: 'text' as const,
            text: `Error: No active table. Use create_table to create a table first or switch_table to select a table.`,
          }],
        };
      }

      const table = tableManager.getTable(activeTableId);
      const startIndex = (table?.rows.length || 0) - rows.length;

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            type: 'rows_added',
            sessionId: activeTableId,
            rows,
            startIndex,
            addedCount: rows.length,
          }),
        }],
      };
    }
  );

  /**
   * Tool: remove_rows
   * Remove rows from the table by index
   */
  const removeRows = tool(
    'remove_rows',
    `Remove rows from the table by their row indices.
Use this to filter out unwanted items without recreating the entire table.
NEVER recreate a table just to remove rows - use this tool instead to preserve session continuity.`,
    z.object({
      rowIndices: z.array(z.number()).describe('Indices of rows to remove (0-based). E.g., [0, 3, 5] removes rows at positions 0, 3, and 5.'),
    }).shape,
    async (params) => {
      const { rowIndices } = params;

      const result = tableManager.removeRows(activeTableId, rowIndices);

      if (!result.success) {
        return {
          content: [{
            type: 'text' as const,
            text: `Error: Could not remove rows. Either no active table exists, or some indices are out of bounds. Use get_table_data() to see current table state.`,
          }],
        };
      }

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            type: 'rows_removed',
            sessionId: activeTableId,
            removedIndices: rowIndices,
            removedCount: result.removedCount,
            remainingCount: result.remainingCount,
          }),
        }],
      };
    }
  );

  /**
   * Tool: update_table_title
   * Update the title/description of the current table
   */
  const updateTableTitle = tool(
    'update_table_title',
    `Update the title of the current table to reflect the task being performed.
Use this when the focus of your work changes (e.g., from "Finding books" to "Checking holdings").
The title should be task-focused (what you're doing), not just the data source.

Examples:
- "Finding climate change books for undergraduate courses"
- "Checking faculty publications from Biology department"
- "Evaluating open access availability for course readings"

When to update:
- Task evolution (finding → checking → evaluating)
- User refines focus (all books → undergraduate books)
- Major changes to the dataset purpose`,
    z.object({
      title: z.string().describe('New task-based title for the table'),
    }).shape,
    async (params) => {
      const { title } = params;

      const success = tableManager.updateTableMetadata(activeTableId, { title });

      if (!success) {
        return {
          content: [{
            type: 'text' as const,
            text: `Error: No table exists for session ${activeTableId}. Use create_table first.`,
          }],
        };
      }

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            type: 'table_title_updated',
            sessionId: activeTableId,
            title,
          }),
        }],
      };
    }
  );

  /**
   * Tool: switch_table
   * Switch to a different table to make it active
   */
  const switchTable = tool(
    'switch_table',
    `Switch to a different table to make it the active table for all subsequent operations.
Use this when you need to work on a table other than the current one.
Use list_workspace_tables to see available tables and their IDs.`,
    z.object({
      tableId: z.string().describe('Table ID to switch to (e.g., "climate-books-1", "faculty-pubs-2")'),
    }).shape,
    async (params) => {
      const { tableId } = params;

      // Validate table exists
      const table = tableManager.getTable(tableId);
      if (!table) {
        return {
          content: [{
            type: 'text' as const,
            text: `Error: Table "${tableId}" not found. Use list_workspace_tables to see available tables.`,
          }],
        };
      }

      // Switch active table
      const previousTableId = activeTableId;
      activeTableId = tableId;

      // Persist to global state so it survives across requests
      tableManager.setLastActiveTableId(tableId);

      const tableTitle = table.metadata.title || table.metadata.source || tableId;
      return {
        content: [{
          type: 'text' as const,
          text: `Switched from "${previousTableId}" to "${tableId}" (${tableTitle}).\nAll table operations will now target "${tableId}".`,
        }],
      };
    }
  );

  /**
   * Tool: get_active_table
   * Get information about the currently active table
   */
  const getActiveTable = tool(
    'get_active_table',
    `Get information about the currently active table.
Use this to check which table you're currently working on.`,
    z.object({}).shape,
    async () => {
      const table = tableManager.getTable(activeTableId);
      if (!table) {
        return {
          content: [{
            type: 'text' as const,
            text: `No active table. Use create_table to create one or switch_table to select an existing table.`,
          }],
        };
      }

      const title = table.metadata.title || table.metadata.source || 'Untitled';
      let summary = `Active table: "${activeTableId}" - ${title}\n`;
      summary += `Rows: ${table.rows.length} | Columns: ${table.columns.length}\n`;
      summary += `Columns: ${table.columns.join(', ')}`;

      return {
        content: [{
          type: 'text' as const,
          text: summary,
        }],
      };
    }
  );

  /**
   * Tool: list_workspace_tables
   * List all available tables across all sessions
   */
  const listWorkspaceTables = tool(
    'list_workspace_tables',
    `List all available tables in your workspace.
The active table is marked with (active).
Use switch_table(tableId) to switch to a different table.`,
    z.object({}).shape,
    async () => {
      const tables = tableManager.getAllTables();

      if (tables.length === 0) {
        return {
          content: [{
            type: 'text' as const,
            text: 'No tables found in workspace.',
          }],
        };
      }

      let summary = `Found ${tables.length} table(s) in workspace:\n\n`;

      tables.forEach((table, i) => {
        const isActive = table.sessionId === activeTableId;
        const activeMarker = isActive ? ' (active)' : '';
        const title = table.metadata.title || table.metadata.source || 'Untitled';

        summary += `${i + 1}. "${table.sessionId}"${activeMarker}\n`;
        summary += `   Title: ${title}\n`;
        summary += `   - ${table.rows.length} rows × ${table.columns.length} columns\n`;
        summary += `   - Columns: ${table.columns.join(', ')}\n`;
        summary += `   - Created: ${new Date(table.metadata.createdAt).toLocaleString()}\n\n`;
      });

      summary += 'Use switch_table(tableId) to switch to a different table.';

      return {
        content: [{
          type: 'text' as const,
          text: summary,
        }],
      };
    }
  );

  /**
   * Tool: get_table
   * Retrieve a specific table by sessionId
   */
  const getTableBySessionId = tool(
    'get_table',
    `Get the full contents of a specific table by its sessionId.
Use this to access tables other than the one currently being viewed.
Get sessionIds from list_workspace_tables().`,
    z.object({
      targetSessionId: z.string().describe('SessionId of the table to retrieve'),
    }).shape,
    async (params) => {
      const { targetSessionId } = params;

      const table = tableManager.getTable(targetSessionId);

      if (!table) {
        return {
          content: [{
            type: 'text' as const,
            text: `Error: No table found with sessionId "${targetSessionId}". Use list_workspace_tables() to see available tables.`,
          }],
        };
      }

      let summary = `Table: ${table.metadata.source || 'unknown'} (${targetSessionId})\n`;
      summary += `Rows: ${table.rows.length} | Columns: ${table.columns.length}\n`;
      summary += `Columns: ${table.columns.join(', ')}\n\n`;

      // Add sample rows
      const sampleSize = Math.min(3, table.rows.length);
      summary += `First ${sampleSize} row(s):\n`;
      for (let i = 0; i < sampleSize; i++) {
        summary += `\nRow ${i}:\n${JSON.stringify(table.rows[i], null, 2)}\n`;
      }

      if (table.rows.length > sampleSize) {
        summary += `\n... and ${table.rows.length - sampleSize} more rows.`;
      }

      summary += '\n\nNote: You can only modify the table that the user is currently viewing.';
      summary += '\nTo work with this table, ask the user to open it first.';

      return {
        content: [{
          type: 'text' as const,
          text: summary,
        }],
      };
    }
  );

  return [
    createTable,
    updateCell,
    addColumn,
    setRowStatus,
    getTableData,
    batchUpdateCells,
    batchSetStatus,
    addRows,
    removeRows,
    updateTableTitle,
    switchTable,
    getActiveTable,
    listWorkspaceTables,
    getTableBySessionId,
  ];
}
