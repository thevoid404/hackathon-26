import { Module } from '@nestjs/common';
import { NightWatchController } from './nightwatch.controller.js';
import { ValidationService } from './validation.service.js';
import { RuleCompilerService } from './rule-compiler.service.js';
import { FeaturesService } from './features.service.js';
import { RuleEngineService } from './rule-engine.service.js';
import { PipelineService } from './pipeline.service.js';
import { SequencerService } from './sequencer.service.js';

@Module({
  controllers: [NightWatchController],
  providers: [
    ValidationService,
    RuleCompilerService,
    FeaturesService,
    RuleEngineService,
    PipelineService,
    SequencerService,
  ],
  exports: [
    ValidationService,
    RuleCompilerService,
    FeaturesService,
    RuleEngineService,
    PipelineService,
    SequencerService,
  ],
})
export class NightWatchModule {}
