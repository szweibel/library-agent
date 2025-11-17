import express from 'express';
import cors from 'cors';
import multer from 'multer';
import path from 'path';
import { promises as fs } from 'fs';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { runLibraryAgent } from './agent.js';
import { fileUploadValidator, MAX_FILE_SIZE } from './middleware/file-validation.js';
import { getTableStateManager } from './state/table-state.js';

const app = express();

// Middleware
app.use(cors({
  origin: env.FRONTEND_URL,
  credentials: true,
}));
app.use(express.json());

// Multer configuration for file uploads
const upload = multer({
  storage: multer.memoryStorage(), // Store files in memory (not disk)
  limits: {
    fileSize: MAX_FILE_SIZE, // 32MB limit
  },
});

// Uploads directory (will be created if doesn't exist)
const UPLOADS_DIR = path.join(process.cwd(), 'uploads');

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

/**
 * POST /api/upload
 * Upload a file for the agent to process
 */
app.post('/api/upload', upload.single('file'), fileUploadValidator(), async (req, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'No file uploaded' });
    return;
  }

  const { sessionId } = req.body;

  if (!sessionId) {
    res.status(400).json({ error: 'Session ID is required' });
    return;
  }

  try {
    // Create session-specific upload directory
    const sessionDir = path.join(UPLOADS_DIR, sessionId);
    await fs.mkdir(sessionDir, { recursive: true });

    // Sanitize filename (remove special characters, preserve extension)
    const sanitized = req.file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');

    // Check for duplicates and auto-increment if needed
    let filename = sanitized;
    let counter = 1;
    let filePath = path.join(sessionDir, filename);

    while (await fs.access(filePath).then(() => true).catch(() => false)) {
      const ext = path.extname(sanitized);
      const base = path.basename(sanitized, ext);
      filename = `${base}_${counter}${ext}`;
      filePath = path.join(sessionDir, filename);
      counter++;
    }

    // Write file to disk
    await fs.writeFile(filePath, req.file.buffer);

    logger.info({
      filename,
      size: req.file.size,
      sessionId,
      path: filePath,
    }, 'File uploaded successfully');

    res.json({
      success: true,
      filename,
      path: filePath,
      size: req.file.size,
      message: 'File uploaded successfully',
    });
  } catch (error) {
    logger.error({ error, sessionId }, 'File upload failed');
    res.status(500).json({ error: 'File upload failed' });
  }
});

/**
 * POST /api/chat
 * Stream agent responses using Server-Sent Events
 */
app.post('/api/chat', async (req, res) => {
  const { message, sessionId, uploadedFile, activeTableSessionId } = req.body;

  if (!message) {
    res.status(400).json({ error: 'Message is required' });
    return;
  }

  logger.info({
    messageLength: message.length,
    sessionId: sessionId || 'NEW',
    isNewSession: !sessionId,
    hasUploadedFile: !!uploadedFile,
    activeTableSessionId: activeTableSessionId || 'NONE',
  }, 'Received chat request');

  // Set up Server-Sent Events
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  let agentSessionId: string | undefined;

  try {
    // Enhance prompt with uploaded file information
    let enhancedMessage = message;
    if (uploadedFile) {
      const ext = path.extname(uploadedFile.filename || '').toLowerCase();
      let fileType = 'file';

      if (['.pdf'].includes(ext)) fileType = 'PDF document';
      else if (['.docx'].includes(ext)) fileType = 'Word document';
      else if (['.xlsx', '.csv'].includes(ext)) fileType = 'spreadsheet';
      else if (['.txt', '.md'].includes(ext)) fileType = 'text file';
      else if (['.jpg', '.jpeg', '.png', '.gif', '.webp'].includes(ext)) fileType = 'image';

      enhancedMessage = `${message}\n\n[SYSTEM: User uploaded a ${fileType}: ${uploadedFile.filename}]\n\nThe file is located at: ${uploadedFile.path}\n\nPlease use the Read tool to access and analyze this file.`;

      logger.info({
        filename: uploadedFile.filename,
        path: uploadedFile.path,
        fileType,
      }, 'File attachment included in prompt');
    }

    // Enhance prompt with active table context
    if (activeTableSessionId) {
      const tableManager = getTableStateManager();
      const table = tableManager.getTable(activeTableSessionId);

      if (table) {
        const tableContext = `\n\n[CONTEXT: User is currently viewing a table with ${table.rows.length} rows and ${table.columns.length} columns]
Table ID: ${activeTableSessionId}
Source: ${table.metadata.source || 'unknown'}
Columns: ${table.columns.join(', ')}

Use get_table_data() to see the full table contents, or use table manipulation tools (update_cell, add_column, etc.) to modify this table.`;

        enhancedMessage = `${enhancedMessage}${tableContext}`;

        logger.info({
          activeTableSessionId,
          rowCount: table.rows.length,
          columnCount: table.columns.length,
          source: table.metadata.source,
        }, 'Active table context included in prompt');
      }
    }

    // Pass sessionId (for conversation resume) and activeTableSessionId (for table access)
    const stream = await runLibraryAgent(enhancedMessage, sessionId, activeTableSessionId);

    for await (const event of stream) {
      // LOG: Every event with its type
      console.log('[SSE DEBUG] Event type:', event.type, 'subtype:', event.subtype);
      logger.debug({
        eventType: event.type,
        eventSubtype: event.subtype,
        hasMessage: !!event.message,
      }, '[SSE] Event received from Agent SDK');

      // Capture session ID from init event
      if (event.type === 'system' && event.subtype === 'init' && event.session_id) {
        agentSessionId = event.session_id;
        logger.info({
          agentSessionId,
          isResume: !!sessionId,
        }, 'Agent session initialized');
      }

      // Send each event to the client
      const eventJson = JSON.stringify(event);
      res.write(`data: ${eventJson}\n\n`);
      logger.debug({ eventSize: eventJson.length }, '[SSE] Event sent to client');

      // Log assistant messages
      if (event.type === 'assistant') {
        for (const content of event.message.content) {
          if (content.type === 'text') {
            logger.debug({ text: content.text.substring(0, 100) }, 'Assistant response');
          }
        }
      }

      // Log tool uses
      if (event.type === 'tool_use') {
        logger.info({
          toolName: event.tool_use.name,
          toolId: event.tool_use.id,
          sessionId: agentSessionId || sessionId,
        }, 'Tool use started');
      }

      // Log tool results - ESPECIALLY check for table events
      if (event.type === 'tool_result') {
        const content = event.tool_result.content;
        const contentArray = Array.isArray(content) ? content : [content];

        logger.info({
          toolId: event.tool_result.tool_use_id,
          isError: event.tool_result.is_error,
          contentBlocks: contentArray.length,
          sessionId: agentSessionId || sessionId,
        }, 'Tool result received');

        // Check if any content block contains table events (JSON strings)
        for (const block of contentArray) {
          if (block.type === 'text' && block.text) {
            try {
              const parsed = JSON.parse(block.text);
              if (parsed.type && parsed.type.includes('table')) {
                logger.info({
                  tableEventType: parsed.type,
                  tableSessionId: parsed.sessionId,
                  eventData: parsed,
                }, '[TABLE EVENT] Found in tool result');
              }
            } catch (e) {
              // Not JSON - just regular text output
            }
          }
        }
      }
    }

    // End the stream
    res.write('data: [DONE]\n\n');
    res.end();

    logger.info({
      sessionId: agentSessionId || sessionId,
      isResume: !!sessionId,
    }, 'Chat stream completed');
  } catch (error) {
    logger.error({
      error,
      sessionId: agentSessionId || sessionId,
    }, 'Error in chat stream');

    // Send error event
    res.write(`data: ${JSON.stringify({
      type: 'error',
      error: error instanceof Error ? error.message : 'Unknown error',
    })}\n\n`);

    res.end();
  }
});

/**
 * GET /api/session/:sessionId
 * Get session metadata (for resuming conversations)
 */
app.get('/api/session/:sessionId', async (req, res) => {
  const { sessionId } = req.params;

  // TODO: Implement session storage/retrieval if needed
  // For now, sessions are managed by the Agent SDK automatically

  res.json({
    sessionId,
    exists: true, // Agent SDK handles session persistence
  });
});

/**
 * GET /api/tables
 * List all available tables with metadata
 */
app.get('/api/tables', async (req, res) => {
  try {
    const tableManager = getTableStateManager();
    const sessions = tableManager.getSessions();

    const tables = sessions.map(sessionId => {
      const table = tableManager.getTable(sessionId);
      if (!table) return null;

      return {
        sessionId,
        source: table.metadata.source || 'unknown',
        rowCount: table.rows.length,
        columnCount: table.columns.length,
        columns: table.columns,
        createdAt: table.metadata.createdAt,
      };
    }).filter(Boolean); // Remove nulls

    res.json({ tables });
  } catch (error) {
    logger.error({ error }, 'Error listing tables');
    res.status(500).json({ error: 'Failed to list tables' });
  }
});

/**
 * GET /api/tables/:sessionId
 * Retrieve a specific table by session ID
 */
app.get('/api/tables/:sessionId', async (req, res) => {
  try {
    const { sessionId } = req.params;
    const tableManager = getTableStateManager();
    const table = tableManager.getTable(sessionId);

    if (!table) {
      res.status(404).json({ error: 'Table not found' });
      return;
    }

    res.json({
      sessionId,
      source: table.metadata.source || 'unknown',
      columns: table.columns,
      rows: table.rows,
      createdAt: table.metadata.createdAt,
    });
  } catch (error) {
    logger.error({ error, sessionId: req.params.sessionId }, 'Error retrieving table');
    res.status(500).json({ error: 'Failed to retrieve table' });
  }
});

// Error handling middleware
app.use((err: Error, req: express.Request, res: express.Response, next: express.NextFunction) => {
  logger.error({ error: err, stack: err.stack }, 'Unhandled error');
  res.status(500).json({
    error: 'Internal server error',
    message: err.message,
  });
});

// Start server
const PORT = parseInt(env.PORT, 10);

app.listen(PORT, () => {
  logger.info({
    port: PORT,
    frontendUrl: env.FRONTEND_URL,
    nodeEnv: env.NODE_ENV,
  }, 'Library Agent backend server started');
});
