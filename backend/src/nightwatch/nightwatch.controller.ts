import { Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { SequencerService } from './sequencer.service.js';

@Controller()
export class NightWatchController {
  constructor(private readonly sequencer: SequencerService) {}

  @Get('health')
  @HttpCode(200)
  getHealth(): { status: string } {
    return { status: 'ok' };
  }

  @Post('decide')
  async decide(@Req() req: Request, @Res() res: Response): Promise<void> {
    let rawText: string | null = null;
    if (Buffer.isBuffer(req.body)) {
      rawText = req.body.toString('utf8');
    } else if (typeof req.body === 'string') {
      rawText = req.body;
    }

    if (rawText === null || rawText.trim().length === 0) {
      res.status(400).json({ error: 'MALFORMED_JSON' });
      return;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      res.status(400).json({ error: 'MALFORMED_JSON' });
      return;
    }

    const result = await this.sequencer.handleDecide(parsed);
    res.status(result.status).json(result.body);
  }
}
