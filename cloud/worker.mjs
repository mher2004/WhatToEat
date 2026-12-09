import { whatsapp } from "./whatsapp.mjs";
const budgets = [1000, 1500, 2000, 2500, 3000, 4000, 5000, 7000];
const meals = {a: "Նախաճաշ, ճաշ և ընթրիք", ld: "Ճաշ և ընթրիք", l: "Միայն ճաշ", d: "Միայն ընթրիք"};
const button = (text, callback_data) => ({text, callback_data});
const restart = [button("Նոր ճաշացանկ", "start")];

function pairs(buttons) {
  const rows = [];
  for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2));
  return rows;
}

async function asset(env, path) {
  const result = await env.ASSETS.fetch(new Request("https://assets.local/" + path + ".json"));
  if (!result.ok) throw new Error("Menu snapshot unavailable");
  return result.json();
}

async function telegram(env, method, payload) {
  const response = await fetch("https://api.telegram.org/bot" + env.BOT_TOKEN + "/" + method, {
    method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify(payload)
  });
  const data = await response.json();
  if (data.ok || (method === "editMessageText" && data.description?.includes("message is not modified"))) return;
  // A delayed button acknowledgement may expire while Telegram retries an update.
  if (method === "answerCallbackQuery" && data.error_code === 400) return;
  // Telegram may replay an update after the user blocked the bot or removed a message.
  if (data.error_code === 403 || (method === "editMessageText" && data.description?.includes("message to edit not found"))) return;
  throw new Error("Telegram rejected " + method + " (" + data.error_code + ")");
}

async function handle(env, update) {
  const cb = update.callback_query;
  const msg = cb ? cb.message : update.message;
  if (!msg || (!cb && typeof msg.text !== "string")) return;
  const user = cb?.from?.id ?? msg.from?.id;
  if (!user) return;
  if (cb) await telegram(env, "answerCallbackQuery", {callback_query_id: cb.id});
  const show = (text, rows) => telegram(env, cb ? "editMessageText" : "sendMessage", {
    chat_id: msg.chat.id, ...(cb ? {message_id: msg.message_id} : {}),
    text, reply_markup: {inline_keyboard:rows}
  });
  return menu(env, user, update.update_id, msg.text || "", cb?.data, show);
}

async function menu(env, user, updateId, text, choice, show) {
  const peopleMenu = () => show("Քանի՞ հոգու համար ենք պատրաստում։",
    pairs([1,2,3,4,5,6].map(n => button(n + " հոգի", "p:" + n))));
  if (!choice && (/^\/help\b/.test(text) || text.includes("Ինչպե՞ս"))) {
    return show("Ընտրեք մարդկանց թիվը, ուտեստներն ու ընդհանուր բյուջեն։ Բյուջեն վերաբերում է օգտագործվող մթերքին։ Ամբողջ փաթեթներ գնելիս վճարումը կարող է ավելի մեծ լինել։", [restart]);
  }
  if (!choice || choice === "start") return peopleMenu();
  const [action, p, m, b, version, page, option, dish] = choice.split(":");
  if (!/^[1-6]$/.test(p)) return peopleMenu();
  if (action === "p") return show("Ո՞ր ուտեստներն ենք պլանավորում։",
    Object.entries(meals).map(([k,v]) => [button(v, ["m",p,k].join(":"))]));
  if (!Object.hasOwn(meals, m)) return peopleMenu();
  const budgetRows = pairs(budgets.map(n => button(n + " ֏", ["b",p,m,n].join(":"))));
  if (action === "m") return show(p + " հոգի · " + meals[m] + "\nԸնտրեք ընդհանուր բյուջեն։", budgetRows);
  if (!budgets.map(String).includes(b)) return peopleMenu();
  const key = [p,m,b].join("-");
  const snapshot = await asset(env, "version");
  let round = Number(page);
  if (action === "b") {
    const count = await asset(env, key + "/index");
    if (!count) return show("Այս բյուջեով ամբողջական ճաշացանկ չգտնվեց։ Փորձեք այլ բյուջե։", budgetRows);
    const row = await env.DB.prepare(`
      INSERT INTO rotations (owner, preset, last_update, turn) VALUES (?, ?, ?, 0)
      ON CONFLICT(owner,preset) DO UPDATE SET
        turn = rotations.turn + (excluded.last_update <> rotations.last_update),
        last_update = excluded.last_update
      RETURNING turn`).bind(String(user),key,updateId).first();
    round = row.turn % count;
  } else if (version !== snapshot.id || !/^\d{1,2}$/.test(page) || round > 31) {
    return show("Ցանկը թարմացվել է։ Կազմեք նոր ճաշացանկ։", [restart]);
  }
  const options = await asset(env, key + "/" + round);
  const base = [p,m,b,snapshot.id,round].join(":");
  const link = (action, i, j) => [action,base,i,j].filter(x => x !== undefined).join(":");
  const back = [button("Բոլոր տարբերակները", "v:" + base)];
  if (action === "b" || action === "v") {
    const rows = options.map((_,i) => [button("📖 Բաղադրատոմս " + (i+1), link("r",i,0)),
      button("🛒 Գնումներ " + (i+1), link("s",i))]);
    rows.push([button("🔀 Այլ առաջարկներ", ["b",p,m,b].join(":"))], restart);
    const title = p + " հոգի · " + meals[m] + " · " + b + " ֏";
    return show([title, ...options.map((o,i) => (i+1) + ". " + o.summary), "Գների ամսաթիվ՝ " + snapshot.date.slice(0,10)].join("\n\n"), rows);
  }
  if (!/^[0-2]$/.test(option) || !options[Number(option)]) return peopleMenu();
  const selected = options[Number(option)];
  if (action === "s") return show(selected.shop, [[button("📖 Բաղադրատոմս",link("r",option,0))], back, restart]);
  if (action !== "r" || !/^[0-2]$/.test(dish) || !selected.ids[Number(dish)]) return peopleMenu();
  const recipe = await asset(env, "recipes/" + p + "/" + selected.ids[Number(dish)]);
  const navigation = selected.ids.map((_, j) => button("Ուտեստ " + (j+1),link("r",option,j)));
  return show(recipe, [navigation,[button("🛒 Գնումներ",link("s",option))],back,restart]);
}

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname === "/whatsapp") return whatsapp(request, env, menu);
    if (new URL(request.url).pathname !== "/telegram" || request.method !== "POST") {
      return new Response("Not found", {status:404});
    }
    if (!env.WEBHOOK_SECRET || request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.WEBHOOK_SECRET) {
      return new Response("Forbidden", {status:403});
    }
    await handle(env, await request.json());
    return new Response("ok");
  }
};
