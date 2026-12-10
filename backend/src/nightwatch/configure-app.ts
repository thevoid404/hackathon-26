import { INestApplication } from '@nestjs/common';
import express from 'express';
import { NightWatchExceptionFilter } from './nightwatch-exception.filter.js';

export function configureNightWatchApp(app: INestApplication): void {
  app.use('/decide', express.raw({ type: '*/*', limit: '10mb' }));
  app.useGlobalFilters(new NightWatchExceptionFilter());
}
