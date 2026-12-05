FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src

COPY protos/ ./protos/
COPY backend/Tasks.Api/Tasks.Api.csproj ./backend/Tasks.Api/
RUN dotnet restore backend/Tasks.Api/Tasks.Api.csproj

COPY backend/Tasks.Api/ ./backend/Tasks.Api/
RUN dotnet publish backend/Tasks.Api/Tasks.Api.csproj -c Release -o /app/publish --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS runtime
WORKDIR /app
RUN useradd --create-home --shell /bin/false appuser
USER appuser

COPY --from=build /app/publish .
ENV ASPNETCORE_URLS=http://+:5055
EXPOSE 5055

ENTRYPOINT ["dotnet", "Tasks.Api.dll"]
