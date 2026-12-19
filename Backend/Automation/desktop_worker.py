import base64
import io
import json
import os
import sys
import time
import urllib.parse
from pathlib import Path

import psutil
import pyautogui
import pygetwindow as gw

pyautogui.FAILSAFE = True
pyautogui.PAUSE = 0.05

ALLOWED_KEYS = {
    "enter", "return", "tab", "space", "backspace", "delete", "esc", "escape",
    "up", "down", "left", "right", "home", "end", "pageup", "pagedown",
    "f1", "f2", "f3", "f4", "f5", "f6", "f7", "f8", "f9", "f10", "f11", "f12",
    "ctrl", "alt", "shift", "win",
    *"abcdefghijklmnopqrstuvwxyz0123456789",
}

CLOSEABLE_PROCESSES = {
    "chrome": {"chrome.exe"},
    "vscode": {"Code.exe"},
    "notepad": {"notepad.exe"},
    "calculator": {"CalculatorApp.exe", "ApplicationFrameHost.exe", "calc.exe"},
}

SCREENSHOT_DIR = Path(__file__).resolve().parent / "screenshots"
MAX_SAVED_SCREENSHOTS = 10


def _cleanup_old_screenshots():
    if not SCREENSHOT_DIR.exists():
        return
    files = sorted(
        SCREENSHOT_DIR.glob("*.png"),
        key=lambda p: p.stat().st_mtime,
        reverse=True,
    )
    for old_file in files[MAX_SAVED_SCREENSHOTS:]:
        try:
            old_file.unlink()
        except OSError:
            pass


def _collect_window_context():
    active_title = None
    windows = []
    try:
        active = gw.getActiveWindow()
        if active and active.title:
            active_title = active.title.strip()
    except Exception:
        pass

    try:
        for win in gw.getAllWindows():
            title = (win.title or "").strip()
            if not title:
                continue
            windows.append(
                {
                    "title": title,
                    "left": int(win.left),
                    "top": int(win.top),
                    "width": int(win.width),
                    "height": int(win.height),
                    "minimized": bool(getattr(win, "isMinimized", False)),
                }
            )
            if len(windows) >= 20:
                break
    except Exception:
        pass

    return active_title, windows


def handle_get_open_windows(_args):
    active_title, windows = _collect_window_context()
    return {
        "activeWindow": active_title,
        "count": len(windows),
        "windows": windows,
    }


def handle_get_running_apps(_args):
    grouped = {}
    for proc in psutil.process_iter(["pid", "name", "memory_info"]):
        try:
            info = proc.info
            name = info.get("name")
            if not name:
                continue
            mem_mb = round((info.get("memory_info").rss / (1024 * 1024)), 1) if info.get("memory_info") else 0.0
            if name not in grouped:
                grouped[name] = {"name": name, "count": 0, "memoryMB": 0.0, "pids": []}
            grouped[name]["count"] += 1
            grouped[name]["memoryMB"] = round(grouped[name]["memoryMB"] + mem_mb, 1)
            if len(grouped[name]["pids"]) < 5:
                grouped[name]["pids"].append(info["pid"])
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            continue

    apps = sorted(grouped.values(), key=lambda x: x["memoryMB"], reverse=True)[:25]
    return {"apps": apps, "totalUniqueProcesses": len(grouped)}


def handle_close_app(args):
    app = str(args.get("app", "")).strip().lower()
    targets = CLOSEABLE_PROCESSES.get(app)
    if not targets:
        raise ValueError(f"App '{app}' is not in the closeable allowlist")

    terminated = []
    for proc in psutil.process_iter(["pid", "name"]):
        try:
            if proc.info["name"] in targets:
                proc.terminate()
                terminated.append(proc.info["pid"])
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            continue

    if terminated:
        time.sleep(0.3)

    return {
        "app": app,
        "closed": len(terminated) > 0,
        "terminatedPids": terminated,
    }


def handle_get_battery_status(_args):
    battery = psutil.sensors_battery()
    if battery is None:
        return {
            "available": False,
            "message": "No battery sensor detected (desktop or unsupported hardware).",
        }
    secs = battery.secsleft
    minutes_left = None
    if isinstance(secs, (int, float)) and secs >= 0:
        minutes_left = round(secs / 60)
    return {
        "available": True,
        "percent": round(battery.percent, 1),
        "powerPlugged": bool(battery.power_plugged),
        "minutesRemaining": minutes_left,
    }


def handle_get_system_info(_args):
    vm = psutil.virtual_memory()
    disk = psutil.disk_usage(os.path.splitdrive(str(Path.home()))[0] + "\\")
    return {
        "cpuPercent": psutil.cpu_percent(interval=0.2),
        "cpuLogicalCores": psutil.cpu_count(logical=True),
        "cpuPhysicalCores": psutil.cpu_count(logical=False),
        "memoryTotalGB": round(vm.total / (1024 ** 3), 2),
        "memoryAvailableGB": round(vm.available / (1024 ** 3), 2),
        "memoryUsedPercent": vm.percent,
        "diskTotalGB": round(disk.total / (1024 ** 3), 2),
        "diskFreeGB": round(disk.free / (1024 ** 3), 2),
    }


def handle_take_screenshot(args):
    SCREENSHOT_DIR.mkdir(parents=True, exist_ok=True)
    name = str(args.get("filename") or f"screenshot_{int(time.time() * 1000)}.png")
    safe_name = Path(name).name
    if not safe_name.lower().endswith(".png"):
        safe_name += ".png"
    target = SCREENSHOT_DIR / safe_name

    img = pyautogui.screenshot()
    img.save(target, optimize=True)
    _cleanup_old_screenshots()
    width, height = img.size
    return {
        "saved": True,
        "path": str(target),
        "width": width,
        "height": height,
    }


def handle_inspect_screen(args):
    SCREENSHOT_DIR.mkdir(parents=True, exist_ok=True)
    target = SCREENSHOT_DIR / f"vision_{int(time.time() * 1000)}.png"

    img = pyautogui.screenshot()
    width, height = img.size
    img.save(target, optimize=True)
    _cleanup_old_screenshots()

    rgb_img = img.convert("RGB")
    buf = io.BytesIO()
    quality = max(45, min(90, int(args.get("quality", 78))))
    rgb_img.save(buf, format="JPEG", quality=quality, optimize=True)
    encoded = base64.b64encode(buf.getvalue()).decode("ascii")

    active_title, windows = _collect_window_context()

    return {
        "captured": True,
        "path": str(target),
        "width": width,
        "height": height,
        "activeWindow": active_title,
        "openWindows": [w["title"] for w in windows if not w["minimized"]],
        "mimeType": "image/jpeg",
        "sizeKB": round(len(buf.getvalue()) / 1024, 1),
        "base64": encoded,
    }


def handle_type_text(args):
    text = str(args.get("text", ""))
    if not text or len(text) > 500:
        raise ValueError("text must be between 1 and 500 characters")
    interval = float(args.get("interval", 0.01))
    interval = max(0.0, min(0.1, interval))
    pyautogui.write(text, interval=interval)
    return {"typed": True, "length": len(text)}


def handle_press_key(args):
    raw_keys = args.get("keys")
    if isinstance(raw_keys, str):
        keys = [k.strip().lower() for k in raw_keys.split("+") if k.strip()]
    elif isinstance(raw_keys, list):
        keys = [str(k).strip().lower() for k in raw_keys if str(k).strip()]
    else:
        raise ValueError("keys must be a key name or hotkey combination")

    if not keys or len(keys) > 3:
        raise ValueError("Provide 1 to 3 keys")
    for k in keys:
        if k not in ALLOWED_KEYS:
            raise ValueError(f"Key '{k}' is not in the safe key allowlist")

    blocked_combos = {("alt", "f4"), ("ctrl", "alt", "delete")}
    if tuple(keys) in blocked_combos:
        raise ValueError("Blocked unsafe hotkey combination")

    if len(keys) == 1:
        pyautogui.press(keys[0])
    else:
        pyautogui.hotkey(*keys)

    return {"pressed": True, "keys": keys}


def handle_click_mouse(args):
    screen_w, screen_h = pyautogui.size()
    x = args.get("x")
    y = args.get("y")
    coordinate_space = str(args.get("coordinateSpace", "pixels")).lower()
    button = str(args.get("button", "left")).lower()
    clicks = int(args.get("clicks", 1))

    if button not in {"left", "right", "middle"}:
        raise ValueError("button must be left, right, or middle")
    if clicks < 1 or clicks > 2:
        raise ValueError("clicks must be 1 or 2")
    if coordinate_space not in {"pixels", "normalized_1000"}:
        raise ValueError("coordinateSpace must be pixels or normalized_1000")

    if x is not None and y is not None:
        if coordinate_space == "normalized_1000":
            nx = float(x)
            ny = float(y)
            if nx < 0 or nx > 1000 or ny < 0 or ny > 1000:
                raise ValueError(f"Normalized coordinates ({nx}, {ny}) must be within 0..1000")
            xi = min(screen_w - 1, max(0, round((nx / 1000.0) * screen_w)))
            yi = min(screen_h - 1, max(0, round((ny / 1000.0) * screen_h)))
        else:
            xi = int(x)
            yi = int(y)
            if xi < 0 or xi >= screen_w or yi < 0 or yi >= screen_h:
                raise ValueError(f"Coordinates ({xi}, {yi}) outside screen ({screen_w}x{screen_h})")
        pyautogui.click(x=xi, y=yi, clicks=clicks, button=button)
        return {
            "clicked": True,
            "x": xi,
            "y": yi,
            "screenWidth": screen_w,
            "screenHeight": screen_h,
            "button": button,
            "clicks": clicks,
        }

    pos = pyautogui.position()
    pyautogui.click(clicks=clicks, button=button)
    return {"clicked": True, "x": pos.x, "y": pos.y, "button": button, "clicks": clicks}


def _decode_bing_url(href):
    if not href:
        return ""
    try:
        parsed = urllib.parse.urlparse(href)
        if "bing.com" in parsed.netloc and parsed.path.startswith("/ck/a"):
            qs = urllib.parse.parse_qs(parsed.query)
            u = (qs.get("u") or [""])[0]
            if u.startswith("a1"):
                import base64
                raw = u[2:]
                raw += "=" * ((4 - len(raw) % 4) % 4)
                return base64.urlsafe_b64decode(raw).decode("utf-8", errors="ignore")
    except Exception:
        pass
    return href


def handle_search_web(args):
    query = str(args.get("query", "")).strip()
    max_results = max(1, min(8, int(args.get("maxResults", 5))))
    if not query:
        raise ValueError("query is required")

    from playwright.sync_api import sync_playwright

    url = "https://www.bing.com/search?q=" + urllib.parse.quote_plus(query)
    results = []

    with sync_playwright() as p:
        launch_kwargs = {"headless": True}
        try:
            browser = p.chromium.launch(channel="chrome", **launch_kwargs)
        except Exception:
            browser = p.chromium.launch(**launch_kwargs)

        try:
            context = browser.new_context(
                user_agent=(
                    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                    "AppleWebKit/537.36 (KHTML, like Gecko) "
                    "Chrome/131.0.0.0 Safari/537.36"
                )
            )
            page = context.new_page()
            page.goto(url, wait_until="domcontentloaded", timeout=15000)
            items = page.locator("li.b_algo").all()
            for item in items:
                if len(results) >= max_results:
                    break
                link_loc = item.locator("h2 a").first
                snippet_loc = item.locator(".b_caption p").first
                title = link_loc.inner_text().strip() if link_loc.count() else ""
                href = _decode_bing_url(link_loc.get_attribute("href") if link_loc.count() else "")
                snippet = snippet_loc.inner_text().strip() if snippet_loc.count() else ""
                if title and href:
                    results.append({"title": title, "url": href, "snippet": snippet})
        finally:
            browser.close()

    return {"query": query, "count": len(results), "results": results}


HANDLERS = {
    "get_running_apps": handle_get_running_apps,
    "get_open_windows": handle_get_open_windows,
    "close_app": handle_close_app,
    "get_battery_status": handle_get_battery_status,
    "get_system_info": handle_get_system_info,
    "take_screenshot": handle_take_screenshot,
    "inspect_screen": handle_inspect_screen,
    "type_text": handle_type_text,
    "press_key": handle_press_key,
    "click_mouse": handle_click_mouse,
    "search_web": handle_search_web,
}


def main():
    try:
        raw = sys.stdin.read()
        payload = json.loads(raw) if raw.strip() else {}
        action = payload.get("action")
        args = payload.get("args") or {}
        handler = HANDLERS.get(action)
        if not handler:
            raise ValueError(f"Unknown automation action: {action}")
        result = handler(args)
        sys.stdout.write(json.dumps({"ok": True, "result": result}))
    except Exception as exc:
        sys.stdout.write(json.dumps({"ok": False, "error": str(exc)}))
        sys.exit(1)


if __name__ == "__main__":
    main()
