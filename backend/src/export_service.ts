import { randomUUID } from 'crypto';

import { config } from './config';
import { logger } from './logger';

import type { EmailService } from './email_service';
import type { ExportJob, ExportFormat, UserInteraction, UserPreference } from './models';

export class ExportService {
  private jobs: Map<string, ExportJob> = new Map();
  private emailService: EmailService;
  private interactions: UserInteraction[];
  private preferences: Map<string, UserPreference>;

  constructor(
    emailService: EmailService,
    interactions: UserInteraction[],
    preferences: Map<string, UserPreference>
  ) {
    this.emailService = emailService;
    this.interactions = interactions;
    this.preferences = preferences;

    // Start retention policy checker
    setInterval(() => this.cleanupOldJobs(), config.exportCleanupIntervalMs);
  }

  async createJob(userId: string, email: string, format: ExportFormat): Promise<string> {
    const jobId = randomUUID();
    const job: ExportJob = {
      id: jobId,
      userId,
      format,
      status: 'pending',
      createdAt: Date.now(),
    };

    this.jobs.set(jobId, job);

    // Trigger asynchronous processing
    this.processJob(jobId, email).catch((err) => logger.error('export job failed', err));

    return jobId;
  }

  getJob(jobId: string): ExportJob | undefined {
    return this.jobs.get(jobId);
  }

  private async processJob(jobId: string, email: string): Promise<void> {
    const job = this.jobs.get(jobId);
    if (!job) return;

    job.status = 'processing';

    try {
      // Simulate data fetching and processing delay
      await new Promise((resolve) => setTimeout(resolve, config.exportProcessingDelayMs));

      // In a real app, we would upload to S3 or similar
      // For this mock, we'll just use a fake URL
      job.fileUrl = `${config.exportBaseUrl}/download/${jobId}.${job.format.toLowerCase()}`;
      job.status = 'completed';
      job.completedAt = Date.now();

      await this.emailService.sendExportEmail(email, job.fileUrl);
    } catch (error: unknown) {
      job.status = 'failed';
      job.error = error instanceof Error ? error.message : String(error);
    }
  }

  private convertToCSV(data: { preferences?: { userId: string; tags: string[] }; interactions: UserInteraction[] }): string {
    let csv = 'Type,ID,Value,Timestamp\n';

    if (data.preferences) {
      csv += `Preference,${data.preferences.userId},${data.preferences.tags.join('|')},${Date.now()}\n`;
    }

    data.interactions.forEach((i: UserInteraction) => {
      csv += `Interaction,${i.groupId},${i.interactionType},${i.timestamp}\n`;
    });

    return csv;
  }

  private cleanupOldJobs(): void {
    const now = Date.now();
    const retentionPeriod = config.exportRetentionMs;

    for (const [id, job] of this.jobs.entries()) {
      if (now - job.createdAt > retentionPeriod) {
        this.jobs.delete(id);
      }
    }
  }
}
