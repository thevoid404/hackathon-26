import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureNightWatchApp } from './nightwatch/configure-app.js';
const processLogger = new Logger('NightWatchProcess');
process.on('unhandledRejection', (reason) => {
    processLogger.error(`Unhandled Rejection: ${reason instanceof Error ? reason.stack ?? reason.message : String(reason)}`);
});
process.on('uncaughtException', (err) => {
    processLogger.error(`Uncaught Exception: ${err.stack ?? err.message}`);
});
async function bootstrap() {
    const app = await NestFactory.create(AppModule, { bodyParser: false });
    configureNightWatchApp(app);
    await app.listen(process.env.PORT ?? 3000);
}
await bootstrap();
//# sourceMappingURL=main.js.map