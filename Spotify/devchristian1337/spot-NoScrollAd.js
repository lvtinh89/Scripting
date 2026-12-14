// Adapted for Quantumult X from https://raw.githubusercontent.com/devchristian1337/loon-plugins/b887f0db834cd91412dfbc69f7e09ff1f1a0bc1c/Scripts/Spotify/spot-NoScrollAd.js
// Removes the ad block from the Spotify scroll feed (scrollsita/v*/scroll/spotify).
// The response is a protobuf whose field 30 carries the ad block. The field is not
// deleted but renumbered to an unknown field (1000), so the client skips it and the rest
// of the message is kept intact. The message is parsed properly (top level and nested
// messages up to depth 3). All ad blocks in the first matching message are renamed
// and every enclosing length is recomputed. Anything unexpected passes through unchanged.

const AD_FIELD = 30;
const UNKNOWN_FIELD = 1000;
const MAX_DEPTH = 3;

function readVarint(buf, pos) {
  let value = 0;
  let shift = 0;
  for (;;) {
    if (pos >= buf.length) throw new Error("truncated varint");
    const byte = buf[pos++];
    value += (byte & 0x7f) * Math.pow(2, shift);
    if ((byte & 0x80) === 0) return { value, pos };
    shift += 7;
  }
}

function writeVarint(value) {
  const out = [];
  while (value >= 0x80) {
    out.push((value % 0x80) | 0x80);
    value = Math.floor(value / 0x80);
  }
  out.push(value);
  return out;
}

function concat(parts) {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

// Parses one protobuf message into its fields (raw bytes of each field are kept).
function parseFields(buf) {
  const fields = [];
  let pos = 0;
  while (pos < buf.length) {
    const start = pos;
    const key = readVarint(buf, pos);
    const no = Math.floor(key.value / 8);
    const wire = key.value % 8;
    pos = key.pos;
    let payloadStart = -1;
    let payloadEnd = -1;
    if (wire === 0) pos = readVarint(buf, pos).pos;
    else if (wire === 1) pos += 8;
    else if (wire === 5) pos += 4;
    else if (wire === 2) {
      const len = readVarint(buf, pos);
      payloadStart = len.pos;
      payloadEnd = len.pos + len.value;
      pos = payloadEnd;
    } else throw new Error("unsupported wire type " + wire);
    if (pos > buf.length) throw new Error("truncated field");
    fields.push({ no, wire, raw: buf.subarray(start, pos), payloadStart, payloadEnd });
  }
  return fields;
}

function wrap(no, payload) {
  return concat([Uint8Array.from(writeVarint(no * 8 + 2)), Uint8Array.from(writeVarint(payload.length)), payload]);
}

// Returns the rebuilt message with matching ad fields renamed, or null if absent.
function renameAdFields(buf, depth) {
  const fields = parseFields(buf);
  if (fields.some((field) => field.wire === 2 && field.no === AD_FIELD)) {
    return concat(fields.map((field) => {
      if (field.wire !== 2 || field.no !== AD_FIELD) return field.raw;
      return wrap(UNKNOWN_FIELD, buf.subarray(field.payloadStart, field.payloadEnd));
    }));
  }
  if (depth >= MAX_DEPTH) return null;
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i];
    if (f.wire !== 2) continue;
    const payload = buf.subarray(f.payloadStart, f.payloadEnd);
    let inner;
    try {
      inner = renameAdFields(payload, depth + 1);
    } catch (e) {
      continue; // the payload is not a message (string or bytes)
    }
    if (inner) {
      const parts = fields.map((g, j) => (j === i ? wrap(f.no, inner) : g.raw));
      return concat(parts);
    }
  }
  return null;
}

try {
  const body = $response.bodyBytes;
  if (!(body instanceof ArrayBuffer)) {
    throw new Error("Binary response body unavailable");
  }
  const bytes = new Uint8Array(body);
  const out = renameAdFields(bytes, 0);
  if (out) {
    console.log("Spotify scroll: ad blocks hidden");
    $done({ bodyBytes: out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) });
  } else {
    console.log("Spotify scroll: no ad block found");
    $done({});
  }
} catch (e) {
  console.log(`Spotify scroll: response left unchanged (${e})`);
  $done({});
}
