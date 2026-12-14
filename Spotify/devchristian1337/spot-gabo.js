// Adapted from devchristian1337/loon-plugins (MIT, see LICENSE).
// Quantumult X script-echo-response expects the response object directly.
$done({
  status: "HTTP/1.1 200 OK",
  headers: {
    "Cache-Control": "no-cache",
    "Content-Length": "0"
  },
  body: ""
});
