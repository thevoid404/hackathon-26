var __decorate = (this && this.__decorate) || function (decorators, target, key, desc) {
    var c = arguments.length, r = c < 3 ? target : desc === null ? desc = Object.getOwnPropertyDescriptor(target, key) : desc, d;
    if (typeof Reflect === "object" && typeof Reflect.decorate === "function") r = Reflect.decorate(decorators, target, key, desc);
    else for (var i = decorators.length - 1; i >= 0; i--) if (d = decorators[i]) r = (c < 3 ? d(r) : c > 3 ? d(target, key, r) : d(target, key)) || r;
    return c > 3 && r && Object.defineProperty(target, key, r), r;
};
var __metadata = (this && this.__metadata) || function (k, v) {
    if (typeof Reflect === "object" && typeof Reflect.metadata === "function") return Reflect.metadata(k, v);
};
var __param = (this && this.__param) || function (paramIndex, decorator) {
    return function (target, key) { decorator(target, key, paramIndex); }
};
import { Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { SequencerService } from './sequencer.service.js';
let NightWatchController = class NightWatchController {
    sequencer;
    constructor(sequencer) {
        this.sequencer = sequencer;
    }
    getHealth() {
        return { status: 'ok' };
    }
    async decide(req, res) {
        let rawText = null;
        if (Buffer.isBuffer(req.body)) {
            rawText = req.body.toString('utf8');
        }
        else if (typeof req.body === 'string') {
            rawText = req.body;
        }
        if (rawText === null || rawText.trim().length === 0) {
            res.status(400).json({ error: 'MALFORMED_JSON' });
            return;
        }
        let parsed;
        try {
            parsed = JSON.parse(rawText);
        }
        catch {
            res.status(400).json({ error: 'MALFORMED_JSON' });
            return;
        }
        const result = await this.sequencer.handleDecide(parsed);
        res.status(result.status).json(result.body);
    }
};
__decorate([
    Get('health'),
    HttpCode(200),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", []),
    __metadata("design:returntype", Object)
], NightWatchController.prototype, "getHealth", null);
__decorate([
    Post('decide'),
    __param(0, Req()),
    __param(1, Res()),
    __metadata("design:type", Function),
    __metadata("design:paramtypes", [Object, Object]),
    __metadata("design:returntype", Promise)
], NightWatchController.prototype, "decide", null);
NightWatchController = __decorate([
    Controller(),
    __metadata("design:paramtypes", [SequencerService])
], NightWatchController);
export { NightWatchController };
//# sourceMappingURL=nightwatch.controller.js.map