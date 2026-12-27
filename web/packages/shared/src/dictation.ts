// Long dictation on the Chat page: what crosses between it and the KitBox server.
import { z } from 'zod';

export const dictationRate = 16_000; // samples a second, mono, 16-bit
export const dictationMaxSeconds = 3600;
export const dictationPassageSeconds = 30;
export const dictationMaxPassages = 1000;

export const dictationIdSchema = z.uuid();
export const dictationPassageSchema = z.strictObject({ text: z.string().max(20_000) });
export const dictationInfoSchema = z.strictObject({ available: z.literal(true) });
