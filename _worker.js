const GRAPH_VERSION = "v27.0";
const GRAPH_ORIGIN = "https://graph.facebook.com";

function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      ...extra
    }
  });
}

async function graph(path, token, params = {}) {
  const endpoint = new URL(`${GRAPH_ORIGIN}/${GRAPH_VERSION}/${path}`);
  for (const [key, value] of Object.entries(params)) {
    endpoint.searchParams.set(key, value);
  }
  endpoint.searchParams.set("access_token", token);

  const response = await fetch(endpoint.toString(), {
    headers: { Accept: "application/json" }
  });
  const payload = await response.json().catch(() => ({}));

  if (!response.ok || payload.error) {
    const error = new Error(
      payload.error?.message || `Meta Graph API returned HTTP ${response.status}`
    );
    error.code = payload.error?.code;
    error.subcode = payload.error?.error_subcode;
    error.status = response.status;
    throw error;
  }
  return payload;
}

async function resolveInstagramAccount(token, env) {
  // An explicit account ID can be supplied later if automatic discovery is unavailable.
  if (env.INSTAGRAM_BUSINESS_ACCOUNT_ID) {
    return {
      id: env.INSTAGRAM_BUSINESS_ACCOUNT_ID.trim(),
      username: null
    };
  }

  // System-user tokens can read Instagram accounts assigned to that user.
  const me = await graph("me", token, { fields: "id,name" });
  const assigned = await graph(`${me.id}/assigned_instagram_accounts`, token, {
    fields: "id,username",
    limit: "100"
  });

  const accounts = Array.isArray(assigned.data) ? assigned.data : [];
  if (!accounts.length) {
    const error = new Error(
      "Meta accepted the token, but no Instagram account is assigned to this system user. Assign @magnaxeondesign to the system user in Business Settings, with content access."
    );
    error.code = "NO_ASSIGNED_INSTAGRAM_ACCOUNT";
    throw error;
  }

  const match = accounts.find(account =>
    (account.username || "").toLowerCase() === "magnaxeondesign"
  );
  if (match) return match;

  if (accounts.length === 1) return accounts[0];

  const error = new Error(
    "The token can see multiple Instagram accounts. Set INSTAGRAM_BUSINESS_ACCOUNT_ID in Cloudflare to the ID for @magnaxeondesign."
  );
  error.code = "MULTIPLE_INSTAGRAM_ACCOUNTS";
  throw error;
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
        return json({
          error: "Instagram token is not configured in Cloudflare.",
          next_step: "Add INSTAGRAM_ACCESS_TOKEN as a Secret to this Worker and deploy."
        }, 503);
      }

      try {
        const account = await resolveInstagramAccount(token, env);
        const payload = await graph(`${account.id}/media`, token, {
          fields: "id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp,children{media_type,media_url,thumbnail_url}",
          limit: "11"
        });

        return json({
          // Exclude the 2 newest posts (personal/commentary) and show the next 9.
          data: Array.isArray(payload.data) ? payload.data.slice(2, 11) : [],
          account: {
            id: account.id,
            username: account.username || null
          }
        });
      } catch (error) {
        // Return actionable Meta errors, never the token or a request URL.
        return json({
          error: "Instagram Graph API request failed.",
          code: error.code || null,
          details: error.message || "Unknown Meta API error."
        }, 502);
      }
    }

    return env.ASSETS.fetch(request);
  }
};
