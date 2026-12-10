var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
import { Module } from '@nestjs/common';
import { NightWatchController } from './nightwatch.controller.js';
import { ValidationService } from './validation.service.js';
import { RuleCompilerService } from './rule-compiler.service.js';
import { FeaturesService } from './features.service.js';
import { RuleEngineService } from './rule-engine.service.js';
import { PipelineService } from './pipeline.service.js';
import { SequencerService } from './sequencer.service.js';
let NightWatchModule = class NightWatchModule {
};
NightWatchModule = __decorate([
    Module({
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
], NightWatchModule);
export { NightWatchModule };
//# sourceMappingURL=nightwatch.module.js.map