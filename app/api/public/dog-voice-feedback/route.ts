import { env } from "cloudflare:workers";
import { handleDogVoiceFeedback, type FeedbackBindings } from "@/lib/dog-voice-feedback-server";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  return handleDogVoiceFeedback(request, env as unknown as FeedbackBindings);
}
