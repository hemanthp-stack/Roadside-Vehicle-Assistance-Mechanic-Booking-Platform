import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'node:url';
import { getDb } from './db.js';
import { addSseClient } from './realtime.js';
import authRoutes from './routes/auth.js';
import vehicleRoutes from './routes/vehicles.js';
import serviceRoutes from './routes/services.js';
import requestRoutes from './routes/requests.js';
import mechanicRoutes from './routes/mechanic.js';
import adminRoutes from './routes/admin.js';

export async function createApp() {
  await getDb();

  const app = express();
  app.use(cors());
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'roadpulse-assist',
      serverless: Boolean(process.env.VERCEL),
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/stream', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, serverless: Boolean(process.env.VERCEL) })}\n\n`);
    if (process.env.VERCEL) {
      res.end();
      return;
    }
    addSseClient(res);
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/vehicles', vehicleRoutes);
  app.use('/api/services', serviceRoutes);
  app.use('/api/requests', requestRoutes);
  app.use('/api/mechanic', mechanicRoutes);
  app.use('/api/admin', adminRoutes);

  // Serve built frontend in non-serverless production mode when dist/ exists
  const distDir = path.resolve(process.cwd(), 'dist');
  if (!process.env.VERCEL && fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api')) return next();
      return res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  return app;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const PORT = Number(process.env.PORT) || 4000;
  createApp().then((app) => {
    app.listen(PORT, () => {
      console.log(`RoadPulse Assist server listening on http://localhost:${PORT}`);
    });
  });
}
