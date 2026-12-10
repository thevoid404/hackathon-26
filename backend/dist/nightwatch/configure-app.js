import express from 'express';
import { NightWatchExceptionFilter } from './nightwatch-exception.filter.js';
export function configureNightWatchApp(app) {
    app.use('/decide', express.raw({ type: '*/*', limit: '10mb' }));
    app.useGlobalFilters(new NightWatchExceptionFilter());
}
//# sourceMappingURL=configure-app.js.map