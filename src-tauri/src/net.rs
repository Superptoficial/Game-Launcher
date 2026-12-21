//! Online lookups: Steam store/news/achievements, SteamGridDB art, CheapShark prices.
use serde_json::{json, Value};
use urlencoding::encode;

fn client() -> reqwest::Client {
    reqwest::Client::builder()
        .user_agent("GameLauncher/0.2")
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .expect("http client")
}

async fn get_json(url: &str, bearer: Option<&str>) -> Result<Value, String> {
    let mut req = client().get(url);
    if let Some(key) = bearer {
        req = req.bearer_auth(key);
    }
    let res = req.send().await.map_err(|e| e.to_string())?;
    if !res.status().is_success() {
        return Err(format!("HTTP {}", res.status().as_u16()));
    }
    res.json().await.map_err(|e| e.to_string())
}

pub async fn steam_details(app_id: &str) -> Result<Value, String> {
    let json = get_json(&format!("https://store.steampowered.com/api/appdetails?appids={app_id}&l=english"), None).await?;
    let entry = &json[app_id];
    if entry["success"].as_bool() != Some(true) {
        return Err("No store page for this game".into());
    }
    Ok(entry["data"].clone())
}

fn normalize(s: &str) -> String {
    s.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect()
}

/// Finds a game's Steam app id by name (used for store info on non-Steam games).
pub async fn find_steam_app(name: &str) -> Result<Option<String>, String> {
    let json = get_json(&format!("https://store.steampowered.com/api/storesearch/?term={}&l=english&cc=US", encode(name)), None).await?;
    let items = json["items"].as_array().cloned().unwrap_or_default();
    let want = normalize(name);
    let pick = items.iter().find(|i| i["name"].as_str().map(normalize) == Some(want.clone())).or_else(|| items.first());
    Ok(pick.and_then(|i| i["id"].as_u64()).map(|id| id.to_string()))
}

pub async fn steam_news(app_id: &str) -> Result<Value, String> {
    let json = get_json(&format!("https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid={app_id}&count=6&maxlength=300&format=json"), None).await?;
    let items: Vec<Value> = json["appnews"]["newsitems"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .map(|n| json!({ "title": n["title"], "url": n["url"], "date": n["date"], "contents": n["contents"], "feed": n["feedlabel"] }))
        .collect();
    Ok(Value::Array(items))
}

pub async fn achievements(app_id: &str, key: &str, steam_id: &str) -> Result<Value, String> {
    let schema = get_json(&format!("https://api.steampowered.com/ISteamUserStats/GetSchemaForGame/v2/?key={key}&appid={app_id}&l=english"), None).await?;
    let defs = schema["game"]["availableGameStats"]["achievements"].as_array().cloned().unwrap_or_default();
    if defs.is_empty() {
        return Ok(Value::Array(vec![]));
    }
    let player = get_json(&format!("https://api.steampowered.com/ISteamUserStats/GetPlayerAchievements/v1/?key={key}&steamid={steam_id}&appid={app_id}"), None)
        .await
        .map_err(|e| if e.contains("403") { "Your Steam profile's game details must be public".to_string() } else { e })?;
    let mine = player["playerstats"]["achievements"].as_array().cloned().unwrap_or_default();
    let list = defs
        .iter()
        .map(|d| {
            let api = d["name"].as_str().unwrap_or_default();
            let me = mine.iter().find(|m| m["apiname"].as_str() == Some(api));
            let done = me.map(|m| m["achieved"].as_i64() == Some(1)).unwrap_or(false);
            json!({
                "name": d["displayName"],
                "description": d["description"],
                "icon": if done { d["icon"].clone() } else { d["icongray"].clone() },
                "achieved": done,
                "unlocked": me.map(|m| m["unlocktime"].clone()).unwrap_or(Value::Null),
            })
        })
        .collect();
    Ok(Value::Array(list))
}

// ---------- SteamGridDB ----------

pub async fn sgdb_search(name: &str, key: &str) -> Result<Value, String> {
    let json = get_json(&format!("https://www.steamgriddb.com/api/v2/search/autocomplete/{}", encode(name)), Some(key)).await?;
    let list: Vec<Value> = json["data"].as_array().cloned().unwrap_or_default().into_iter().take(8).map(|g| json!({ "id": g["id"], "name": g["name"] })).collect();
    Ok(Value::Array(list))
}

/// `kind` is grids, heroes or logos. `steam_app` uses the Steam app id instead of a SteamGridDB id.
pub async fn sgdb_images(kind: &str, id: &str, steam_app: bool, key: &str) -> Result<Vec<String>, String> {
    if !["grids", "heroes", "logos"].contains(&kind) {
        return Err("Bad art type".into());
    }
    let platform = if steam_app { "steam" } else { "game" };
    let dims = if kind == "grids" { "?dimensions=600x900" } else { "" };
    let json = get_json(&format!("https://www.steamgriddb.com/api/v2/{kind}/{platform}/{id}{dims}"), Some(key)).await?;
    Ok(json["data"].as_array().cloned().unwrap_or_default().iter().filter_map(|i| i["url"].as_str().map(String::from)).take(30).collect())
}

// ---------- CheapShark (prices across Steam, Epic, GOG, etc.) ----------

pub async fn deal_search(title: &str) -> Result<Value, String> {
    let json = get_json(&format!("https://www.cheapshark.com/api/1.0/games?title={}&limit=12", encode(title)), None).await?;
    let list: Vec<Value> = json
        .as_array()
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .map(|g| json!({ "id": g["gameID"], "title": g["external"], "thumb": g["thumb"], "cheapest": g["cheapest"] }))
        .collect();
    Ok(Value::Array(list))
}

pub struct Price {
    pub price: f64,
    pub retail: f64,
    pub store: String,
    pub deal_id: String,
}

async fn stores() -> Value {
    get_json("https://www.cheapshark.com/api/1.0/stores", None).await.unwrap_or(Value::Null)
}

fn store_name(stores: &Value, sid: &str) -> String {
    stores.as_array().and_then(|a| a.iter().find(|s| s["storeID"].as_str() == Some(sid))).and_then(|s| s["storeName"].as_str()).unwrap_or("Store").to_string()
}

fn num(v: &Value) -> f64 {
    v.as_str().and_then(|s| s.parse::<f64>().ok()).or_else(|| v.as_f64()).unwrap_or(f64::MAX)
}

/// Every shop's current price for one game, like a key-shop comparison.
pub async fn game_deals(steam_app: Option<&str>, title: &str) -> Result<Value, String> {
    let search = match steam_app {
        Some(id) => get_json(&format!("https://www.cheapshark.com/api/1.0/games?steamAppID={id}"), None).await?,
        None => Value::Null,
    };
    let mut hit = search.as_array().and_then(|a| a.first().cloned());
    if hit.is_none() {
        let by_name = get_json(&format!("https://www.cheapshark.com/api/1.0/games?title={}&limit=5", encode(title)), None).await?;
        let want = normalize(title);
        let list = by_name.as_array().cloned().unwrap_or_default();
        hit = list.iter().find(|g| g["external"].as_str().map(normalize) == Some(want.clone())).cloned();
    }
    let Some(hit) = hit else { return Ok(Value::Null) };
    deals_for_id(hit["gameID"].as_str().unwrap_or_default()).await
}

pub async fn deals_for_id(id: &str) -> Result<Value, String> {
    if id.is_empty() || !id.chars().all(|c| c.is_ascii_digit()) {
        return Err("Bad game id".into());
    }
    let (info, stores) = (get_json(&format!("https://www.cheapshark.com/api/1.0/games?id={id}"), None).await?, stores().await);
    let mut deals: Vec<Value> = info["deals"]
        .as_array()
        .cloned()
        .unwrap_or_default()
        .iter()
        .map(|d| json!({
            "store": store_name(&stores, d["storeID"].as_str().unwrap_or_default()),
            "price": num(&d["price"]), "retail": num(&d["retailPrice"]), "savings": num(&d["savings"]),
            "url": format!("https://www.cheapshark.com/redirect?dealID={}", d["dealID"].as_str().unwrap_or_default()),
        }))
        .collect();
    deals.sort_by(|a, b| a["price"].as_f64().unwrap_or(0.0).total_cmp(&b["price"].as_f64().unwrap_or(0.0)));
    Ok(json!({
        "id": id, "title": info["info"]["title"], "thumb": info["info"]["thumb"],
        "lowest_ever": num(&info["cheapestPriceEver"]["price"]), "lowest_ever_date": info["cheapestPriceEver"]["date"],
        "deals": deals,
    }))
}

pub async fn best_prices(ids: &[String]) -> Result<Vec<(String, Price)>, String> {
    if ids.is_empty() {
        return Ok(vec![]);
    }
    let stores = stores().await;
    let store_name = |sid: &str| store_name(&stores, sid);
    let json = get_json(&format!("https://www.cheapshark.com/api/1.0/games?ids={}", ids.join(",")), None).await?;
    let mut out = Vec::new();
    for id in ids {
        let deals = json[id]["deals"].as_array().cloned().unwrap_or_default();
        if let Some(best) = deals.iter().min_by(|a, b| num(&a["price"]).total_cmp(&num(&b["price"]))) {
            out.push((
                id.clone(),
                Price {
                    price: num(&best["price"]),
                    retail: num(&best["retailPrice"]),
                    store: store_name(best["storeID"].as_str().unwrap_or_default()),
                    deal_id: best["dealID"].as_str().unwrap_or_default().to_string(),
                },
            ));
        }
    }
    Ok(out)
}

// ---------------- Free games (GamerPower) ----------------

pub async fn free_games() -> Result<Value, String> {
    // Several platforms at once need the /filter endpoint; /giveaways only takes one.
    let json = get_json("https://www.gamerpower.com/api/filter?platform=epic-games-store.steam.gog&type=game", None).await?;
    if !json.is_array() {
        // GamerPower answers with an object (status 201) when there are no giveaways.
        return Ok(Value::Array(vec![]));
    }
    let list: Vec<Value> = json
        .as_array()
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .map(|g| json!({
            "id": g["id"], "title": g["title"], "image": g["image"], "worth": g["worth"],
            "platforms": g["platforms"], "end": g["end_date"], "url": g["open_giveaway_url"], "description": g["description"],
        }))
        .collect();
    Ok(Value::Array(list))
}

// ---------------- Steam friends ----------------

pub async fn steam_friends(key: &str, steam_id: &str) -> Result<Value, String> {
    let friends = get_json(&format!("https://api.steampowered.com/ISteamUser/GetFriendList/v1/?key={key}&steamid={steam_id}&relationship=friend"), None)
        .await
        .map_err(|e| if e.contains("401") || e.contains("403") { "Your Steam friends list must be public".to_string() } else { e })?;
    let ids: Vec<String> = friends["friendslist"]["friends"].as_array().cloned().unwrap_or_default().iter().filter_map(|f| f["steamid"].as_str().map(String::from)).collect();
    let mut out = Vec::new();
    for chunk in ids.chunks(100) {
        let json = get_json(&format!("https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?key={key}&steamids={}", chunk.join(",")), None).await?;
        for p in json["response"]["players"].as_array().cloned().unwrap_or_default() {
            out.push(json!({
                "id": p["steamid"], "name": p["personaname"], "avatar": p["avatarmedium"], "state": p["personastate"],
                "game": p["gameextrainfo"], "game_id": p["gameid"], "last_online": p["lastlogoff"], "url": p["profileurl"],
            }));
        }
    }
    Ok(Value::Array(out))
}

// ---------------- Service status ----------------

async fn statuspage(name: &str, url: &str, page: &str) -> Value {
    match get_json(url, None).await {
        Ok(v) => {
            let ind = v["status"]["indicator"].as_str().unwrap_or("unknown");
            let level = match ind { "none" => "good", "minor" => "minor", "major" | "critical" => "major", _ => "unknown" };
            json!({ "name": name, "level": level, "text": v["status"]["description"], "page": page })
        }
        Err(_) => json!({ "name": name, "level": "unknown", "text": "Couldn't check", "page": page }),
    }
}

async fn steam_status() -> Value {
    let page = "https://steamstat.us";
    let Ok(v) = get_json("https://crowbar.steamstat.us/gravity.json", None).await else {
        return json!({ "name": "Steam", "level": "unknown", "text": "Couldn't check", "page": page });
    };
    // Each service is [id, status, text]; status is good / minor / major.
    let services = v["services"].as_array().cloned().unwrap_or_default();
    let watch = ["store", "community", "webapi", "cms"];
    let mut level = "good";
    let mut bad = Vec::new();
    for s in services.iter().filter_map(|s| s.as_array()) {
        let id = s.first().and_then(|x| x.as_str()).unwrap_or_default();
        let st = s.get(1).and_then(|x| x.as_str()).unwrap_or("good");
        if watch.contains(&id) && st != "good" {
            bad.push(id.to_string());
            if st == "major" { level = "major"; } else if level == "good" { level = "minor"; }
        }
    }
    let text = if services.is_empty() { "Couldn't check".to_string() } else if bad.is_empty() { "All systems normal".into() } else { format!("Problems: {}", bad.join(", ")) };
    json!({ "name": "Steam", "level": if services.is_empty() { "unknown" } else { level }, "text": text, "page": page })
}

pub async fn server_status() -> Value {
    let (steam, epic, discord) = (
        steam_status(),
        statuspage("Epic Games", "https://status.epicgames.com/api/v2/status.json", "https://status.epicgames.com"),
        statuspage("Discord", "https://discordstatus.com/api/v2/status.json", "https://discordstatus.com"),
    );
    let (a, b, c) = (steam.await, epic.await, discord.await);
    Value::Array(vec![a, b, c])
}
