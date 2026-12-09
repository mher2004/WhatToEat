const encode = new TextEncoder();

async function signed(env, req, bytes) {
  const sig = req.headers.get("X-Hub-Signature-256") || "";
  if (!/^sha256=[\da-f]{64}$/i.test(sig) || !env.WA_APP_SECRET) return false;
  const key = await crypto.subtle.importKey("raw", encode.encode(env.WA_APP_SECRET),
    {name:"HMAC", hash:"SHA-256"}, false, ["verify"]);
  const mac = Uint8Array.from(sig.slice(7).match(/../g), x => parseInt(x,16));
  return crypto.subtle.verify("HMAC",key,mac,bytes);
}

async function send(env, to, content) {
  const version = env.WA_GRAPH_VERSION || "v25.0";
  const url = 'https://graph.facebook.com/' + version + '/' + env.WA_PHONE_ID + '/messages';
  const response = await fetch(url, {method:"POST", headers:{
    Authorization:"Bearer " + env.WA_TOKEN, "Content-Type":"application/json"
  }, body:JSON.stringify({messaging_product:"whatsapp",to,...content})});
  if (!response.ok) {
    const {error} = await response.json().catch(() => ({}));
    throw new Error("WhatsApp send failed: HTTP " + response.status + " Meta code " + (error?.code || "unknown"));
  }
}

async function display(env, to, text, keyboard) {
  const rows = keyboard.flat().map(b => ({id:b.callback_data,title:Array.from(b.text).slice(0,24).join("")}));
  let body = text;
  if (body.length > 1024) {
    await send(env,to,{type:"text",text:{body}});
    body = "Ընտրեք հաջորդ քայլը։";
  }
  await send(env,to,{type:"interactive",interactive:{type:"list",body:{text:body},
    action:{button:"Ընտրել",sections:[{rows}]}}});
}

async function receive(env, msg, menu) {
  if (!msg.from || !msg.id || !["text","interactive"].includes(msg.type)) return;
  const lease = crypto.randomUUID();
  const acquired = await env.DB.prepare(`
    INSERT INTO wa_delivery(id,lease,expires) VALUES(?,?,unixepoch()+90)
    ON CONFLICT(id) DO UPDATE SET lease=excluded.lease,expires=excluded.expires
    WHERE wa_delivery.done=0 AND wa_delivery.expires<=unixepoch()
    RETURNING id`).bind(msg.id,lease).first();
  if (!acquired) {
    const previous = await env.DB.prepare("SELECT done FROM wa_delivery WHERE id=?").bind(msg.id).first();
    if (previous?.done) return;
    throw new Error("WhatsApp message is being processed");
  }
  try {
    await menu(env, "wa:"+msg.from, msg.id, msg.text?.body || "",
      msg.interactive?.list_reply?.id, (body,rows) => display(env,msg.from,body,rows));
    await env.DB.prepare("UPDATE wa_delivery SET done=1,expires=unixepoch()+691200 WHERE id=? AND lease=?")
      .bind(msg.id,lease).run();
  } catch (err) {
    await env.DB.prepare("DELETE FROM wa_delivery WHERE id=? AND lease=? AND done=0").bind(msg.id,lease).run();
    throw err;
  }
}

export async function whatsapp(req,env,menu) {
  if (req.method === "GET") {
    const q = new URL(req.url).searchParams;
    if (env.WA_VERIFY_TOKEN && q.get("hub.mode")==="subscribe" &&
        q.get("hub.verify_token")===env.WA_VERIFY_TOKEN && q.has("hub.challenge")) {
      return new Response(q.get("hub.challenge"));
    }
    return new Response("Forbidden",{status:403});
  }
  if (req.method!=="POST") return new Response("Method not allowed",{status:405});
  const bytes = await req.arrayBuffer();
  if (!await signed(env,req,bytes)) return new Response("Forbidden",{status:403});
  const payload = JSON.parse(new TextDecoder().decode(bytes));
  for (const entry of payload.entry || []) {
    for (const change of entry.changes || []) {
      const value = change.value;
      if (change.field!=="messages" || !env.WA_PHONE_ID || value?.metadata?.phone_number_id!==env.WA_PHONE_ID) continue;
      for (const msg of value.messages || []) await receive(env,msg,menu);
    }
  }
  if (Math.random()<0.02) await env.DB.prepare("DELETE FROM wa_delivery WHERE id IN (SELECT id FROM wa_delivery WHERE expires<unixepoch()-86400 LIMIT 100)").run();
  return new Response("ok");
}
