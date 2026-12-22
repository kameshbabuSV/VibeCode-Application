# KleanAspect API container. Build from the api folder:  docker build -t kleanaspect-api .
# Settings and secrets come from environment variables on the host (see DEPLOY.md), never from this image.

FROM mcr.microsoft.com/dotnet/sdk:9.0 AS build
WORKDIR /src
# Restore first, so package downloads are cached until a project file changes.
COPY src/LifeMaintenance.Core/LifeMaintenance.Core.csproj src/LifeMaintenance.Core/
COPY src/LifeMaintenance.Infrastructure/LifeMaintenance.Infrastructure.csproj src/LifeMaintenance.Infrastructure/
COPY src/LifeMaintenance.Api/LifeMaintenance.Api.csproj src/LifeMaintenance.Api/
RUN dotnet restore src/LifeMaintenance.Api/LifeMaintenance.Api.csproj
COPY src/ src/
RUN dotnet publish src/LifeMaintenance.Api/LifeMaintenance.Api.csproj -c Release -o /app --no-restore

FROM mcr.microsoft.com/dotnet/aspnet:9.0
WORKDIR /app
COPY --from=build /app .
# Listens on 8080 unless the host sets PORT (Render does).
ENV ASPNETCORE_HTTP_PORTS=8080
EXPOSE 8080
USER $APP_UID
ENTRYPOINT ["dotnet", "LifeMaintenance.Api.dll"]
