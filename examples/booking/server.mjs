// Standalone example app. Bookings belong to this process, not the browser.
import { createServer } from "node:http";

const bookings = [];
const page = `<!doctype html>
<html lang="ja">
<meta charset="utf-8">
<title>予約一覧</title>
<form method="post" action="/api/bookings">
  <label>予約名 <input name="title" required></label>
  <button>登録</button>
</form>
<p id="visit"></p>
<ul></ul>
<script>
  document.querySelector("#visit").textContent = localStorage.seen ? "再訪" : "初回";
  localStorage.seen = "yes";
  fetch("/api/bookings").then(r => r.json()).then(titles => {
    for (const title of titles) {
      const item = document.createElement("li");
      item.textContent = title;
      document.querySelector("ul").append(item);
    }
  });
</script>
</html>`;

const server = createServer(async (req, res) => {
  if (req.url === "/api/bookings" && req.method === "POST") {
    let body = "";
    for await (const chunk of req.setEncoding("utf8")) body += chunk;
    const title = new URLSearchParams(body).get("title")?.trim();
    if (!title) return res.writeHead(400).end();
    if (!bookings.includes(title)) bookings.push(title);
    return res.writeHead(303, { Location: "/bookings" }).end();
  }
  if (req.url === "/api/bookings" && req.method === "GET") {
    return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(bookings));
  }
  if (req.url === "/" || req.url === "/bookings") {
    return res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(page);
  }
  res.writeHead(404).end();
});

server.listen(0, "127.0.0.1", () => {
  console.log("http://127.0.0.1:" + server.address().port);
});
