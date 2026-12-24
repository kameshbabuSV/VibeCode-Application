namespace LifeMaintenance.Api.Reminders;

/// <summary>
/// Runs the reminder job inside the API every few minutes, so reminders don't depend on an outside
/// scheduler (GitHub's are often late or skipped). The free host sleeps when idle; the uptime
/// monitor's pings keep it awake, and a run right after waking catches up on anything missed.
/// The job logs what it sent, so the scheduler endpoint running at the same time repeats nothing.
/// </summary>
public class ReminderScheduler(ReminderJob job, IPushSender push, IEmailSender email, ReminderOptions options, ILogger<ReminderScheduler> log) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stop)
    {
        if (options.CheckEveryMinutes <= 0 || (!push.Configured && !email.Configured)) return;
        var every = TimeSpan.FromMinutes(options.CheckEveryMinutes);
        // Give the app a moment to finish starting (and migrating) first.
        var wait = TimeSpan.FromSeconds(30);
        while (!stop.IsCancellationRequested)
        {
            try
            {
                await Task.Delay(wait, stop);
                var run = await job.RunAsync(stop);
                if (run.Pushes + run.Emails > 0) log.LogInformation("Reminders sent: {Pushes} notifications, {Emails} emails", run.Pushes, run.Emails);
            }
            catch (OperationCanceledException) when (stop.IsCancellationRequested)
            {
                return;
            }
            catch (Exception e)
            {
                log.LogError(e, "Reminder check failed");
            }
            // Line up with the clock (09:00, 09:05…) so a chosen time is met within a few minutes.
            var now = DateTimeOffset.UtcNow;
            var next = new DateTimeOffset(now.Ticks - now.Ticks % every.Ticks, TimeSpan.Zero) + every;
            wait = next - now + TimeSpan.FromSeconds(5);
        }
    }
}
