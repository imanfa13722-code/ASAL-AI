#
export default {
  async fetch(request) {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: cors });
    }

    const url = new URL(request.url);

    if (url.pathname === "/") {
      return Response.json({
        name: "ASAL AI",
        status: "online",
        search: "/search?q=سلام"
      }, { headers: cors });
    }

    if (url.pathname === "/search") {
      const q = url.searchParams.get("q");

      if (!q) {
        return Response.json({
          error: "لطفاً عبارت جست‌وجو را وارد کن"
        }, { status: 400, headers: cors });
      }

      try {
        const api = new URL(
          "https://fa.wikipedia.org/w/api.php"
        );

        api.searchParams.set("action", "query");
        api.searchParams.set("list", "search");
        api.searchParams.set("srsearch", q);
        api.searchParams.set("srlimit", "5");
        api.searchParams.set("format", "json");
        api.searchParams.set("utf8", "1");

        const response = await fetch(api, {
          headers: {
            "User-Agent": "ASAL-AI/1.0"
          }
        });

        if (!response.ok) {
          throw new Error("Search service unavailable");
        }

        const data = await response.json();

        const results = data.query.search.map(item => ({
          title: item.title,
          description: item.snippet.replace(/<[^>]*>/g, ""),
          link: "https://fa.wikipedia.org/?curid=" + item.pageid
        }));

        return Response.json({
          engine: "ASAL AI Search",
          query: q,
          count: results.length,
          results
        }, { headers: cors });

      } catch (error) {
        return Response.json({
          error: "خطا در اتصال به موتور جست‌وجو"
        }, { status: 500, headers: cors });
      }
    }

    return Response.json({
      error: "مسیر پیدا نشد"
    }, { status: 404, headers: cors });
  }
};
 ASAL-AI
