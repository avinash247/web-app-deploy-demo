using Grpc.Core;
using Grpc.Core.Interceptors;

namespace Tasks.Api.Interceptors;

public sealed class ValidationLoggingInterceptor(ILogger<ValidationLoggingInterceptor> logger) : Interceptor
{
    public override async Task<TResponse> UnaryServerHandler<TRequest, TResponse>(
        TRequest request,
        ServerCallContext context,
        UnaryServerMethod<TRequest, TResponse> continuation)
    {
        context.ResponseTrailers.Add("x-grpc-interceptor", "validation-logging");

        try
        {
            return await continuation(request, context);
        }
        catch (ArgumentException ex)
        {
            logger.LogWarning(ex, "Validation failure in gRPC call {Method}", context.Method);
            throw new RpcException(new Status(StatusCode.InvalidArgument, ex.Message));
        }
        catch (KeyNotFoundException ex)
        {
            logger.LogWarning(ex, "Resource not found in gRPC call {Method}", context.Method);
            throw new RpcException(new Status(StatusCode.NotFound, ex.Message));
        }
        catch (UnauthorizedAccessException ex)
        {
            logger.LogWarning(ex, "Authorization failure in gRPC call {Method}", context.Method);
            throw new RpcException(new Status(StatusCode.PermissionDenied, ex.Message));
        }
    }
}
