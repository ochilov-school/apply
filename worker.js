// Ochilov School — Cloudflare Worker (D1 bazasi bilan)
// Kerak: D1 binding nomi "DB", Secret nomi "ADMIN_PASSWORD"

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization",
};
const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "Content-Type": "application/json", ...CORS },
  });

const STATUSES = ["new", "contacted", "accepted", "rejected"];
const cut = (v, n) => String(v == null ? "" : v).trim().slice(0, n);

async function ensureTable(env) {
  await env.DB.prepare(
    "CREATE TABLE IF NOT EXISTS applications (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT, phone TEXT, age TEXT, region TEXT, german TEXT, english TEXT, letter TEXT, status TEXT DEFAULT 'new', note TEXT DEFAULT '', createdAt INTEGER)"
  ).run();
}

function authorized(request, env) {
  const h = request.headers.get("Authorization") || "";
  const given = h.startsWith("Bearer ") ? h.slice(7) : "";
  const real = env.ADMIN_PASSWORD || "";
  if (!real || given.length !== real.length) return false;
  let diff = 0;
  for (let i = 0; i < real.length; i++) diff |= given.charCodeAt(i) ^ real.charCodeAt(i);
  return diff === 0;
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") return new Response(null, { headers: CORS });
    const url = new URL(request.url);
    const path = url.pathname;

    try {
      await ensureTable(env);

      // 1) Ariza yuborish (hamma uchun ochiq)
      if (path === "/apply" && request.method === "POST") {
        const d = await request.json().catch(() => null);
        if (!d) return json({ error: "bad" }, 400);
        if (d.website) return json({ ok: true }); // spam tuzog'i
        const a = {
          name: cut(d.name, 100),
          phone: cut(d.phone, 30),
          age: cut(d.age, 3),
          region: cut(d.region, 60),
          german: cut(d.german, 40),
          english: cut(d.english, 40),
          letter: cut(d.letter, 3000),
        };
        if (a.name.length < 3 || a.phone.replace(/\D/g, "").length < 9 || !a.letter)
          return json({ error: "invalid" }, 400);
        await env.DB.prepare(
          "INSERT INTO applications (name,phone,age,region,german,english,letter,status,note,createdAt) VALUES (?,?,?,?,?,?,?,'new','',?)"
        )
          .bind(a.name, a.phone, a.age, a.region, a.german, a.english, a.letter, Date.now())
          .run();
        return json({ ok: true });
      }

      // Pastdagilar faqat parol bilan
      if (path.startsWith("/admin/")) {
        if (!authorized(request, env)) {
          await new Promise((r) => setTimeout(r, 800));
          return json({ error: "unauthorized" }, 401);
        }

        if (path === "/admin/list" && request.method === "GET") {
          const { results } = await env.DB.prepare(
            "SELECT * FROM applications ORDER BY createdAt DESC LIMIT 2000"
          ).all();
          return json({ items: results });
        }

        if (path === "/admin/update" && request.method === "POST") {
          const d = await request.json();
          const id = Number(d.id);
          if (!id) return json({ error: "bad" }, 400);
          if (d.status !== undefined) {
            if (!STATUSES.includes(d.status)) return json({ error: "bad" }, 400);
            await env.DB.prepare("UPDATE applications SET status=? WHERE id=?").bind(d.status, id).run();
          }
          if (d.note !== undefined) {
            await env.DB.prepare("UPDATE applications SET note=? WHERE id=?").bind(cut(d.note, 500), id).run();
          }
          return json({ ok: true });
        }

        if (path === "/admin/delete" && request.method === "POST") {
          const d = await request.json();
          const id = Number(d.id);
          if (!id) return json({ error: "bad" }, 400);
          await env.DB.prepare("DELETE FROM applications WHERE id=?").bind(id).run();
          return json({ ok: true });
        }
      }

      return json({ error: "not_found" }, 404);
    } catch (e) {
      return json({ error: "server", message: String(e && e.message ? e.message : e) }, 500);
    }
  },
};
