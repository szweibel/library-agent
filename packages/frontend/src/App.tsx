import { useState, useCallback, useEffect } from 'react';
import { Chat } from './components/Chat';
import TabbedArtifactPanel, { ArtifactTab } from './components/TabbedArtifactPanel';
import TableBrowser from './components/TableBrowser';
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels';
import { Button } from './components/ui/button';
import { Table2 } from 'lucide-react';

interface SearchResult {
  [key: string]: any;
}

interface TableUpdate {
  rowIndex: number;
  column: string;
  value: any;
}

function App() {
  const [tabs, setTabs] = useState<ArtifactTab[]>([]);
  const [activeTabId, setActiveTabId] = useState<string | null>(null);
  const [tablePanelCollapsed, setTablePanelCollapsed] = useState(false);

  // Dark mode state with localStorage persistence
  const [darkMode, setDarkMode] = useState(() => {
    const saved = localStorage.getItem('darkMode');
    return saved ? JSON.parse(saved) : true; // Default to dark mode
  });

  useEffect(() => {
    localStorage.setItem('darkMode', JSON.stringify(darkMode));
    if (darkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [darkMode]);

  // Keyboard shortcut to toggle table panel (Ctrl/Cmd + \)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === '\\') {
        e.preventDefault();
        if (tabs.length > 0) {
          setTablePanelCollapsed(prev => !prev);
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [tabs.length]);

  const handleResults = useCallback((newResults: SearchResult[], sourceType: string, sessionId?: string, title?: string) => {
    if (newResults.length === 0) return;

    // Check if a tab with this sessionId already exists
    if (sessionId) {
      const existingTabIndex = tabs.findIndex(tab => tab.sessionId === sessionId);

      if (existingTabIndex !== -1) {
        // Tab already exists - update it and switch to it
        const existingTab = tabs[existingTabIndex];

        setTabs(prev => prev.map((tab, idx) =>
          idx === existingTabIndex
            ? {
                ...tab,
                label: title || tab.label,  // Update title if provided
                artifact: {
                  type: 'table',
                  content: newResults,
                  metadata: {
                    source: sourceType,
                    title: title || tab.artifact.metadata?.title
                  },
                },
                timestamp: Date.now(),
              }
            : tab
        ));

        setActiveTabId(existingTab.id);  // Switch to existing tab
        setTablePanelCollapsed(false);
        return;
      }
    }

    // Tab doesn't exist - create new one
    const newTab: ArtifactTab = {
      id: `tab-${Date.now()}-${Math.random().toString(36).substring(7)}`,
      label: title || sourceType || 'Results',
      artifact: {
        type: 'table',
        content: newResults,
        metadata: {
          source: sourceType,
          title: title
        },
      },
      timestamp: Date.now(),
      sessionId,  // Store sessionId for re-loading
    };

    setTabs(prev => [...prev, newTab]);
    setActiveTabId(newTab.id);
    setTablePanelCollapsed(false);
  }, [tabs]);

  const handleLoadTable = useCallback(async (sessionId: string, source: string) => {
    try {
      const response = await fetch(`http://localhost:3001/api/tables/${sessionId}`);
      if (!response.ok) {
        console.error('Failed to load table:', response.statusText);
        return;
      }

      const data = await response.json();
      handleResults(data.rows, data.source || source, sessionId, data.title);
    } catch (error) {
      console.error('Error loading table:', error);
    }
  }, [handleResults]);

  const handleTableUpdate = useCallback((update: TableUpdate) => {
    console.log('[App] handleTableUpdate called:', update, 'activeTabId:', activeTabId);

    setTabs(prevTabs => {
      console.log('[App] Current tabs:', prevTabs.length, 'activeTabId:', activeTabId);

      const result = prevTabs.map(tab => {
        // Only update the active tab
        if (tab.id !== activeTabId) {
          console.log('[App] Skipping tab', tab.id, '(not active)');
          return tab;
        }

        console.log('[App] Updating active tab', tab.id, 'row', update.rowIndex, 'column', update.column);

        const updatedContent = [...tab.artifact.content];
        if (updatedContent[update.rowIndex]) {
          console.log('[App] Before update:', updatedContent[update.rowIndex][update.column]);
          updatedContent[update.rowIndex] = {
            ...updatedContent[update.rowIndex],
            [update.column]: update.value,
          };
          console.log('[App] After update:', updatedContent[update.rowIndex][update.column]);
        } else {
          console.error('[App] Row index out of bounds:', update.rowIndex, 'table has', updatedContent.length, 'rows');
        }

        return {
          ...tab,
          artifact: {
            ...tab.artifact,
            content: updatedContent,
          },
        };
      });

      console.log('[App] State update complete');
      return result;
    });
  }, [activeTabId]);

  const handleTableTitleUpdate = useCallback((sessionId: string, title: string) => {
    console.log('[App] handleTableTitleUpdate called:', { sessionId, title });

    setTabs(prevTabs => {
      return prevTabs.map(tab => {
        // Find tab by sessionId
        if (tab.sessionId !== sessionId) {
          return tab;
        }

        console.log('[App] Updating title for tab', tab.id, 'from', tab.label, 'to', title);

        return {
          ...tab,
          label: title,
          artifact: {
            ...tab.artifact,
            metadata: {
              ...tab.artifact.metadata,
              title,
            },
          },
        };
      });
    });
  }, []);

  const handleTabChange = useCallback((tabId: string) => {
    setActiveTabId(tabId);
  }, []);

  const handleTabClose = useCallback((tabId: string) => {
    setTabs(prevTabs => {
      const newTabs = prevTabs.filter(t => t.id !== tabId);

      // If closing the active tab, switch to another tab
      if (tabId === activeTabId) {
        if (newTabs.length > 0) {
          // Switch to the last tab
          setActiveTabId(newTabs[newTabs.length - 1].id);
        } else {
          setActiveTabId(null);
        }
      }

      return newTabs;
    });
  }, [activeTabId]);

  return (
    <div className="h-screen flex flex-col bg-white dark:bg-gray-900">
      {/* Header */}
      <header className="bg-gray-900 dark:bg-gray-950 text-white py-4 px-6 border-b border-gray-700 dark:border-gray-800 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Library Agent</h1>
          <p className="text-sm text-gray-400">Collection Development Assistant</p>
        </div>
        <div className="flex items-center gap-2">
          <TableBrowser onLoadTable={handleLoadTable} />
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setDarkMode(!darkMode)}
            aria-label="Toggle dark mode"
          >
            {darkMode ? (
              <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
                <path fillRule="evenodd" d="M10 2a1 1 0 011 1v1a1 1 0 11-2 0V3a1 1 0 011-1zm4 8a4 4 0 11-8 0 4 4 0 018 0zm-.464 4.95l.707.707a1 1 0 001.414-1.414l-.707-.707a1 1 0 00-1.414 1.414zm2.12-10.607a1 1 0 010 1.414l-.706.707a1 1 0 11-1.414-1.414l.707-.707a1 1 0 011.414 0zM17 11a1 1 0 100-2h-1a1 1 0 100 2h1zm-7 4a1 1 0 011 1v1a1 1 0 11-2 0v-1a1 1 0 011-1zM5.05 6.464A1 1 0 106.465 5.05l-.708-.707a1 1 0 00-1.414 1.414l.707.707zm1.414 8.486l-.707.707a1 1 0 01-1.414-1.414l.707-.707a1 1 0 011.414 1.414zM4 11a1 1 0 100-2H3a1 1 0 000 2h1z" clipRule="evenodd" />
              </svg>
            ) : (
              <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 20 20">
                <path d="M17.293 13.293A8 8 0 016.707 2.707a8.001 8.001 0 1010.586 10.586z" />
              </svg>
            )}
          </Button>
        </div>
      </header>

      {/* Main Content - Resizable Split View */}
      <div className="flex-1 overflow-hidden">
        <PanelGroup direction="horizontal">
          {/* Left Panel - Chat */}
          <Panel
            defaultSize={tabs.length > 0 && !tablePanelCollapsed ? 40 : 100}
            minSize={30}
            className="flex flex-col bg-white dark:bg-gray-900"
          >
            <Chat
              onResults={handleResults}
              onTableUpdate={handleTableUpdate}
              onTableTitleUpdate={handleTableTitleUpdate}
            />
          </Panel>

          {/* Resize Handle - only show when tabs exist */}
          {tabs.length > 0 && !tablePanelCollapsed && (
            <>
              <PanelResizeHandle className="w-1 bg-border hover:bg-primary transition-colors cursor-col-resize" />

              {/* Right Panel - Tabbed Artifacts */}
              <Panel
                defaultSize={60}
                minSize={20}
                className="flex flex-col"
              >
                <TabbedArtifactPanel
                  tabs={tabs}
                  activeTabId={activeTabId}
                  onTabChange={handleTabChange}
                  onTabClose={handleTabClose}
                  onPanelCollapse={() => setTablePanelCollapsed(true)}
                />
              </Panel>
            </>
          )}
        </PanelGroup>

        {/* Expand button - shown when panel is collapsed but has tabs */}
        {tabs.length > 0 && tablePanelCollapsed && (
          <Button
            size="lg"
            onClick={() => setTablePanelCollapsed(false)}
            className="fixed bottom-4 right-4 rounded-full shadow-lg z-50 h-14 w-14"
            title="Show artifacts (Ctrl/Cmd + \)"
          >
            <Table2 className="h-6 w-6" />
          </Button>
        )}
      </div>
    </div>
  );
}

export default App;
