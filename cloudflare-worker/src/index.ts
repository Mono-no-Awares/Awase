interface Env {
  PROXY_SECRET?: string;
}

const VPS_ORIGIN = "https://45.144.177.72.sslip.io";

function corsHeaders(): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, PUT, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Awase-Range",
    "Access-Control-Expose-Headers": "X-Awase-Total",
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders() });
    }

    const url = new URL(request.url);
    const targetUrl = `${VPS_ORIGIN}${url.pathname}${url.search}`;

    const headers = new Headers();
    const forwardList = ["authorization", "content-type", "x-awase-range", "user-agent"];
    for (const h of forwardList) {
      const val = request.headers.get(h);
      if (val) headers.set(h, val);
    }
    const clientIp = request.headers.get("CF-Connecting-IP");
    if (clientIp) headers.set("X-Awase-Real-IP", clientIp);
    if (env.PROXY_SECRET) headers.set("X-Awase-Proxy-Secret", env.PROXY_SECRET);

    const hasBody = request.method !== "GET" && request.method !== "HEAD";
    const upstream = await fetch(targetUrl, {
      method: request.method,
      headers,
      body: hasBody ? request.body : undefined,
    });

    const respHeaders = new Headers(upstream.headers);
    for (const [k, v] of Object.entries(corsHeaders())) {
      respHeaders.set(k, v);
    }
    respHeaders.set("Cache-Control", "no-store");

    return new Response(upstream.body, {
      status: upstream.status,
      headers: respHeaders,
    });
  },
};
