import 'reflect-metadata';
import fs from 'fs/promises';
import { createServer } from 'http';
import app from './app.js';
import { AppDataSource } from './config/data-source.js';
import { env } from './config/env.js';
import { uploadsRoot } from './utils/storage.js';

async function bootstrap(): Promise<void> {
  try {
    await fs.mkdir(uploadsRoot, { recursive: true, mode: 0o755 }).catch(() => undefined);
    await AppDataSource.initialize();
    try {
      const { ensureSocialSchema } = await import('@services/social/ensureSocialSchema.js');
      await ensureSocialSchema();
    } catch (schemaErr) {
      console.warn('Social schema ensure skipped:', (schemaErr as Error)?.message);
    }
    const { startChannelSyncCron } = await import('@services/orders/channelOrderSync.service.js');
    startChannelSyncCron();
    const { startLedgerAutoPostCron } = await import('@services/finance/ledgerAutoPost.service.js');
    startLedgerAutoPostCron();
    const { startReportSchedulerCron } = await import('@services/analytics/reportScheduler.service.js');
    startReportSchedulerCron();
    const { startRabsReminderCron } = await import('@services/rabs/rabsReminders.js');
    startRabsReminderCron();
    const server = createServer(app);
    server.listen(env.PORT, env.HOST, () => {
      // eslint-disable-next-line no-console
      console.log(`RABS API running on http://${env.HOST}:${env.PORT}`);
    });
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('Failed to start API:', err);
    process.exit(1);
  }
}

bootstrap();


