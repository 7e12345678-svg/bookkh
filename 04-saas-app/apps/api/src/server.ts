import { app } from "./app";
import { env } from "./env";
import { startTelegramBot } from "./lib/telegram";
import { startReminderJob } from "./lib/reminders";

app.listen(env.PORT, () => {
  console.log(`API running on http://localhost:${env.PORT}`);
  startTelegramBot().catch((e) => console.error("Telegram bot failed to start:", e.message));
  startReminderJob();
});
