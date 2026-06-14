const http = require("http");
const server = http.createServer((req, res) => {
  let body = "";
  req.on("data", chunk => { body += chunk; });
  req.on("end", () => {
    console.log("=== WEBHOOK RECEIVED ===");
    console.log("Method:", req.method);
    console.log("URL:", req.url);
    console.log("Headers:", JSON.stringify(req.headers));
    console.log("Body:", body);
    console.log("=========================");
    res.writeHead(200, {"Content-Type": "application/json"});
    res.end('{"status":"ok"}');
  });
});
server.listen(9999, () => { console.log("Listener on :9999"); process.stdout.write("READY\n"); });
