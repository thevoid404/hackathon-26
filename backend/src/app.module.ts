import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { NightWatchModule } from './nightwatch/nightwatch.module.js';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), NightWatchModule],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
