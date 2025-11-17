import { useState, useRef, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ToolExecutionCard, type ToolExecution } from './ToolExecutionCard';

interface ChatProps {
  onResults: (results: any[], source: string, sessionId?: string) => void;
  onTableUpdate: (update: { rowIndex: number; column: string; value: any }) => void;
  activeTableSessionId?: string;
}

interface ContentBlock {
  type: 'text' | 'tools';
  text?: string;
  tools?: ToolExecution[];
}

interface Message {
  role: 'user' | 'assistant';
  blocks: ContentBlock[];
}

export function Chat({ onResults, onTableUpdate, activeTableSessionId }: ChatProps) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [sessionId, setSessionId] = useState<string | undefined>();
  const [attachedFile, setAttachedFile] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages]);

  const uploadFile = async (file: File): Promise<{ filename: string; path: string; size: number }> => {
    // Generate session ID if it doesn't exist yet
    let currentSessionId = sessionId;
    if (!currentSessionId) {
      currentSessionId = `session-${Date.now()}-${Math.random().toString(36).substring(7)}`;
      setSessionId(currentSessionId);
    }

    const formData = new FormData();
    formData.append('file', file);
    formData.append('sessionId', currentSessionId);

    const response = await fetch('/api/upload', {
      method: 'POST',
      body: formData,
    });

    if (!response.ok) {
      const errorData = await response.json().catch(() => ({ error: 'Unknown error' }));
      throw new Error(errorData.error || 'File upload failed');
    }

    return response.json();
  };

  const handleFileSelect = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setAttachedFile(file);
    }
  };

  const removeAttachment = () => {
    setAttachedFile(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const sendMessage = async () => {
    if (!input.trim() || isLoading) return;

    const userMessage = input.trim();
    const fileToUpload = attachedFile;
    setInput('');
    setAttachedFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setIsLoading(true);

    // Add user message (without file info yet)
    setMessages(prev => [...prev, {
      role: 'user',
      blocks: [{ type: 'text', text: userMessage }]
    }]);

    // Upload file first if attached
    let uploadedFileData: { filename: string; path: string; size: number } | undefined;
    if (fileToUpload) {
      try {
        setIsUploading(true);
        uploadedFileData = await uploadFile(fileToUpload);

        // Update user message to show file was uploaded
        setMessages(prev => {
          const newMessages = [...prev];
          const lastMsg = newMessages[newMessages.length - 1];
          if (lastMsg && lastMsg.role === 'user') {
            lastMsg.blocks[0].text = `${userMessage}\n\n[File uploaded: ${uploadedFileData!.filename} (${(uploadedFileData!.size / 1024).toFixed(1)}KB)]`;
          }
          return newMessages;
        });
      } catch (error) {
        console.error('File upload failed:', error);
        setMessages(prev => [...prev, {
          role: 'assistant',
          blocks: [{ type: 'text', text: 'Sorry, the file upload failed. Please try again.' }]
        }]);
        setIsLoading(false);
        setIsUploading(false);
        return;
      } finally {
        setIsUploading(false);
      }
    }

    let currentSectionText = ''; // Text for current section (resets after tools)
    let contentBlocks: ContentBlock[] = [];
    let currentToolsGroup: ToolExecution[] = [];
    let newSessionId = sessionId;

    try {
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: userMessage,
          sessionId,
          uploadedFile: uploadedFileData,
          activeTableSessionId,
        }),
      });

      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`);
      }

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();

      if (!reader) {
        throw new Error('No response body');
      }

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        const chunk = decoder.decode(value);
        console.log('[SSE] Received chunk:', chunk.substring(0, 200));
        const lines = chunk.split('\n');

        for (const line of lines) {
          if (line.startsWith('data: ')) {
            const data = line.slice(6);

            if (data === '[DONE]') {
              console.log('[SSE] Stream complete');
              break;
            }

            try {
              const event = JSON.parse(data);
              console.log('[SSE] Parsed event:', event.type, event.subtype || '');

              // Handle session initialization from Agent SDK
              // Agent SDK sends: { type: 'system', subtype: 'init', session_id: 'xxx' }
              if (event.type === 'system' && event.subtype === 'init' && event.session_id) {
                newSessionId = event.session_id;
                setSessionId(event.session_id);
                console.log('Session initialized:', event.session_id);
              }

              // Handle assistant messages
              if (event.type === 'assistant') {
                for (const content of event.message.content) {
                  if (content.type === 'text') {
                    // Reset tools group when starting new text section after tools
                    if (currentToolsGroup.length > 0 && contentBlocks[contentBlocks.length - 1]?.type === 'tools') {
                      currentToolsGroup = [];
                    }

                    currentSectionText += content.text; // Accumulate for current section

                    // Find or create text block for current section
                    // Find the last text block (one that doesn't have tools after it)
                    let textBlockIndex = contentBlocks.findIndex((b, i) => {
                      if (b.type === 'text') {
                        const hasToolsAfter = contentBlocks.slice(i + 1).some(cb => cb.type === 'tools');
                        return !hasToolsAfter;
                      }
                      return false;
                    });

                    if (textBlockIndex >= 0) {
                      // Update existing text block
                      contentBlocks[textBlockIndex].text = currentSectionText;
                    } else {
                      // Create new text block
                      contentBlocks.push({ type: 'text', text: currentSectionText });
                    }

                    // Update message
                    setMessages(prev => {
                      const newMessages = [...prev];
                      const lastMsg = newMessages[newMessages.length - 1];
                      if (lastMsg && lastMsg.role === 'assistant') {
                        lastMsg.blocks = [...contentBlocks];
                      } else {
                        newMessages.push({ role: 'assistant', blocks: [...contentBlocks] });
                      }
                      return newMessages;
                    });
                  } else if (content.type === 'tool_use') {
                    // Flush current text section before starting tools
                    if (currentSectionText.trim()) {
                      const lastBlock = contentBlocks[contentBlocks.length - 1];
                      if (lastBlock?.type === 'text') {
                        lastBlock.text = currentSectionText;
                      }
                    }
                    // Reset for next section
                    currentSectionText = '';

                    // Add tool to current tools group
                    const tool: ToolExecution = {
                      id: content.id,
                      name: content.name,
                      input: content.input || {},
                      status: 'running',
                    };
                    currentToolsGroup.push(tool);

                    // Find or create tools block (site-studio pattern)
                    // Find the last tools block that doesn't have text after it
                    const toolsBlockIndex = contentBlocks.findIndex(b => b.type === 'tools' &&
                      !contentBlocks.slice(contentBlocks.indexOf(b) + 1).some(cb => cb.type === 'text'));
                    if (toolsBlockIndex >= 0) {
                      contentBlocks[toolsBlockIndex].tools = [...currentToolsGroup];
                    } else {
                      contentBlocks.push({ type: 'tools', tools: [...currentToolsGroup] });
                    }

                    // Update message
                    setMessages(prev => {
                      const newMessages = [...prev];
                      const lastMsg = newMessages[newMessages.length - 1];
                      if (lastMsg && lastMsg.role === 'assistant') {
                        lastMsg.blocks = [...contentBlocks];
                      } else {
                        newMessages.push({ role: 'assistant', blocks: [...contentBlocks] });
                      }
                      return newMessages;
                    });
                  }
                }
              }

              // Handle user events (tool results)
              if (event.type === 'user' && event.message?.content) {
                console.log('[SSE] User event (tool_result) with', event.message.content.length, 'blocks');

                for (const block of event.message.content) {
                  if (block.type === 'tool_result') {
                    console.log('[Tool Result] tool_use_id:', block.tool_use_id, 'is_error:', block.is_error);

                    // Match tool result with tool_use by ID
                    const toolIndex = currentToolsGroup.findIndex(t => t.id === block.tool_use_id);
                    if (toolIndex !== -1) {
                      // Create new tool object (immutable update for React)
                      currentToolsGroup[toolIndex] = {
                        ...currentToolsGroup[toolIndex],
                        status: block.is_error ? 'error' : 'success',
                        output: Array.isArray(block.content)
                          ? block.content.map((c: any) => c.text).join('\n')
                          : block.content,
                      };

                      // Update the tools block (find the current/last one, not first)
                      const toolsBlockIndex = contentBlocks.findIndex(b => b.type === 'tools' &&
                        !contentBlocks.slice(contentBlocks.indexOf(b) + 1).some(cb => cb.type === 'text'));
                      if (toolsBlockIndex >= 0) {
                        contentBlocks[toolsBlockIndex].tools = [...currentToolsGroup];
                      }

                      // Update message
                      setMessages(prev => {
                        const newMessages = [...prev];
                        const lastMsg = newMessages[newMessages.length - 1];
                        if (lastMsg && lastMsg.role === 'assistant') {
                          lastMsg.blocks = [...contentBlocks];
                        }
                        return newMessages;
                      });
                    }

                    // Handle table events from tool results
                    try {
                      // Loop through ALL content blocks, not just the first one
                      const contentItems = Array.isArray(block.content)
                        ? block.content
                        : [block.content];

                      console.log('[Tool Result] Processing', contentItems.length, 'content items');

                      for (const item of contentItems) {
                        const result = item?.text;
                        if (result) {
                          // Try to parse as table event
                          try {
                            const tableEvent = JSON.parse(result);

                            // Log all table events for debugging
                            console.log('[Table Event] Found!', tableEvent.type, {
                              sessionId: tableEvent.sessionId,
                              activeSessionId: activeTableSessionId,
                              event: tableEvent
                            });

                            // Handle different table event types
                            if (tableEvent.type === 'table_created') {
                              console.log('[Table Event] Creating table');
                              // Initial table creation
                              onResults(tableEvent.rows, tableEvent.source || 'search', tableEvent.sessionId);
                            } else if (tableEvent.type === 'table_update') {
                              console.log('[Table Event] table_update - activeTableSessionId:', activeTableSessionId, 'event.sessionId:', tableEvent.sessionId);
                              // Cell update
                              // Check if this update is for the currently active table
                              if (!activeTableSessionId || tableEvent.sessionId === activeTableSessionId) {
                                console.log('[Table Update] APPLYING update to row', tableEvent.rowIndex, 'column', tableEvent.column);
                                onTableUpdate({
                                  rowIndex: tableEvent.rowIndex,
                                  column: tableEvent.column,
                                  value: tableEvent.value,
                                });
                              } else {
                                console.warn('[Table Event] IGNORING update for inactive table:', tableEvent.sessionId, 'active:', activeTableSessionId);
                              }
                            } else if (tableEvent.type === 'batch_table_update') {
                              // Batch cell updates
                              // Check if this update is for the currently active table
                              if (!activeTableSessionId || tableEvent.sessionId === activeTableSessionId) {
                                if (tableEvent.updates && Array.isArray(tableEvent.updates)) {
                                  console.log('[Batch Update] Applying', tableEvent.updates.length, 'updates');
                                  tableEvent.updates.forEach((update: any) => {
                                    onTableUpdate({
                                      rowIndex: update.rowIndex,
                                      column: update.column,
                                      value: update.value,
                                    });
                                  });
                                }
                              } else {
                                console.warn('[Table Event] Ignoring batch update for inactive table:', tableEvent.sessionId);
                              }
                            } else if (tableEvent.type === 'column_added') {
                              // Column added - fetch updated table to get new column structure
                              if (tableEvent.sessionId) {
                                fetch(`http://localhost:3001/api/tables/${tableEvent.sessionId}`)
                                  .then(res => res.json())
                                  .then(data => {
                                    // Update table with new column
                                    onResults(data.rows, data.source || 'table', tableEvent.sessionId);
                                  })
                                  .catch(err => console.error('Failed to fetch updated table:', err));
                              }
                            } else if (tableEvent.type === 'row_status') {
                              // Row status update
                              // Check if this update is for the currently active table
                              if (!activeTableSessionId || tableEvent.sessionId === activeTableSessionId) {
                                onTableUpdate({
                                  rowIndex: tableEvent.rowIndex,
                                  column: '_status',
                                  value: tableEvent.status,
                                });
                              } else {
                                console.warn('[Table Event] Ignoring status update for inactive table:', tableEvent.sessionId);
                              }
                            } else if (tableEvent.type === 'batch_status_update') {
                              // Batch status updates
                              // Check if this update is for the currently active table
                              if (!activeTableSessionId || tableEvent.sessionId === activeTableSessionId) {
                                if (tableEvent.updates && Array.isArray(tableEvent.updates)) {
                                  console.log('[Batch Status] Applying', tableEvent.updates.length, 'status updates');
                                  tableEvent.updates.forEach((update: any) => {
                                    onTableUpdate({
                                      rowIndex: update.rowIndex,
                                      column: '_status',
                                      value: update.status,
                                    });
                                  });
                                }
                              } else {
                                console.warn('[Table Event] Ignoring batch status update for inactive table:', tableEvent.sessionId);
                              }
                            } else if (tableEvent.type === 'rows_added') {
                              // Rows added - fetch updated table from backend
                              if (tableEvent.sessionId) {
                                fetch(`http://localhost:3001/api/tables/${tableEvent.sessionId}`)
                                  .then(res => res.json())
                                  .then(data => {
                                    // Update table with all rows (including new ones)
                                    onResults(data.rows, data.source || 'table', tableEvent.sessionId);
                                  })
                                  .catch(err => console.error('Failed to fetch updated table:', err));
                              }
                            } else if (tableEvent.type === 'rows_removed') {
                              // Rows removed - fetch updated table from backend
                              if (tableEvent.sessionId) {
                                console.log('[Table Event] Rows removed, fetching updated table');
                                fetch(`http://localhost:3001/api/tables/${tableEvent.sessionId}`)
                                  .then(res => res.json())
                                  .then(data => {
                                    // Update table with remaining rows (after removal)
                                    onResults(data.rows, data.source || 'table', tableEvent.sessionId);
                                  })
                                  .catch(err => console.error('Failed to fetch updated table:', err));
                              }
                            }
                          } catch (parseError) {
                            // Not a table event - just regular tool output (non-JSON text)
                            // This is normal for tools that return plain text responses
                            console.log('[Tool Result] Not JSON (normal):', result.substring(0, 100));
                          }
                        }
                      }
                    } catch (e) {
                      console.error('Error parsing tool result:', e);
                    }
                  }
                }
              }

              // Handle errors
              if (event.type === 'error') {
                currentSectionText += `\n\nError: ${event.error}`;

                // Update text block
                const textBlock = contentBlocks.find(b => b.type === 'text');
                if (textBlock) {
                  textBlock.text = currentSectionText;
                } else {
                  contentBlocks.push({ type: 'text', text: currentSectionText });
                }

                setMessages(prev => {
                  const newMessages = [...prev];
                  const lastMsg = newMessages[newMessages.length - 1];
                  if (lastMsg && lastMsg.role === 'assistant') {
                    lastMsg.blocks = [...contentBlocks];
                  } else {
                    newMessages.push({ role: 'assistant', blocks: [...contentBlocks] });
                  }
                  return newMessages;
                });
              }
            } catch (e) {
              console.error('[SSE] Error parsing event data:', e, 'Data:', data.substring(0, 100));
            }
          }
        }
      }
    } catch (error) {
      console.error('Error sending message:', error);
      setMessages(prev => [
        ...prev,
        {
          role: 'assistant',
          blocks: [{
            type: 'text',
            text: `Error: ${error instanceof Error ? error.message : 'Unknown error'}`
          }]
        },
      ]);
    } finally {
      setIsLoading(false);
    }
  };

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  return (
    <div className="flex flex-col h-full bg-white dark:bg-gray-900">
      {/* Messages Area */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.length === 0 && (
          <div className="text-center text-gray-500 dark:text-gray-400 mt-8">
            <p className="text-lg font-medium text-gray-700 dark:text-gray-300">Welcome to Library Agent</p>
            <p className="text-sm mt-2">Ask me to find books, check holdings, or discover research materials.</p>
            <div className="mt-4 space-y-2 text-xs text-left max-w-md mx-auto">
              <p className="font-medium text-gray-700 dark:text-gray-300">Example queries:</p>
              <ul className="list-disc list-inside space-y-1 text-gray-600 dark:text-gray-400">
                <li>Find recent books on climate justice</li>
                <li>Search for papers about machine learning in libraries</li>
                <li>Check if we own ISBN 9780262046305</li>
              </ul>
            </div>
          </div>
        )}

        {messages.map((msg, idx) => (
          <div key={idx} className="space-y-2">
            {msg.blocks.map((block, blockIdx) => {
              if (block.type === 'text' && block.text) {
                return (
                  <div
                    key={blockIdx}
                    className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[80%] rounded-lg px-4 py-2 ${
                        msg.role === 'user'
                          ? 'bg-blue-600 dark:bg-blue-700 text-white'
                          : 'bg-gray-200 dark:bg-gray-800 text-gray-900 dark:text-gray-100'
                      }`}
                    >
                      {msg.role === 'user' ? (
                        <p className="whitespace-pre-wrap text-sm">{block.text}</p>
                      ) : (
                        <div className="prose prose-sm dark:prose-invert max-w-none prose-p:my-2 prose-ul:my-2 prose-ol:my-2 prose-li:my-0">
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>
                            {block.text}
                          </ReactMarkdown>
                        </div>
                      )}
                    </div>
                  </div>
                );
              } else if (block.type === 'tools' && block.tools) {
                return (
                  <div key={blockIdx} className="space-y-2">
                    {block.tools.map((tool, toolIdx) => (
                      <ToolExecutionCard key={toolIdx} tool={tool} />
                    ))}
                  </div>
                );
              }
              return null;
            })}
          </div>
        ))}

        {isLoading && (
          <div className="flex justify-start">
            <div className="bg-gray-200 dark:bg-gray-800 rounded-lg px-4 py-2">
              <div className="flex space-x-2">
                <div className="w-2 h-2 bg-gray-600 dark:bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '0ms' }} />
                <div className="w-2 h-2 bg-gray-600 dark:bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '150ms' }} />
                <div className="w-2 h-2 bg-gray-600 dark:bg-gray-400 rounded-full animate-bounce" style={{ animationDelay: '300ms' }} />
              </div>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Input Area */}
      <div className="border-t border-gray-200 dark:border-gray-700 p-4 bg-white dark:bg-gray-900">
        {/* Hidden file input */}
        <input
          ref={fileInputRef}
          type="file"
          onChange={handleFileChange}
          style={{ display: 'none' }}
          accept=".pdf,.docx,.xlsx,.csv,.txt,.md,.json,.jpg,.jpeg,.png,.gif,.webp"
        />

        {/* Attachment indicator */}
        {attachedFile && (
          <div className="flex items-center gap-2 mb-2 px-3 py-2 bg-blue-50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-800 rounded-lg text-sm">
            <span className="text-blue-700 dark:text-blue-300">📎 {attachedFile.name}</span>
            <span className="text-blue-600 dark:text-blue-400">
              ({(attachedFile.size / 1024).toFixed(1)}KB)
            </span>
            <button
              onClick={removeAttachment}
              className="ml-auto text-blue-700 dark:text-blue-300 hover:text-blue-900 dark:hover:text-blue-100"
              title="Remove attachment"
            >
              ✕
            </button>
          </div>
        )}

        {/* Upload status */}
        {isUploading && (
          <div className="flex items-center gap-2 mb-2 px-3 py-2 bg-blue-50 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-800 rounded-lg text-sm text-blue-700 dark:text-blue-300">
            <span className="animate-pulse">⏳</span>
            <span>Uploading file...</span>
          </div>
        )}

        <div className="flex space-x-2">
          {/* Upload button */}
          <button
            onClick={handleFileSelect}
            disabled={isLoading}
            className="px-3 py-2 bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-300 dark:hover:bg-gray-600 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            title="Attach file"
          >
            📎
          </button>

          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyPress={handleKeyPress}
            placeholder="Ask about books, papers, or holdings..."
            className="flex-1 px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 dark:focus:ring-blue-600 bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 placeholder-gray-500 dark:placeholder-gray-400"
            disabled={isLoading}
          />
          <button
            onClick={sendMessage}
            disabled={isLoading || !input.trim()}
            className="px-6 py-2 bg-blue-600 dark:bg-blue-700 text-white rounded-lg hover:bg-blue-700 dark:hover:bg-blue-600 disabled:bg-gray-400 dark:disabled:bg-gray-700 disabled:cursor-not-allowed transition-colors"
          >
            Send
          </button>
        </div>
      </div>
    </div>
  );
}
