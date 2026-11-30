// Sends a tap on an answer button (A to E) to the mode it belongs to.
import * as redis from '../../services/redis';
import * as challenge from './challenge';
import * as practice from './practice';
import * as quiz from './quiz';
import * as sr from './spaced_repetition';

export async function routeAnswer(ctx: any): Promise<void> {
  const data: string = ctx.callbackQuery.data;
  const session = await redis.getSession(ctx.from.id);
  // Challenge buttons say which game they belong to. They always go to the challenge
  // handler, so an old one can't answer whatever the student is doing now.
  if (challenge.isChallengeAnswer(data) || session?.mode === 'challenge') return challenge.handleChallengeAnswer(ctx);
  if (session?.mode === 'quiz') return quiz.handleQuizAnswer(ctx);
  if (session?.mode === 'sr_review') return sr.handleSRAnswer(ctx, data.split(':')[1]);
  return practice.handleAnswer(ctx);
}
