const GRAPH_VERSION = "v27.0";
const GRAPH_ORIGIN = "https://graph.instagram.com";

function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "public, max-age=900, stale-while-revalidate=3600",
      "x-content-type-options": "nosniff",
      ...extra
    }
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/instagram") {
      if (request.method !== "GET") {
        return json({ error: "Method not allowed" }, 405, { allow: "GET" });
      }

      const token = env.INSTAGRAM_ACCESS_TOKEN;
      if (!token) {
        return json({ error: "Instagram token is not configured in Cloudflare." }, 503);
      }

      const endpoint = new URL(`${GRAPH_ORIGIN}/${GRAPH_VERSION}/me/media`);
      endpoint.searchParams.set(
        "fields",
        "id,media_type,media_url,thumbnail_url,permalink,timestamp"
      );
      endpoint.searchParams.set("limit", "9");

      try {
        const upstream = await fetch(endpoint.toString(), {
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/json"
          }
        });
        const payload = await upstream.json();

        if (!upstream.ok || payload.error) {
          // Never return the token or the full upstream request URL to the browser.
          return json({
            error: "Instagram API request failed.",
            details: payload.error?.message || "Check token validity and instagram_business_basic permission."
          }, 502, { "cache-control": "no-store" });
        }

        return json({
          data: Array.isArray(payload.data) ? payload.data : []
        });
      } catch {
        return json({ error: "Could not reach Instagram API." }, 502, { "cache-control": "no-store" });
      }
    }

    return env.ASSETS.fetch(request);
  }
};
