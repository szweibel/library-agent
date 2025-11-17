import { tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { getTableStateManager } from '../state/table-state.js';
import { logger } from '../config/logger.js';

const tableManager = getTableStateManager();

/**
 * Tools for agent to manipulate research results tables
 * These allow the agent to work row-by-row through data
 */

export function createTableTools(sessionId: string) {
  /**
   * Tool: create_table
   * Initialize a table with search results
   */
  const createTable = tool(
    'create_table',
    `Create a new results table to display search results.
Use this after getting search results from OpenAlex, WorldCat, etc.
The table will appear in the UI and you can then update it row-by-row.`,
    z.object({
      columns: z.array(z.string()).describe('Column names for the table'),
      data: z.array(z.record(z.any())).describe('Initial row data'),
      source: z.string().optional().describe('Data source name (e.g., "OpenAlex", "WorldCat")'),
    }).shape,
    async (params) => {
      const { columns, data, source } = params;

      const table = tableManager.createTable(sessionId, columns, data, source);

      // Add workflow reminder
      let reminder = `Table created with ${table.rows.length} rows and ${table.columns.length} columns.`;
      reminder += '\n\nWORKFLOW TIP: Process rows iteratively to enrich the table:';
      reminder += '\n1. set_row_status(rowIndex, "Checking...") - mark row as in progress';
      reminder += '\n2. Look up missing data (search_primo, lookup_isbn, WebFetch, etc.)';
      reminder += '\n3. update_cell(rowIndex, column, value) - add the data';
      reminder += '\n4. set_row_status(rowIndex, "✓") - mark complete';
      reminder += '\n\nFor efficiency, consider batch_update_cells() and batch_set_status() when updating many cells.';
      reminder += '\n\nThe user will see the table update in real-time.';

      return {
        content: [
          {
            type: 'text' as const,
            text: reminder,
          },
          {
            type: 'text' as const,
            text: JSON.stringify({
              type: 'table_created',
              sessionId,
              rows: table.rows,
              source: source || 'agent',
            }),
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
    `Update a specific cell in the results table.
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
        sessionId,
        rowIndex,
        column,
        value: typeof value === 'string' ? value.substring(0, 50) : value,
      }, '[TABLE TOOL] update_cell called');

      const table = tableManager.getTable(sessionId);
      if (!table) {
        return {
          content: [{
            type: 'text' as const,
            text: `Error: No table exists for session ${sessionId}. Use create_table first.`,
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

      const success = tableManager.updateCell(sessionId, rowIndex, column, value);

      if (!success) {
        logger.error({
          sessionId,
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
        sessionId,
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

      const table = tableManager.getTable(sessionId);
      if (!table) {
        return {
          content: [{
            type: 'text' as const,
            text: `Error: No table exists for session ${sessionId}. Use create_table first.`,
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

      const success = tableManager.addColumn(sessionId, columnName, defaultValue ?? null);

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
            sessionId,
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

      const table = tableManager.getTable(sessionId);
      if (!table) {
        return {
          content: [{
            type: 'text' as const,
            text: `Error: No table exists for session ${sessionId}. Use create_table first.`,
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

      const success = tableManager.setRowStatus(sessionId, rowIndex, status);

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
            sessionId,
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
      const table = tableManager.getTable(sessionId);

      if (!table) {
        return {
          content: [{
            type: 'text' as const,
            text: `No table exists for session ${sessionId}.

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
        sessionId,
        updateCount: updates.length,
      }, '[TABLE TOOL] batch_update_cells called');

      const result = tableManager.batchUpdateCells(sessionId, updates);

      if (!result.success) {
        return {
          content: [{
            type: 'text' as const,
            text: `Error: No table exists for session ${sessionId}. Use create_table first.`,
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
        sessionId,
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

      const result = tableManager.batchSetStatus(sessionId, updates);

      if (!result.success) {
        return {
          content: [{
            type: 'text' as const,
            text: `Error: No table exists for session ${sessionId}. Use create_table first.`,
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
            sessionId,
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

      const success = tableManager.addRows(sessionId, rows);

      if (!success) {
        return {
          content: [{
            type: 'text' as const,
            text: `Error: No table exists for session ${sessionId}. Use create_table to create a table first.`,
          }],
        };
      }

      const table = tableManager.getTable(sessionId);
      const startIndex = (table?.rows.length || 0) - rows.length;

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            type: 'rows_added',
            sessionId,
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

      const result = tableManager.removeRows(sessionId, rowIndices);

      if (!result.success) {
        return {
          content: [{
            type: 'text' as const,
            text: `Error: Could not remove rows. Either no table exists for session ${sessionId}, or some indices are out of bounds. Use get_table_data() to see current table state.`,
          }],
        };
      }

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            type: 'rows_removed',
            sessionId,
            removedIndices: rowIndices,
            removedCount: result.removedCount,
            remainingCount: result.remainingCount,
          }),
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
Use this to discover what tables exist beyond the one you're currently viewing.
Each table has a unique sessionId that you can use with get_table() to access it.`,
    z.object({}).shape,
    async () => {
      const sessions = tableManager.getSessions();

      if (sessions.length === 0) {
        return {
          content: [{
            type: 'text' as const,
            text: 'No tables found in workspace.',
          }],
        };
      }

      const tablesList = sessions.map(sid => {
        const table = tableManager.getTable(sid);
        if (!table) return null;

        return {
          sessionId: sid,
          source: table.metadata.source || 'unknown',
          rowCount: table.rows.length,
          columnCount: table.columns.length,
          columns: table.columns,
          createdAt: table.metadata.createdAt,
        };
      }).filter(Boolean);

      let summary = `Found ${tablesList.length} table(s) in workspace:\n\n`;

      tablesList.forEach((t: any, i: number) => {
        summary += `${i + 1}. ${t.source} (Session: ${t.sessionId})\n`;
        summary += `   - ${t.rowCount} rows × ${t.columnCount} columns\n`;
        summary += `   - Columns: ${t.columns.join(', ')}\n`;
        summary += `   - Created: ${new Date(t.createdAt).toLocaleString()}\n\n`;
      });

      summary += 'Use get_table(sessionId) to access any table listed above.';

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
    listWorkspaceTables,
    getTableBySessionId,
  ];
}
