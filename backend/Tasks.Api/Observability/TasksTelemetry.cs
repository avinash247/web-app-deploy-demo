using System.Diagnostics.Metrics;

namespace Tasks.Api.Observability;

public static class TasksTelemetry
{
    public const string MeterName = "Tasks.Api";
    public static readonly Meter Meter = new(MeterName, "1.0.0");

    public static readonly Counter<long> OperationsCounter = Meter.CreateCounter<long>(
        "tasks.operations",
        unit: "{operation}",
        description: "Count of task and authentication operations.");
}
