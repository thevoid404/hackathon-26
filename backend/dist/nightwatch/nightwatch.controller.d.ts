import type { Request, Response } from 'express';
import { SequencerService } from './sequencer.service.js';
export declare class NightWatchController {
    private readonly sequencer;
    constructor(sequencer: SequencerService);
    getHealth(): {
        status: string;
    };
    decide(req: Request, res: Response): Promise<void>;
}
