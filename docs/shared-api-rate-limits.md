# Shared API rate limits

Pool Shield applies a local per-instance limit and, when configured, a shared Redis fixed-window quota to all public data endpoints:

- Token scanner: 120 requests per client identifier per 60 seconds.
- Meteora pool explorer: 60 requests per client identifier per 60 seconds.
- DLMM active-bin inspection: 20 requests per client identifier per 60 seconds.

The shared implementation is `lib/security/shared-rate-limit.js`. It uses an atomic Redis `INCR` and sets the key expiry on the first request. Identifiers are SHA-256 hashed before being used as Redis keys. The raw IP address and Redis credentials are not sent as key names or logged.

## Configuration

Set both `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (or the compatible Vercel KV variables `KV_REST_API_URL` and `KV_REST_API_TOKEN`) as server-only environment variables in the public Vercel project.

If neither pair is configured, the APIs retain their bounded per-instance limiter. That fallback is best-effort and is not a distributed quota. If only one value is configured, or Redis is unavailable, the API fails closed with a temporary service error rather than silently disabling the shared quota.

## Operational notes

- Use a dedicated Redis database/credential for production rate limiting.
- Restrict token permissions and rotate credentials through the deployment secret manager.
- Monitor Redis availability and quota rejections.
- The fixed-window algorithm is intentionally simple; it can permit a burst at a window boundary. Move to a token-bucket or sliding-window design if traffic patterns require smoother enforcement.
