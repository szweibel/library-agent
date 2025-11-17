/**
 * Table state management for library agent
 * Maintains research results tables per session
 */

export interface TableState {
  sessionId: string;
  columns: string[];
  rows: Record<string, any>[];
  metadata: {
    source?: string;
    title?: string;
    createdAt: string;
    lastUpdated: string;
  };
}

class TableStateManager {
  private tables: Map<string, TableState> = new Map();
  private tableCounter = 1;
  private lastActiveTableId: string = 'table-0';

  /**
   * Generate a human-readable table ID from title
   * @param title - Optional table title to convert to slug
   * @returns Table ID like "climate-books-1" or "table-1"
   */
  private generateTableId(title?: string): string {
    if (title) {
      const slug = title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .substring(0, 30);
      return `${slug}-${this.tableCounter++}`;
    }
    return `table-${this.tableCounter++}`;
  }

  /**
   * Create a new table with auto-generated ID
   */
  createTable(columns: string[], initialData: any[], source?: string, title?: string): TableState {
    const sessionId = this.generateTableId(title);

    const table: TableState = {
      sessionId,
      columns,
      rows: initialData,
      metadata: {
        source,
        title,
        createdAt: new Date().toISOString(),
        lastUpdated: new Date().toISOString(),
      },
    };

    this.tables.set(sessionId, table);
    return table;
  }

  /**
   * Get table state for a session
   */
  getTable(sessionId: string): TableState | undefined {
    return this.tables.get(sessionId);
  }

  /**
   * Update a specific cell in the table
   */
  updateCell(sessionId: string, rowIndex: number, column: string, value: any): boolean {
    const table = this.tables.get(sessionId);
    if (!table) return false;

    if (rowIndex < 0 || rowIndex >= table.rows.length) {
      return false;
    }

    // Add column if it doesn't exist
    if (!table.columns.includes(column)) {
      table.columns.push(column);
    }

    table.rows[rowIndex][column] = value;
    table.metadata.lastUpdated = new Date().toISOString();

    return true;
  }

  /**
   * Add a new column to the table
   */
  addColumn(sessionId: string, columnName: string, defaultValue: any = null): boolean {
    const table = this.tables.get(sessionId);
    if (!table) return false;

    // Don't add if already exists
    if (table.columns.includes(columnName)) {
      return false;
    }

    table.columns.push(columnName);

    // Set default value for all existing rows
    table.rows.forEach(row => {
      row[columnName] = defaultValue;
    });

    table.metadata.lastUpdated = new Date().toISOString();
    return true;
  }

  /**
   * Set status for a specific row (helper for update_cell)
   */
  setRowStatus(sessionId: string, rowIndex: number, status: string): boolean {
    return this.updateCell(sessionId, rowIndex, '_status', status);
  }

  /**
   * Get specific row data
   */
  getRow(sessionId: string, rowIndex: number): Record<string, any> | undefined {
    const table = this.tables.get(sessionId);
    if (!table || rowIndex < 0 || rowIndex >= table.rows.length) {
      return undefined;
    }
    return table.rows[rowIndex];
  }

  /**
   * Batch update multiple cells at once
   */
  batchUpdateCells(sessionId: string, updates: { rowIndex: number; column: string; value: any }[]): { success: boolean; failedUpdates: number[] } {
    const table = this.tables.get(sessionId);
    if (!table) return { success: false, failedUpdates: [] };

    const failedUpdates: number[] = [];

    updates.forEach((update, idx) => {
      const { rowIndex, column, value } = update;

      if (rowIndex < 0 || rowIndex >= table.rows.length) {
        failedUpdates.push(idx);
        return;
      }

      // Add column if it doesn't exist
      if (!table.columns.includes(column)) {
        table.columns.push(column);
      }

      table.rows[rowIndex][column] = value;
    });

    table.metadata.lastUpdated = new Date().toISOString();
    return { success: true, failedUpdates };
  }

  /**
   * Batch set status for multiple rows
   */
  batchSetStatus(sessionId: string, updates: { rowIndex: number; status: string }[]): { success: boolean; failedUpdates: number[] } {
    return this.batchUpdateCells(
      sessionId,
      updates.map(u => ({ rowIndex: u.rowIndex, column: '_status', value: u.status }))
    );
  }

  /**
   * Add new rows to existing table
   */
  addRows(sessionId: string, newRows: Record<string, any>[]): boolean {
    const table = this.tables.get(sessionId);
    if (!table) return false;

    table.rows.push(...newRows);
    table.metadata.lastUpdated = new Date().toISOString();
    return true;
  }

  /**
   * Remove rows from existing table by indices
   */
  removeRows(sessionId: string, rowIndices: number[]): { success: boolean; removedCount: number; remainingCount: number } {
    const table = this.tables.get(sessionId);
    if (!table) return { success: false, removedCount: 0, remainingCount: 0 };

    // Sort indices in descending order to avoid index shifting issues
    const sortedIndices = [...rowIndices].sort((a, b) => b - a);

    // Validate all indices are within bounds
    const invalidIndices = sortedIndices.filter(idx => idx < 0 || idx >= table.rows.length);
    if (invalidIndices.length > 0) {
      return { success: false, removedCount: 0, remainingCount: table.rows.length };
    }

    // Remove rows from highest index to lowest
    sortedIndices.forEach(idx => {
      table.rows.splice(idx, 1);
    });

    table.metadata.lastUpdated = new Date().toISOString();
    return {
      success: true,
      removedCount: rowIndices.length,
      remainingCount: table.rows.length
    };
  }

  /**
   * Update table metadata (title, source, etc.)
   */
  updateTableMetadata(sessionId: string, updates: { title?: string; source?: string }): boolean {
    const table = this.tables.get(sessionId);
    if (!table) return false;

    if (updates.title !== undefined) {
      table.metadata.title = updates.title;
    }
    if (updates.source !== undefined) {
      table.metadata.source = updates.source;
    }

    table.metadata.lastUpdated = new Date().toISOString();
    return true;
  }

  /**
   * Clear table for a session
   */
  clearTable(sessionId: string): boolean {
    return this.tables.delete(sessionId);
  }

  /**
   * Get all session IDs
   */
  getSessions(): string[] {
    return Array.from(this.tables.keys());
  }

  /**
   * Get all tables
   */
  getAllTables(): TableState[] {
    return Array.from(this.tables.values());
  }

  /**
   * Get the last active table ID
   */
  getLastActiveTableId(): string {
    return this.lastActiveTableId;
  }

  /**
   * Set the last active table ID
   */
  setLastActiveTableId(tableId: string): void {
    this.lastActiveTableId = tableId;
  }
}

// Singleton instance
let instance: TableStateManager | null = null;

export function getTableStateManager(): TableStateManager {
  if (!instance) {
    instance = new TableStateManager();
  }
  return instance;
}
