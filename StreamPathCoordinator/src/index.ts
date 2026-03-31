import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';

import express, { type NextFunction, type Request, type Response } from 'express';

import { loadConfig } from './config.js';
import { UiPathMetadataService } from './metadataService.js';
import { httpEntityChangeEventSchema } from './types.js';
import { UiPathRelay } from './uipathRelay.js';
import { WsRelayHub } from './wsHub.js';

const config = loadConfig();
const app = express();
const server = createServer(app);

const relay = new UiPathRelay(config);
const metadataService = new UiPathMetadataService(config);
const wsHub = new WsRelayHub(
  server,
  config.wsPath,
  (command) => relay.execute(command),
  async (request) => {
    if (request.action === 'list_entities') {
      return metadataService.listEntities(request.refresh);
    }

    return metadataService.getEntitySchema(request.entityTypeName!, request.refresh);
  },
);

app.disable('x-powered-by');
app.use((req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin;

  if (origin) {
    res.header('Access-Control-Allow-Origin', origin);
    res.header('Vary', 'Origin');
  }

  res.header('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.sendStatus(204);
    return;
  }

  next();
});
app.use(express.json({ limit: config.jsonBodyLimit }));

app.get('/', (_req: Request, res: Response) => {
  res.status(200).json({
    service: 'StreamPathCoordinator',
    status: 'ok',
    message: 'This is the coordinator API/WebSocket service. Open the web client at http://localhost:5173 during local development.',
    health: '/health',
    metadata: '/metadata/entities',
    websocket: config.wsPath,
  });
});

app.get('/health', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    uptimeSeconds: Math.round(process.uptime()),
    wsClients: wsHub.getClientCount(),
    wsPath: config.wsPath,
    timestamp: new Date().toISOString(),
  });
});

app.post('/events', (req: Request, res: Response) => {
  const parsed = httpEntityChangeEventSchema.safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({
      error: 'Invalid event payload',
      details: parsed.error.issues.map((issue) => ({
        path: issue.path.join('.') || 'root',
        message: issue.message,
      })),
    });
    return;
  }

  const event = {
    eventId: randomUUID(),
    ...parsed.data,
    changedAt: new Date(parsed.data.changedAt).toISOString(),
    source: parsed.data.source ?? 'uipath',
    reason: 'entity_invalidated' as const,
  };

  const delivered = wsHub.broadcastEntityChange(event);

  res.status(202).json({
    accepted: true,
    delivered,
    event,
  });
});

app.get('/metadata/entities', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const refresh = req.query.refresh === 'true';
    const entities = await metadataService.listEntities(refresh);
    res.json({
      generatedAt: new Date().toISOString(),
      entities,
    });
  } catch (error) {
    next(error);
  }
});

app.get(
  '/metadata/entities/:entityTypeName',
  async (req: Request<{ entityTypeName: string }>, res: Response, next: NextFunction) => {
    try {
      const refresh = req.query.refresh === 'true';
      const entity = await metadataService.getEntitySchema(req.params.entityTypeName, refresh);
      res.json(entity);
    } catch (error) {
      next(error);
    }
  },
);

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (error instanceof Error && error.message.startsWith('Unable to find entity schema')) {
    res.status(404).json({ error: error.message });
    return;
  }

  if (error instanceof SyntaxError) {
    res.status(400).json({ error: 'Malformed JSON request body' });
    return;
  }

  res.status(500).json({ error: 'Internal server error' });
});

server.listen(config.port, () => {
  console.log(
    `[stream-path-coordinator] listening on http://localhost:${config.port} (ws path: ${config.wsPath})`,
  );
});

const shutdown = (signal: string): void => {
  console.log(`[stream-path-coordinator] received ${signal}, shutting down...`);

  server.close(() => {
    process.exit(0);
  });
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
