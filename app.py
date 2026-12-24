"""螺旋登山 — Flask 後端。

多名玩家輪流擲骰子，沿 84 格螺旋山路登山：
- 踩到陷阱扣一條命並摔回山脚。
- 落點遇到其他玩家時額外前進一格。
- 生命耗尽或登頂即退出計時；剩餘玩家決出勝負。
"""

from flask import Flask, jsonify, render_template, request, make_response
import random
import uuid

app = Flask(__name__)

# ---- 遊戲常數 ----
PATH_LENGTH = 84            # 螺旋山路總格數
INITIAL_LIVES = 3
INITIAL_TRAPS = 4
START_POSITION = 0
END_POSITION = PATH_LENGTH - 1
ENCOUNTER_BONUS_STEP = 1    # 遇到其他玩家時額外走的格數
MAX_MESSAGES = 9
MIN_PLAYERS_TO_START = 2

# ---- 全域狀態 ----
game_data = {}
player_cookies = {}         # cookie -> player_id
reset_requests = set()      # 已同意重置的玩家


def add_message(cn, en=""):
    msg = cn + (f" ({en})" if en else "")
    game_data["message_log"].append(msg)
    if len(game_data["message_log"]) > MAX_MESSAGES:
        game_data["message_log"] = game_data["message_log"][-MAX_MESSAGES:]


def make_player(pid):
    return {
        "id": pid,
        "name": f"玩家 {pid}",
        "position": START_POSITION,
        "lives": INITIAL_LIVES,
        "finished": False,
        "finish_turn": None,
        "encounters": 0,
        "is_ready": False,
    }


def generate_traps(n):
    possible = list(range(START_POSITION + 1, END_POSITION))
    return set(random.sample(possible, min(n, len(possible))))


def reset_game_state():
    game_data["players"] = {pid: make_player(pid) for pid in sorted(player_cookies.values())}
    game_data["traps"] = generate_traps(INITIAL_TRAPS)
    game_data["turn_count"] = 1
    game_data["current_player_id"] = min(game_data["players"]) if game_data["players"] else None
    game_data["message_log"] = ["遊戲已重置！等待玩家準備..."]
    game_data["game_over"] = False
    game_data["game_started"] = False
    game_data["event_seq"] = 0
    game_data["last_event"] = None
    reset_requests.clear()


def serialize():
    data = dict(game_data)
    data["traps"] = sorted(game_data.get("traps", []))
    data["path_length"] = PATH_LENGTH
    data["end_position"] = END_POSITION
    return data


def player_from_cookie():
    cookie = request.cookies.get("player_id")
    if cookie and cookie in player_cookies:
        return player_cookies[cookie]
    return None


# ---- 路由 ----
@app.route("/")
def home():
    return render_template("index.html")


@app.route("/join_game", methods=["POST"])
def join_game():
    cookie = request.cookies.get("player_id")
    if cookie and cookie in player_cookies:
        return jsonify({"player_id": player_cookies[cookie]})

    new_cookie = str(uuid.uuid4())
    player_id = len(player_cookies) + 1
    player_cookies[new_cookie] = player_id

    if not game_data.get("game_started", False):
        game_data.setdefault("players", {})[player_id] = make_player(player_id)
        add_message(f"新玩家 {player_id} 加入了遊戲！")

    resp = make_response(jsonify({"player_id": player_id}))
    resp.set_cookie("player_id", new_cookie, max_age=86400)
    return resp


@app.route("/get_state")
def get_state():
    if not game_data:
        return jsonify({"error": "尚未初始化"}), 500
    return jsonify(serialize())


@app.route("/get_current_player")
def get_current_player():
    if not game_data.get("game_started", False):
        return jsonify({"current_player_id": None})
    pid = game_data.get("current_player_id")
    if pid and pid in game_data["players"]:
        return jsonify({"current_player_id": pid, "name": game_data["players"][pid]["name"]})
    return jsonify({"current_player_id": None})


@app.route("/roll_dice", methods=["POST"])
def roll_dice():
    pid = player_from_cookie()
    if not pid:
        return jsonify({"error": "請先加入遊戲"}), 401
    if game_data["current_player_id"] != pid:
        return jsonify({"error": "不是你的回合"}), 400
    if game_data["game_over"]:
        return jsonify({"error": "遊戲已結束"}), 400
    if not game_data.get("game_started", False):
        return jsonify({"error": "遊戲尚未開始"}), 400

    player = game_data["players"][pid]
    if player["finished"]:
        return jsonify({"error": "你已經完成遊戲"}), 400

    # 1. 擲骰
    dice = random.randint(1, 6)
    add_message(f"{player['name']} 擲出 {dice} 點")

    # 2. 計算新位置，重複檢查是否遇到其他玩家
    from_pos = player["position"]
    new_pos = min(from_pos + dice, END_POSITION)
    encounters = []
    while True:
        met = [p["name"] for p in game_data["players"].values()
               if p["id"] != pid and p["position"] == new_pos and not p["finished"]]
        if not met:
            break
        encounters += met
        new_pos = min(new_pos + ENCOUNTER_BONUS_STEP, END_POSITION)
        player["encounters"] += 1
        add_message(f"{player['name']} 遇到 {', '.join(met)}，額外移動一格！")
        if new_pos >= END_POSITION:
            break

    player["position"] = new_pos
    add_message(f"{player['name']} 移動到位置 {new_pos}")

    # 3. 陷阱判定
    trap_hit = new_pos in game_data["traps"]
    if trap_hit:
        player["lives"] -= 1
        player["position"] = START_POSITION
        add_message(f"😱 {player['name']} 踩到陷阱，失去一條生命，摔回山腳！")
        if player["lives"] <= 0:
            player["finished"] = True
            player["finish_turn"] = game_data["turn_count"]
            add_message(f"{player['name']} 生命耗尽，退出本次登山。")

    # 4. 登頂判定
    reached_summit = (not trap_hit) and player["position"] >= END_POSITION
    if reached_summit:
        player["finished"] = True
        player["finish_turn"] = game_data["turn_count"]
        add_message(f"🏁 {player['name']} 登頂成功！")

    # 5. 勝負判定：剩餘未登頂玩家 ≤ 1 即結束
    active = [p for p in game_data["players"].values() if not p["finished"]]
    if len(active) <= 1:
        game_data["game_over"] = True
        if active:
            add_message(f"遊戲結束！{active[0]['name']} 獲勝！")
        else:
            add_message("遊戲結束！")

    # 6. 換下一位玩家
    if not game_data["game_over"]:
        ids = sorted(game_data["players"])
        idx = ids.index(pid)
        for step in range(1, len(ids) + 1):
            cand = ids[(idx + step) % len(ids)]
            if not game_data["players"][cand]["finished"]:
                game_data["current_player_id"] = cand
                add_message(f"輪到 {game_data['players'][cand]['name']} 行動")
                break

    game_data["event_seq"] += 1
    game_data["last_event"] = {
        "player_id": pid,
        "name": player["name"],
        "dice": dice,
        "from": from_pos,
        "to": player["position"],
        "trap_hit": trap_hit,
        "encounters": encounters,
        "reached_summit": reached_summit,
        "game_over": game_data["game_over"],
    }
    return jsonify(serialize())


@app.route("/set_player_name", methods=["POST"])
def set_player_name():
    pid = player_from_cookie()
    if not pid:
        return jsonify({"error": "請先加入遊戲"}), 401
    if game_data["game_over"]:
        return jsonify({"error": "遊戲已結束"}), 400
    if game_data["players"][pid]["is_ready"]:
        return jsonify({"error": "已準備的玩家不能修改名稱"}), 400

    data = request.json or {}
    name = (data.get("name") or "").strip()
    if not name:
        return jsonify({"error": "名稱不能為空"}), 400

    game_data["players"][pid]["name"] = name
    add_message(f"{name} 進入了遊戲！")
    return jsonify(serialize())


@app.route("/set_ready", methods=["POST"])
def set_ready():
    pid = player_from_cookie()
    if not pid:
        return jsonify({"error": "請先加入遊戲"}), 401
    if game_data["game_over"]:
        return jsonify({"error": "遊戲已結束"}), 400

    player = game_data["players"][pid]
    player["is_ready"] = not player["is_ready"]
    add_message(f"{player['name']} 已準備！" if player["is_ready"] else f"{player['name']} 取消準備。")

    if len(game_data["players"]) >= MIN_PLAYERS_TO_START and \
            all(p["is_ready"] for p in game_data["players"].values()) and \
            not game_data.get("game_started", False):
        game_data["game_started"] = True
        game_data["current_player_id"] = min(game_data["players"])
        add_message("所有玩家都已準備好，登山開始！")
    return jsonify(serialize())


@app.route("/request_reset", methods=["POST"])
def request_reset():
    pid = player_from_cookie()
    if not pid:
        return jsonify({"error": "請先加入遊戲"}), 401
    reset_requests.clear()
    reset_requests.add(pid)
    add_message(f"{game_data['players'][pid]['name']} 請求重置遊戲")
    return jsonify({"reset_requested": True, **serialize()})


@app.route("/agree_reset", methods=["POST"])
def agree_reset():
    pid = player_from_cookie()
    if not pid:
        return jsonify({"error": "請先加入遊戲"}), 401
    data = request.json or {}
    if data.get("agree", True):
        reset_requests.add(pid)
        add_message(f"{game_data['players'][pid]['name']} 同意重置")
        if len(reset_requests) >= len(game_data["players"]):
            reset_game_state()
            return jsonify({"reset_complete": True, **serialize()})
        return jsonify({"reset_complete": False, **serialize()})

    reset_requests.clear()
    add_message(f"{game_data['players'][pid]['name']} 不同意重置")
    return jsonify(serialize())


if __name__ == "__main__":
    reset_game_state()
    app.run(debug=True, host="0.0.0.0", port=5000)