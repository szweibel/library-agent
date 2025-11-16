import { useState } from 'react';

export interface ToolExecution {
  id: string;
  name: string;
  input: Record<string, any>;
  status: 'running' | 'success' | 'error';
  output?: string;
}

interface ToolExecutionCardProps {
  tool: ToolExecution;
}

// Map tool names to icons and display names
const TOOL_INFO: Record<string, { icon: string; label: string }> = {
  search_openalex: { icon: '🔍', label: 'Search OpenAlex' },
  search_primo: { icon: '📚', label: 'Search Primo' },
  search_worldcat: { icon: '🌐', label: 'Search WorldCat' },
  lookup_isbn: { icon: '🔢', label: 'Lookup ISBN' },
  create_table: { icon: '📊', label: 'Create Table' },
  update_cell: { icon: '✏️', label: 'Update Cell' },
  add_column: { icon: '➕', label: 'Add Column' },
  set_row_status: { icon: '✅', label: 'Set Row Status' },
  get_table_data: { icon: '📋', label: 'Get Table Data' },
};

function getToolInfo(name: string) {
  return TOOL_INFO[name] || { icon: '🔧', label: name };
}

function formatInput(input: Record<string, any>): string {
  const entries = Object.entries(input);
  if (entries.length === 0) return '';

  // Show key parameters in compact form
  const params = entries.slice(0, 3).map(([key, value]) => {
    const strValue = typeof value === 'string' ? value : JSON.stringify(value);
    return `${key}: ${strValue.length > 40 ? strValue.substring(0, 40) + '...' : strValue}`;
  });

  return params.join(', ');
}

export function ToolExecutionCard({ tool }: ToolExecutionCardProps) {
  const [isExpanded, setIsExpanded] = useState(false);
  const toolInfo = getToolInfo(tool.name);

  const statusClass =
    tool.status === 'success'
      ? 'border-l-green-500 bg-green-50 dark:bg-green-950/20'
      : tool.status === 'error'
      ? 'border-l-red-500 bg-red-50 dark:bg-red-950/20'
      : 'border-l-blue-500 bg-blue-50 dark:bg-blue-950/20';

  const statusIcon =
    tool.status === 'success'
      ? '✓'
      : tool.status === 'error'
      ? '✗'
      : '⋯';

  const statusLabel =
    tool.status === 'success'
      ? 'Completed'
      : tool.status === 'error'
      ? 'Error'
      : 'Running';

  return (
    <div
      className={`border-l-4 border border-gray-200 dark:border-gray-700 rounded-sm p-3 mb-2 transition-all ${statusClass} ${
        tool.status === 'running' ? 'animate-pulse' : ''
      }`}
    >
      {/* Header */}
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-1">
            <span className="text-lg">{toolInfo.icon}</span>
            <span className="font-medium text-sm text-gray-900 dark:text-gray-100">
              {toolInfo.label}
            </span>
            <span
              className={`text-xs px-2 py-0.5 rounded-full ${
                tool.status === 'success'
                  ? 'bg-green-100 dark:bg-green-900 text-green-800 dark:text-green-200'
                  : tool.status === 'error'
                  ? 'bg-red-100 dark:bg-red-900 text-red-800 dark:text-red-200'
                  : 'bg-blue-100 dark:bg-blue-900 text-blue-800 dark:text-blue-200'
              }`}
            >
              {statusIcon} {statusLabel}
            </span>
          </div>
          <div className="text-xs text-gray-600 dark:text-gray-400 font-mono">
            {formatInput(tool.input)}
          </div>
        </div>
        {(tool.output || tool.status === 'error') && (
          <button
            onClick={() => setIsExpanded(!isExpanded)}
            className="ml-2 text-xs text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
          >
            {isExpanded ? '▼' : '▶'}
          </button>
        )}
      </div>

      {/* Expanded output */}
      {isExpanded && (tool.output || tool.status === 'error') && (
        <div className="mt-2 pt-2 border-t border-gray-300 dark:border-gray-600">
          <div className="text-xs font-mono text-gray-800 dark:text-gray-200 whitespace-pre-wrap bg-white dark:bg-gray-900 p-2 rounded max-h-60 overflow-auto">
            {tool.output || 'No output available'}
          </div>
        </div>
      )}
    </div>
  );
}
