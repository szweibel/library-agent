import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Table2, RefreshCw } from 'lucide-react';

interface TableMetadata {
  sessionId: string;
  source: string;
  title?: string;
  rowCount: number;
  columnCount: number;
  columns: string[];
  createdAt: string;
}

interface TableBrowserProps {
  onLoadTable: (sessionId: string, source: string) => void;
}

export default function TableBrowser({ onLoadTable }: TableBrowserProps) {
  const [tables, setTables] = useState<TableMetadata[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  const fetchTables = async () => {
    setLoading(true);
    try {
      const response = await fetch('http://localhost:3001/api/tables');
      const data = await response.json();
      setTables(data.tables || []);
    } catch (error) {
      console.error('Failed to fetch tables:', error);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchTables();
    }
  }, [isOpen]);

  const handleLoadTable = async (sessionId: string, source: string) => {
    onLoadTable(sessionId, source);
    setIsOpen(false);
  };

  const formatDate = (isoString: string) => {
    const date = new Date(isoString);
    return date.toLocaleDateString() + ' ' + date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };

  return (
    <div className="relative">
      <Button
        variant="ghost"
        size="icon"
        onClick={() => setIsOpen(!isOpen)}
        aria-label="Browse tables"
        title="Browse saved tables"
      >
        <Table2 className="h-5 w-5" />
      </Button>

      {isOpen && (
        <>
          {/* Backdrop */}
          <div
            className="fixed inset-0 z-40"
            onClick={() => setIsOpen(false)}
          />

          {/* Dropdown menu */}
          <div className="absolute right-0 top-full mt-2 w-96 bg-background border border-border rounded-md shadow-lg z-50 max-h-[500px] overflow-hidden flex flex-col">
            <div className="p-3 border-b border-border flex items-center justify-between">
              <h3 className="font-semibold text-sm">Saved Tables</h3>
              <Button
                variant="ghost"
                size="icon"
                onClick={fetchTables}
                disabled={loading}
                className="h-7 w-7"
              >
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              </Button>
            </div>

            <div className="overflow-y-auto flex-1">
              {loading && tables.length === 0 ? (
                <div className="p-4 text-center text-muted-foreground text-sm">
                  Loading tables...
                </div>
              ) : tables.length === 0 ? (
                <div className="p-4 text-center text-muted-foreground text-sm">
                  No saved tables found
                </div>
              ) : (
                <div className="py-1">
                  {tables.map((table) => (
                    <button
                      key={table.sessionId}
                      onClick={() => handleLoadTable(table.sessionId, table.source)}
                      className="w-full px-4 py-3 text-left hover:bg-accent transition-colors border-b border-border last:border-b-0"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <div className="font-medium text-sm truncate">
                            {table.title || table.source}
                          </div>
                          <div className="text-xs text-muted-foreground mt-1">
                            {table.rowCount} rows × {table.columnCount} columns
                          </div>
                          <div className="text-xs text-muted-foreground mt-0.5">
                            {formatDate(table.createdAt)}
                          </div>
                        </div>
                        <Table2 className="h-4 w-4 text-muted-foreground flex-shrink-0 mt-0.5" />
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
